# EC2 host deploy (hanshino-app)

genbu runs on EC2 `hanshino-app` (`i-0fb9f6d0d54948df2`, ap-east-2) in the compose stack at `/home/ubuntu/stack`,
next to tthol-line-bot and other projects. Nothing is pushed to the host: it pulls.

| Piece | File here → on the host | What it does |
|---|---|---|
| `stack-deploy.service` | → `/etc/systemd/system/` | `db-sync.sh`, then `docker compose pull` / `up -d` / `image prune` |
| `stack-deploy.timer` | already on the host (every 5 min) | the fallback: everything still converges within 5 minutes |
| `stack-deploy.path` | → `/etc/systemd/system/` | starts stack-deploy when the webhook touches `/home/ubuntu/stack/.deploy-trigger` |
| `db-sync.sh` | → `/home/ubuntu/stack/` | the game DB to what genbu main's `db.lock.json` pins (contents API, not the cached raw URL); sha-checked; keeps 3 backups; restarts every container that bind-mounts the file (genbu, tthol-line-bot) |
| `deploy_hook.py` + `deploy-hook.service` | → `/home/ubuntu/stack/`, `/etc/systemd/system/` | the webhook on `172.17.0.1:9300` (docker0, not reachable from outside: the security group only opens 80 / 443) |

Caddy routes `https://genbu.hanshino.dev/hooks/*` to the webhook (`host.docker.internal`, `extra_hosts:
host-gateway` on the caddy service):

```
genbu.hanshino.dev {
	handle /hooks/* {
		reverse_proxy host.docker.internal:9300
	}
	handle {
		reverse_proxy genbu:3000
	}
}
```

The hook runs as its own `deploy-hook` user, not `ubuntu`: it is internet-reachable and must have no
docker access. If it needs another file under `/home`, add it to `BindReadOnlyPaths=`.

## Who calls it

- genbu CI (`.github/workflows/publish.yml`, last step of `publish`): right after the image is pushed. Secret
  `DEPLOY_HOOK_SECRET` in the repo.
- tthol_data `yarn release` (stage `genbu-ec2`): after a DB release, then polls `GET /hooks/status` until the host
  has the DB. Secret `GENBU_DEPLOY_HOOK_SECRET` in tthol_data's `.env`.

The request body is informational only. The host deploys what GitHub publishes (`:latest` images, main's
`db.lock.json`), so a leaked secret can trigger a redeploy and nothing else. Signature: headers
`X-Hook-Timestamp` (unix seconds, ±5 min) and `X-Hook-Signature` = hex HMAC-SHA256(secret, `<ts>.<body>`); each
signature is accepted once.

```bash
curl -s https://genbu.hanshino.dev/hooks/status          # {"db_sha256": …, "deploy": {"Result": …, …}}
journalctl -u stack-deploy -n 50                          # on the host
journalctl -u deploy-hook -n 50
```

## Install / update

Copy the files to their places (`db-sync.sh`, `deploy_hook.py` executable), then on the host:

```bash
test -f ~/stack/secrets/deploy-hook.secret || (umask 077; openssl rand -hex 32 > ~/stack/secrets/deploy-hook.secret)
touch ~/stack/.deploy-trigger && chmod 664 ~/stack/.deploy-trigger  # the hook writes it through the group
id deploy-hook || sudo useradd --system --no-create-home --shell /usr/sbin/nologin deploy-hook
sudo systemctl daemon-reload
sudo systemctl enable --now deploy-hook.service stack-deploy.path
```

Rotating the secret: write a new one, `sudo systemctl restart deploy-hook`, and update both callers
(`gh secret set DEPLOY_HOOK_SECRET --repo hanshino/genbu` with the value on stdin, and tthol_data's `.env`).

Tests for the webhook: `python -m unittest deploy/host/test_deploy_hook.py`.
