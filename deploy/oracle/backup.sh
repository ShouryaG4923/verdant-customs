#!/usr/bin/env bash
#
# Consistent snapshot of the Verdant Customs databases and media.
#
# - SQLite files are copied with `sqlite3 .backup`, which is safe while the
#   app is running (including WAL frames).
# - uploads/ and private/ use hardlink snapshots: unchanged files cost no
#   extra disk space, so keeping a week of snapshots stays cheap.
# - If rclone has an `oci:` remote, databases and images are also uploaded to
#   Oracle Object Storage (course videos stay local to respect the 10 GB tier).
set -euo pipefail

DATA_DIR="${DATA_DIR:-/var/lib/verdant}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/verdant}"
KEEP_DAYS="${KEEP_DAYS:-7}"
STAMP="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
DEST="$BACKUP_ROOT/$STAMP"

mkdir -p "$DEST"

# Previous snapshot for hardlink reuse.
mapfile -t SNAPSHOTS < <(
  find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*' \
    ! -path "$DEST" -printf '%f\n' 2>/dev/null | sort
)
PREV=""
if [[ ${#SNAPSHOTS[@]} -gt 0 ]]; then
  PREV="$BACKUP_ROOT/${SNAPSHOTS[${#SNAPSHOTS[@]}-1]}"
fi

for db in data.db verdant.db; do
  [[ -f "$DATA_DIR/$db" ]] || continue
  sqlite3 "$DATA_DIR/$db" ".backup '$DEST/$db'"
done

sync_dir() {
  local name="$1"
  [[ -d "$DATA_DIR/$name" ]] || return 0
  mkdir -p "$DEST/$name"
  if [[ -n "$PREV" && -d "$PREV/$name" ]]; then
    rsync -a --delete --link-dest="$PREV/$name" \
      "$DATA_DIR/$name/" "$DEST/$name/"
  else
    rsync -a --delete "$DATA_DIR/$name/" "$DEST/$name/"
  fi
}

sync_dir uploads
sync_dir private

{
  echo "created: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "host: $(hostname)"
  echo "data: $DATA_DIR"
  du -sh "$DEST" 2>/dev/null || true
} > "$DEST/INFO.txt"

# Optional offsite copy. Configure once with:
#   rclone config create oci s3 provider Other ...
if command -v rclone >/dev/null && rclone listremotes 2>/dev/null | grep -qx 'oci:'; then
  rclone copy "$DEST" "oci:verdant-backups/$STAMP" \
    --include '*.db' --include 'uploads/**' --include 'INFO.txt' --quiet \
    || echo "offsite copy failed (local backup is still good)" >&2
fi

# Prune old local snapshots. Hardlinks mean this only frees deleted/changed
# files, never data that a retained snapshot still references.
find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*' \
  -mtime +"$KEEP_DAYS" -exec rm -rf {} +

echo "backup written to $DEST"
