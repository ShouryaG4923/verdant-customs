#!/usr/bin/env bash
#
# Verdant Customs — Oracle Cloud Always Free bootstrap (Ubuntu 24.04).
#
# Installs Node 24, Caddy (automatic HTTPS), a hardened systemd service for the
# site + Discord bot, a persistent data directory, firewall rules and nightly
# SQLite backups.
#
# Usage (as root):
#   sudo bash deploy/oracle/setup.sh [site-domain]
#
# If site-domain is omitted, <public-ip>.sslip.io is used, so HTTPS works
# without owning a domain. Re-run the script to update code and config.
set -euo pipefail

if [[ ${EUID} -ne 0 ]]; then
  echo "Run as root: sudo bash $0 [site-domain]" >&2
  exit 1
fi

REPO_URL="${REPO_URL:-https://github.com/ShouryaG4923/verdant-customs.git}"
REPO_BRANCH="${REPO_BRANCH:-master}"
APP_DIR="${APP_DIR:-/opt/verdant}"
DATA_DIR="${DATA_DIR:-/var/lib/verdant}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/verdant}"
SERVICE_USER="${SERVICE_USER:-verdant}"

log() { printf '\n==> %s\n' "$*"; }
warn() { printf '\n!!  %s\n' "$*" >&2; }
die() { printf '\nxx  %s\n' "$*" >&2; exit 1; }

log "Installing system packages"
export DEBIAN_FRONTEND=noninteractive
echo "iptables-persistent iptables-persistent/autosave_v4 boolean true" | debconf-set-selections
echo "iptables-persistent iptables-persistent/autosave_v6 boolean true" | debconf-set-selections
apt-get update -qq
apt-get install -y -qq \
  ca-certificates curl gnupg git sqlite3 rsync tar gzip openssl rclone \
  iptables-persistent netfilter-persistent

PUBLIC_IP="$(curl -fsS --max-time 10 https://api.ipify.org || true)"
SITE_DOMAIN="${1:-${PUBLIC_IP:-localhost}.sslip.io}"
[[ -n "$SITE_DOMAIN" ]] || die "Could not determine a domain. Pass one explicitly."
log "Site domain: $SITE_DOMAIN"

log "Adding swap (needed on the 1 GB AMD micro shape)"
if [[ "$(awk '/MemTotal/{print $2}' /proc/meminfo)" -lt 2000000 ]] && ! swapon --show | grep -q .; then
  if [[ ! -f /swapfile ]]; then
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
  fi
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

