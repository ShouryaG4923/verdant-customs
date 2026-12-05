# SG's Studios Bot

A Discord Components V2 bot for **SG's Studios**, a Roblox clothing studio. It handles:

- A dashboard with the studio banner, service list and live availability
- Private order tickets with claim / start / complete / cancel / close controls
- Roblox username verification with the **Verified** role
- Customer reviews with a designer, product, rating and feedback
- A Roblox tax calculator (`/tax`) using the 30% marketplace fee
- Customer credit management (`/credit`)
- A Discohook / Components V2 message sender (`/embed`)
- A welcome message and a thank-you when a member wears the server tag

Everything the bot posts uses **Components V2** — no legacy embeds or root `content` in its own panels.

## Requirements

- Node.js **18.17+** (Node 20 or 22 recommended)
- A Discord application with a bot user
- The bot invited with **Manage Channels**, **Manage Roles**, **Manage Messages**, **Send Messages**, **Embed Links**, **Attach Files**, **Read Message History**

## 1. Create the bot

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and create a new application.
2. Go to **Bot**, create the bot user and copy the token.
3. Enable **Server Members Intent** under **Privileged Gateway Intents**.
4. Go to **OAuth2 → URL Generator**, select `bot` + `applications.commands`, and grant the permissions listed above.
5. Invite the bot to **SG's Studios** (`1578369138731122719`).

## 2. Configure

Copy `.env.example` to `.env` and fill it in:

```env
DISCORD_TOKEN=your-bot-token
DISCORD_CLIENT_ID=your-application-id
SG_GUILD_ID=1578369138731122719
SG_OWNER_ID=1018449614854176868
SG_SITE_URL=https://your-public-url
PORT=3000
SG_DEFAULT_TAX=30
SG_REQUIRE_VERIFIED=true
SG_DATA_FILE=./data/store.json
```

`SG_SITE_URL` must be the public URL of this service. The bot serves its own images from `/assets/sg/…`, and Discord needs a public URL to display the banner, logo and footer.

Optional:

```env
DOCK_API_KEY=your-dock-systems-key
SG_SELF_URL=https://your-public-url
```

- `DOCK_API_KEY` switches verification from a username modal to the Dock Systems Discord → Roblox lookup.
- `SG_SELF_URL` pings the bot's own `/api/health` every 10 minutes. Useful on hosts that idle services; not needed on Wispbyte.

## 3. Install and run

```bash
npm install
npm start
```

The bot registers its slash commands in `SG_GUILD_ID` on startup and starts a small web server:

- `GET /api/health` → `{ ok, bot, uptime, guilds }`
- `GET /assets/sg/banner.jpg` → the 2000×600 banner
- `GET /assets/sg/footer.png` → the 2000×120 footer
- `GET /assets/sg/logo.png` → the studio logo

## 4. First-run checklist

1. Make sure the bot's role is **above** the roles it needs to assign (`Verified`, `Customer`).
2. Run `/setup` as the server owner. It creates:
   - Roles: Founder, Management, Designer, Verified, Customer
   - Categories: Information, Studio, Community, Staff, Orders
   - Channels: welcome, announcements, rules, dashboard, verify, order-here, order-status, reviews, vouch, general, media, suggestions, staff-chat, order-logs, bot-logs
   - Panels in dashboard, order-here, verify, reviews and order-status
3. Run `/ping` to confirm the bot is online.
4. Run `/tax amount:300` to confirm the calculator.
5. Open a test order, claim it, complete it and submit a review.

If you add channels later, `/panels` re-posts every panel in its configured channel.

## Commands

| Command | Who | What it does |
| --- | --- | --- |
| `/setup` | Admin | Create roles, channels and panels |
| `/dashboard` | Staff | Post the dashboard panel here |
| `/order-panel` | Staff | Post the order panel here |
| `/verify-panel` | Staff | Post the verification panel here |
| `/review-panel` | Staff | Post the review panel here |
| `/panels` | Staff | Re-post every configured panel |
| `/status service status` | Staff | Set a service to Open / Delayed / Closed |
| `/orders` | Staff | List open orders |
| `/verify` | Everyone | Verify a Roblox username |
| `/review` | Customers | Review a completed order |
| `/tax amount [tax]` | Everyone | Roblox tax calculator |
| `/credit add/remove/view` | Staff / Everyone | Manage or view customer credit |
| `/embed source file` | Manage Messages | Send a Discohook link or Components V2 JSON |
| `/help` | Everyone | Command list |
| `/ping` | Everyone | Latency check |

## Roblox tax

The calculator uses the 30% Roblox marketplace fee:

- Fee: `ceil(gross × 0.30)`
- Net: `gross − fee`
- To receive `N`: charge `ceil(N / 0.7)`

`/tax amount:300` shows both directions: what you receive from 300 R$, and what a buyer must pay so you receive exactly 300 R$.

## 24/7 free hosting

### Wispbyte (recommended)

Wispbyte is a free Discord bot host with a persistent panel and no sleep timer.

1. Create an account at [wispbyte.com](https://wispbyte.com) and create a **Node.js** server.
2. Upload the contents of this `sg-bot` folder (not `node_modules`).
3. Set the startup command to `node index.js`.
4. Add every variable from `.env` in the panel's **Environment Variables** section.
5. Set `SG_SITE_URL` to the public URL Wispbyte gives the server, then restart.
   - Copy the port from **Console → Server info → Address** (the number after `:`) into `PORT`.
   - `SG_SITE_URL` is `http://` plus that same address, for example `http://node.wispbyte.com:1234`.
6. Check the console for `[bot] Logged in as …` and `[bot] Registered … command(s)`.
7. Run `/setup` in Discord.

Keep the `data/` folder backed up. It contains orders, reviews and verifications.

### Other hosts

The bot is a normal Node process with one HTTP port. It works on Railway, Fly.io, a VPS, or any Pterodactyl-style panel. On hosts that idle free services (Render, Railway free), set `SG_SELF_URL` to the public URL so the bot pings itself. For a Docker host:

```bash
docker build -t sgs-studios-bot .
docker run -d --env-file .env -p 3000:3000 -v "$PWD/data:/app/data" sgs-studios-bot
```

## Data and privacy

`data/store.json` stores order briefs, Roblox usernames, reviews and verification records. It is written atomically and is ignored by git. Delete it to reset the bot; panels will need `/panels` again.

## Project layout

```
sg-bot/
  index.js                 bot bootstrap + web server
  config.js                brand, guild, services, channel layout
  store.js                 JSON persistence
  ui.js                    every Components V2 panel and card
  permissions.js           owner / admin / staff checks
  roblox.js                Roblox lookup + tax math
  logging.js               staff log channel
  commands/                slash commands
  events/                  ready, interactions, joins, tag updates
  systems/                 setup, orders, verification, reviews, embed
  public/assets/sg/        banner, footer, logo
  tools/showcase/          standalone Python clothing showcase tool
```
