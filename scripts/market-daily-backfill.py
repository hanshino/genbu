"""把 tthol-headless 的 market.db 算成每日彙總，補進 genbu（POST /api/market/daily）。

genbu 只留 30 天原始掛單，更早的走勢只有 hub 上有。部署走勢圖之後跑一次；之後漏收也可以再跑，
genbu 已經有的日子會略過，今天不送。在 hub 的容器裡跑，用它自己的 ingest 設定：

  ssh hanshino-game 'docker exec -i tthol-hub-hub-1 python - --dry-run' < scripts/market-daily-backfill.py

--dry-run 只印每天的筆數，不送出。算法要和 src/lib/queries/market-daily.ts 一致。
不讀探子角色名；攤主名稱只送雜湊。
"""

import argparse
import datetime as dt
import hashlib
import json
import sqlite3
import statistics
import time
import urllib.request
from collections import defaultdict

SERVERS = {'218.32.220.208': 'flower', '218.32.220.188': 'fish'}
SHOWCASE = 99_990_000


def tw_day(ts: float) -> int:
    return int((ts + 8 * 3600) // 86400)


def daily(db: str) -> list[dict]:
    con = sqlite3.connect(f'file:{db}?mode=ro', uri=True)
    scans: dict[tuple[str, int], list[int]] = defaultdict(list)
    query = "select id, started, server from market_scans where status in ('done', 'stopped')"
    for scan_id, started, server in con.execute(query):
        name = SERVERS.get((server or '').rpartition(':')[0])
        if name and tw_day(started) < tw_day(time.time()):
            scans[name, tw_day(started)].append(scan_id)

    out = []
    for (server, day), ids in sorted(scans.items(), key=lambda kv: kv[0][1]):
        prices: dict[int, dict[int, list]] = defaultdict(lambda: defaultdict(list))
        sellers: dict[int, set[str]] = defaultdict(set)
        for scan_id in ids:
            rows = con.execute(
                "select i.item_id, i.price, i.owner, s.name, json_extract(i.data, '$.stones')"
                ' from market_items i join market_stalls s on s.scan_id = i.scan_id and s.owner = i.owner'
                ' where i.scan_id = ? and i.price > 0 and i.price < ? and coalesce(i.strengthen, 0) = 0',
                (scan_id, SHOWCASE),
            )
            for item_id, price, owner, name, stones in rows:
                if stones and any(json.loads(stones)):
                    continue
                prices[item_id][scan_id].append((price, owner))
                if name:
                    sellers[item_id].add(hashlib.sha256(name.encode()).hexdigest()[:16])
        items = []
        for item_id, by_scan in prices.items():
            lows = [min(p for p, _ in rows) for rows in by_scan.values()]
            stalls = [len({o for _, o in rows}) for rows in by_scan.values()]
            items.append(
                {
                    'itemId': item_id,
                    'price': statistics.median_low(lows),
                    'low': min(lows),
                    'high': max(lows),
                    'stalls': statistics.median_low(stalls),
                    'sellers': sorted(sellers[item_id]),
                }
            )
        out.append({'server': server, 'day': day, 'items': items})
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--db', default='/app/local/market.db')
    ap.add_argument('--url', help='預設用 hub 的 genbu_ingest_url 換成 /daily')
    ap.add_argument('--token', help='預設用 hub 的 ingest token')
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args()

    url, token = args.url, args.token
    if not args.dry_run and not (url and token):
        from tthol import config
        from tthol.store import credentials

        url = url or config.settings.genbu_ingest_url.removesuffix('/scans') + '/daily'
        secret = config.settings.genbu_ingest_token
        token = token or (secret.get_secret_value() if secret else None) or credentials.get_genbu_token()

    for body in daily(args.db):
        label = f'{dt.date(1970, 1, 1) + dt.timedelta(days=body["day"])} {body["server"]}'
        if args.dry_run:
            print(label, len(body['items']))
            continue
        request = urllib.request.Request(
            url,
            json.dumps(body).encode(),
            {'Content-Type': 'application/json', 'Authorization': f'Bearer {token}', 'User-Agent': 'market-backfill'},
        )
        with urllib.request.urlopen(request, timeout=60) as response:
            result = json.load(response)
        print(label, '已有，略過' if result['skipped'] else result['inserted'])


main()
