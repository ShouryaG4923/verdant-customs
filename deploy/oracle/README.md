# Running Verdant Customs on Oracle Cloud (Always Free)

This is the recommended host for the site **and** the Discord bot: a real,
always-on Linux VM with a persistent disk, for $0/month. The same Node process
serves the website and runs the bot, so one VM is enough.

## What Oracle Always Free gives you

| Resource | Always Free allowance |
| --- | --- |
| Ampere A1 VM | 2 OCPU + 12 GB RAM (1,500 OCPU-hours + 9,000 GB-hours/month) |
| AMD micro VM | 1/8 OCPU + 1 GB RAM (backup if A1 capacity is unavailable) |
| Block storage | 200 GB total (boot + data volumes) |
| Outbound transfer | 10 TB/month |
| Object Storage | 10 GB standard + 10 GB archive |

That is far more than this project needs. Render's free plan, by comparison,
sleeps after 15 minutes and wipes its disk on every deploy.

> **One caveat:** Oracle may reclaim an Always Free VM that stays idle for
> 7 days (95th-percentile CPU, network and memory all under 20%). A small
> community site can look idle. The nightly backup job below copies both
> SQLite databases to Object Storage, so even if Oracle reclaims the VM you can
> rebuild it and restore in minutes. Keep the offsite copy enabled.

## 1. Create the Oracle Cloud account

1. Sign up at <https://signup.cloud.oracle.com>.
2. Choose your **home region** carefully — it cannot be changed later. Pick the
   closest region that offers Ampere A1 capacity (for South Asia: Mumbai,
   Hyderabad or Singapore).
3. Oracle asks for a mobile number and a credit/debit card for identity
   verification. Always Free resources are not charged; the card is only for
   verification.
4. Wait for the "account ready" email (usually minutes, sometimes a few hours).

## 2. Create the VM

In the Oracle console: **Compute → Instances → Create instance**.

- **Name:** `verdant`
- **Image:** Canonical Ubuntu 24.04
- **Shape:** Ampere → `VM.Standard.A1.Flex` → **2 OCPUs / 12 GB**
  - If you see "Out of host capacity", try another availability domain, or
    create a `VM.Standard.E2.1.Micro` (1 GB) instead. The setup script works on
    both; the micro shape needs swap (the script adds it).
- **Boot volume:** 100 GB (well inside the 200 GB free allowance)
- **Networking:** create a VCN with a public subnet and assign a public IPv4.
- **SSH keys:** paste the public key printed by the setup step below.

### SSH key

A key pair was generated for this project on the Windows machine:

```
C:\Users\Administrator\.ssh\verdant_oci        (private — never share)
C:\Users\Administrator\.ssh\verdant_oci.pub    (public — paste into Oracle)
```

Public key to paste into the Oracle "Add SSH keys" box:

```
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPFO1QRSBYy4OaQVvLAzx/5NNYly5nPtXFMpkvdvKqC4 verdant-oci
```

### Open the web ports

In **Networking → Virtual Cloud Networks → your VCN → Security Lists →
Default Security List**, add ingress rules:

| Source | Protocol | Destination port |
| --- | --- | --- |
| `0.0.0.0/0` | TCP | `80` |
| `0.0.0.0/0` | TCP | `443` |

Port 22 is already open for SSH.

## 3. Bootstrap the server

The script installs Node 24, Caddy (automatic HTTPS), creates a `verdant`
service user, clones this repo, sets up systemd, a firewall and nightly
backups.

```bash
# from Windows, copy the deploy kit to the VM
scp -i "$env:USERPROFILE\.ssh\verdant_oci" -r deploy ubuntu@<PUBLIC_IP>:/tmp/

# then on the VM
ssh -i "$env:USERPROFILE\.ssh\verdant_oci" ubuntu@<PUBLIC_IP>
sudo bash /tmp/deploy/oracle/setup.sh
```

`setup.sh` picks `<public-ip>.sslip.io` as the domain by default, so HTTPS
works immediately without buying a domain. To use a real domain instead:

```bash
sudo bash /tmp/deploy/oracle/setup.sh verdant.example.com
```

Point the domain's DNS `A` record at the VM's public IP first.

## 4. Fill in the secrets

The script creates `/opt/verdant/.env` with a generated session secret and bot
API key. Fill in the blank Discord values:

