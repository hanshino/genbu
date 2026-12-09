#!/usr/bin/env bash
# Bring the host's game DB to the version genbu main pins (db.lock.json), then restart every container that
# bind-mounts it. First step of stack-deploy.service (README.md), so it runs every 5 minutes and on each webhook.
#
# A single-file bind mount pins the inode it saw at start: after the swap a container keeps reading the old DB
# until it restarts. genbu and tthol-line-bot both mount it; the restart list comes from `docker inspect`, so a new
# consumer is picked up without editing this script.
set -euo pipefail
DB=${DB:-/home/ubuntu/data/tthol.sqlite}
REPO=${REPO:-hanshino/genbu}
KEEP=${KEEP:-3}

# the contents API, not raw.githubusercontent.com: raw is cached for minutes, so a fresh push would look stale
lock=$(curl -fsS --max-time 20 -H "Accept: application/vnd.github.raw+json" \
  "https://api.github.com/repos/$REPO/contents/db.lock.json?ref=main")
read -r tag asset want < <(python3 -c 'import json,sys; l=json.load(sys.stdin); print(l["tag"], l["asset"], l["sha256"])' <<<"$lock")
[[ $want =~ ^[0-9a-f]{64}$ ]] || { echo "db-sync: bad sha256 in db.lock.json" >&2; exit 1; }

have=$(sha256sum "$DB" | cut -d' ' -f1)
if [ "$have" = "$want" ]; then
  echo "db-sync: $tag (${want:0:12}) already in place"
  exit 0
fi
echo "db-sync: ${have:0:12} -> $tag (${want:0:12})"
curl -fsSL --max-time 600 -o "$DB.new" "https://github.com/$REPO/releases/download/$tag/$asset"
got=$(sha256sum "$DB.new" | cut -d' ' -f1)
if [ "$got" != "$want" ]; then
  rm -f "$DB.new"
  echo "db-sync: download came out as ${got:0:12}, not swapping" >&2
  exit 1
fi
cp -p "$DB" "$DB.bak-$(date +%Y%m%d-%H%M)"
mv "$DB.new" "$DB"
# shellcheck disable=SC2012  # names we made ourselves, no odd characters
ls -1t "$DB".bak-* 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm --

for c in $(docker ps -q); do
  if docker inspect -f '{{range .Mounts}}{{println .Source}}{{end}}' "$c" | grep -qxF "$DB"; then
    name=$(docker inspect -f '{{.Name}}' "$c")
    docker restart "$c" >/dev/null
    echo "db-sync: restarted ${name#/}"
  fi
done
echo "db-sync: now $tag"
