#!/usr/bin/env bash
#
# Restore a snapshot produced by backup.sh. Stops the app first so SQLite is
# never written while its files are replaced.
#
# Usage: sudo deploy/oracle/restore.sh /var/backups/verdant/<stamp>
set -euo pipefail

SRC="${1:-}"
if [[ -z "$SRC" || ! -d "$SRC" ]]; then
  echo "Usage: sudo $0 /var/backups/verdant/<stamp>" >&2
  exit 1
fi

DATA_DIR="${DATA_DIR:-/var/lib/verdant}"
SERVICE_USER="${SERVICE_USER:-verdant}"

echo "==> Stopping verdant"
systemctl stop verdant

for db in data.db verdant.db; do
  [[ -f "$SRC/$db" ]] || continue
  install -o "$SERVICE_USER" -g "$SERVICE_USER" -m 0640 "$SRC/$db" "$DATA_DIR/$db"
  rm -f "$DATA_DIR/$db-wal" "$DATA_DIR/$db-shm"
  echo "restored $db"
done

for name in uploads private; do
  [[ -d "$SRC/$name" ]] || continue
  mkdir -p "$DATA_DIR/$name"
  rsync -a --delete "$SRC/$name/" "$DATA_DIR/$name/"
  echo "restored $name/"
done

chown -R "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR"

echo "==> Starting verdant"
systemctl start verdant

for _ in $(seq 1 20); do
  if curl -fsS --max-time 5 http://127.0.0.1:3000/api/services >/dev/null 2>&1; then
    echo "restore complete and healthy"
    exit 0
  fi
  sleep 1
done

journalctl -u verdant -n 60 --no-pager || true
echo "restore finished but the health check failed" >&2
exit 1