```bash
sudo nano /opt/verdant/.env
sudo systemctl restart verdant
```

Required values (copy them from the existing Render environment or `.env`):

- `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_TOKEN`
- `DISCORD_GUILD_ID=1454796096223318103`
- `STAFF_IDS`, `DESIGNER_IDS`, `DISCORD_VERIFIED_ROLE_ID`
- `BASE_URL` and `DISCORD_REDIRECT_URI` must match the new domain

Then add the new redirect URL in the Discord Developer Portal:
**OAuth2 → Redirects →** `https://<domain>/api/auth/discord/callback`.

Check everything:

```bash
systemctl status verdant --no-pager
curl -fsS https://<domain>/api/services | head
journalctl -u verdant -n 50 --no-pager
```

## 5. Migrate the current data

The site stores portfolio images and course data **inside `data.db`**, and the
bot uses `verdant.db`. Both are small SQLite files.

From Windows, in the project folder:

```powershell
$key = "$env:USERPROFILE\.ssh\verdant_oci"
scp -i $key data.db            ubuntu@<PUBLIC_IP>:/tmp/site.db
scp -i $key bot-data\verdant.db ubuntu@<PUBLIC_IP>:/tmp/bot.db

ssh -i $key ubuntu@<PUBLIC_IP> @"
sudo systemctl stop verdant
sudo install -o verdant -g verdant -m 0640 /tmp/site.db /var/lib/verdant/data.db
sudo install -o verdant -g verdant -m 0640 /tmp/bot.db  /var/lib/verdant/verdant.db
sudo rm -f /var/lib/verdant/data.db-wal /var/lib/verdant/data.db-shm
sudo rm -f /var/lib/verdant/verdant.db-wal /var/lib/verdant/verdant.db-shm
sudo chown -R verdant:verdant /var/lib/verdant
sudo systemctl start verdant
"@
```

`uploads/` and `private/` are currently empty in the local backup. If the live
server has files, copy them too:

```powershell
scp -i $key -r uploads/* ubuntu@<PUBLIC_IP>:/tmp/uploads/
scp -i $key -r private/* ubuntu@<PUBLIC_IP>:/tmp/private/
```

and move them under `/var/lib/verdant/`.

## 6. Verify, then retire Render

Before switching:

- [ ] Site loads over HTTPS and Discord login works.
- [ ] Bot is online (`journalctl -u verdant | grep "[bot]"`).
- [ ] The **Join the Event** DM flow submits an application to
      `🎄・event-applications` with Approve/Deny buttons.
- [ ] `sudo /opt/verdant/deploy/oracle/backup.sh` creates a backup.
- [ ] `/api/services` responds and the staff panel loads.

Then update the Discord OAuth redirect, keep Render suspended for a day as a
fallback, and delete it once the new host has been stable.

## Day-to-day commands

```bash
# deploy the latest master
sudo /opt/verdant/deploy/oracle/update.sh

# back up now
sudo /opt/verdant/deploy/oracle/backup.sh

# list backups
ls -lh /var/backups/verdant

# restore a backup (stops the site, restores, starts it)
sudo /opt/verdant/deploy/oracle/restore.sh /var/backups/verdant/<stamp>

# logs
journalctl -u verdant -f
```

## Offsite backups (recommended)

Local backups die with the VM. Oracle Object Storage gives you 10 GB free, and
`rclone` can write to it through the S3-compatible API.

1. In the Oracle console: **Storage → Buckets → Create bucket**
   (`verdant-backups`, private).
2. Create a **Customer Secret Key** for your user (Identity → Users → your
   user → Customer Secret Keys).
3. Configure rclone as root:

```bash
sudo rclone config create oci s3 provider Other \
  access_key_id <ACCESS_KEY> secret_access_key <SECRET_KEY> \
  endpoint https://<namespace>.compat.objectstorage.<region>.oraclecloud.com \
  region <region> force_path_style true
```

`backup.sh` detects the `oci:` remote and uploads every run automatically.

## Updating the domain later

1. Point DNS at the VM.
2. `sudo sed -i 's/old-domain/new-domain/' /etc/caddy/Caddyfile`
3. Update `BASE_URL` and `DISCORD_REDIRECT_URI` in `/opt/verdant/.env`.
4. Add the new redirect in the Discord Developer Portal.
5. `sudo systemctl reload caddy && sudo systemctl restart verdant`