log "Installing Node.js 24"
if ! command -v node >/dev/null || [[ "$(node -p 'Number(process.versions.node.split(".")[0])')" -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y -qq nodejs
fi
node -e 'require("node:sqlite"); console.log("node:sqlite OK on " + process.version)' \
  || die "node:sqlite is unavailable; install Node 22.13+ or 24 LTS."

log "Installing Caddy"
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key \
    | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt \
    > /etc/apt/sources.list.d/caddy-stable.list
  chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg \
    /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
  apt-get install -y -qq caddy
fi

log "Creating the service user and persistent directories"
id -u "$SERVICE_USER" >/dev/null 2>&1 \
  || useradd --system --no-create-home --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
install -d -o "$SERVICE_USER" -g "$SERVICE_USER" -m 0755 "$APP_DIR"
install -d -o "$SERVICE_USER" -g "$SERVICE_USER" -m 0750 "$DATA_DIR"
install -d -o root -g root -m 0700 "$BACKUP_DIR"

log "Fetching the application"
if [[ ! -d "$APP_DIR/.git" ]]; then
  [[ -z "$(ls -A "$APP_DIR")" ]] || die "$APP_DIR is not empty and is not a git checkout."
  sudo -u "$SERVICE_USER" env HOME="$DATA_DIR" \
    git clone --branch "$REPO_BRANCH" "$REPO_URL" "$APP_DIR"
else
  sudo -u "$SERVICE_USER" env HOME="$DATA_DIR" \
    git -C "$APP_DIR" fetch --all --prune
  sudo -u "$SERVICE_USER" env HOME="$DATA_DIR" \
    git -C "$APP_DIR" checkout "$REPO_BRANCH"
  sudo -u "$SERVICE_USER" env HOME="$DATA_DIR" \
    git -C "$APP_DIR" pull --ff-only
fi
chmod +x "$APP_DIR"/deploy/oracle/*.sh 2>/dev/null || true

log "Installing dependencies"
sudo -u "$SERVICE_USER" env HOME="$DATA_DIR" \
  npm --prefix "$APP_DIR" ci --omit=dev

log "Writing the environment file"
ENV_FILE="$APP_DIR/.env"
if [[ ! -f "$ENV_FILE" ]]; then
  install -o "$SERVICE_USER" -g "$SERVICE_USER" -m 0600 /dev/null "$ENV_FILE"
  cat > "$ENV_FILE" <<EOF
# Verdant Customs — production environment. Keep this file at chmod 600.
PORT=3000
BASE_URL=https://${SITE_DOMAIN}
DISCORD_REDIRECT_URI=https://${SITE_DOMAIN}/api/auth/discord/callback
SESSION_SECRET=$(openssl rand -hex 32)
DATA_DIR=${DATA_DIR}
DEV_LOGIN=0

# Discord application (Developer Portal → OAuth2 / Bot)
DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
DISCORD_TOKEN=
DISCORD_GUILD_ID=1454796096223318103
DISCORD_VERIFIED_ROLE_ID=

STAFF_IDS=1455196560357982219
DESIGNER_IDS=1566490123762143243

# Shared secret for the bot → website bridge
BOT_API_KEY=$(openssl rand -hex 24)

ORDER_QUEUE_LIMIT=5
VIDEO_MAX_MB=512
EOF
  chown "$SERVICE_USER:$SERVICE_USER" "$ENV_FILE"
  chmod 0600 "$ENV_FILE"
  warn "Fill in DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET and DISCORD_TOKEN in"
  warn "$ENV_FILE, then run: systemctl restart verdant"
else
  log "Keeping the existing $ENV_FILE"
fi

log "Installing the systemd service"
install -m 0644 "$APP_DIR/deploy/oracle/verdant.service" /etc/systemd/system/verdant.service
systemctl daemon-reload
systemctl enable verdant
systemctl restart verdant

log "Waiting for the app to come up"
healthy=0
for _ in $(seq 1 20); do
  if curl -fsS --max-time 5 http://127.0.0.1:3000/api/services >/dev/null 2>&1; then
    healthy=1
    break
  fi
  sleep 1
done
if [[ $healthy -ne 1 ]]; then
  journalctl -u verdant -n 60 --no-pager || true
  die "The app did not answer on 127.0.0.1:3000."
fi
echo "App is healthy on 127.0.0.1:3000"

log "Opening ports 80/443 (Oracle's Ubuntu image blocks them by default)"
if command -v iptables >/dev/null; then
  iptables -C INPUT -p tcp --dport 80 -j ACCEPT 2>/dev/null \
    || iptables -I INPUT 1 -p tcp --dport 80 -j ACCEPT
  iptables -C INPUT -p tcp --dport 443 -j ACCEPT 2>/dev/null \
    || iptables -I INPUT 1 -p tcp --dport 443 -j ACCEPT
  netfilter-persistent save >/dev/null 2>&1 || true
fi

log "Configuring Caddy (HTTPS)"
cat > /etc/caddy/Caddyfile <<EOF
${SITE_DOMAIN} {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000

	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options "nosniff"
		Referrer-Policy "strict-origin-when-cross-origin"
	}
}
EOF
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
systemctl enable caddy
systemctl restart caddy

log "Enabling nightly backups"
install -m 0644 "$APP_DIR/deploy/oracle/verdant-backup.service" /etc/systemd/system/verdant-backup.service
install -m 0644 "$APP_DIR/deploy/oracle/verdant-backup.timer" /etc/systemd/system/verdant-backup.timer
systemctl daemon-reload
systemctl enable --now verdant-backup.timer

log "Checking public HTTPS"
https_ok=0
for _ in $(seq 1 10); do
  if curl -fsS --max-time 8 "https://${SITE_DOMAIN}/api/services" >/dev/null 2>&1; then
    https_ok=1
    break
  fi
  sleep 3
done

if [[ $https_ok -eq 1 ]]; then
  echo "HTTPS is live: https://${SITE_DOMAIN}"
else
  warn "HTTPS is not answering yet for https://${SITE_DOMAIN}."
  warn "If this is a custom domain, confirm its A record points at ${PUBLIC_IP:-this VM}."
  warn "Then check: journalctl -u caddy -n 60 --no-pager"
fi

cat <<EOF

============================================================
 Verdant Customs is installed.

  App:      ${APP_DIR}
  Data:     ${DATA_DIR}
  Backups:  ${BACKUP_DIR}  (daily at 03:30 UTC)
  Service:  systemctl status verdant
  Logs:     journalctl -u verdant -f
  Domain:   https://${SITE_DOMAIN}

 Next:
  1. Fill in the Discord values in ${ENV_FILE}
  2. systemctl restart verdant
  3. Add this redirect in the Discord Developer Portal:
     https://${SITE_DOMAIN}/api/auth/discord/callback
  4. Restore data.db / verdant.db (see deploy/oracle/README.md)
============================================================
EOF
