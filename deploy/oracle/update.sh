#!/usr/bin/env bash
#
# Pull the latest master, reinstall production dependencies, restart, and
# verify. Always takes a backup first, so a bad deploy is one restore away.
#
# Usage: sudo deploy/oracle/update.sh
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/verdant}"
SERVICE_USER="${SERVICE_USER:-verdant}"
DATA_DIR="${DATA_DIR:-/var/lib/verdant}"

echo "==> Backing up before deploy"
/usr/bin/bash "$APP_DIR/deploy/oracle/backup.sh"

echo "==> Fetching latest code"
sudo -u "$SERVICE_USER" env HOME="$DATA_DIR" \
  git -C "$APP_DIR" fetch --all --prune
sudo -u "$SERVICE_USER" env HOME="$DATA_DIR" \
  git -C "$APP_DIR" pull --ff-only

echo "==> Installing dependencies"
sudo -u "$SERVICE_USER" env HOME="$DATA_DIR" \
  npm --prefix "$APP_DIR" ci --omit=dev

echo "==> Restarting"
systemctl restart verdant

for _ in $(seq 1 20); do
  if curl -fsS --max-time 5 http://127.0.0.1:3000/api/services >/dev/null 2>&1; then
    echo "deploy complete and healthy"
    exit 0
  fi
  sleep 1
done

journalctl -u verdant -n 60 --no-pager || true
echo "health check failed; restore the backup if needed" >&2
exit 1
