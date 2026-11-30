# Verdant Customs — HANDOFF

> Snapshot: 30 Nov 2026. Working tree **clean**, all work committed.

## 🟢 LIVE IN PRODUCTION

| | |
|---|---|
| **Site** | **https://verdant-customs.onrender.com** |
| Plan / region | Render **free** · singapore · auto-deploy on `git push` |
| Service | `srv-dc6rdjs0916s73935seg` |
| Workspace | `tea-dc6qreou01pc739n42og` ("My Workspace") |
| Repo | https://github.com/ShouryaG4923/verdant-customs (**public** — Render can't clone private repos without its GitHub integration) |
| Local dev | http://localhost:3000 (`npm.cmd install; node server.js`) |

**Verified live:** `/api/services` 200 · `/` 200 (138 KB) · OAuth `302` with exact
`redirect_uri=https://verdant-customs.onrender.com/api/auth/discord/callback` ·
`POST /api/auth/dev` → **403** (`DEV_LOGIN=0`) · unauth `/api/staff/*` → **401** ·
`/api/portfolio/winter-uniform-set` → 200.

**Env set on Render:** `BASE_URL` (drives `DISCORD_REDIRECT_URI` + secure cookies),
`NODE_VERSION=24`, `DEV_LOGIN=0`, `DISCORD_CLIENT_ID/SECRET`, `STAFF_IDS`,
`DESIGNER_IDS`, `SESSION_SECRET`. `BASE_URL` change auto-triggered a redeploy.

**Render MCP is configured and authenticated** — plugin, 21 skills, 2 commands,
agent and `render` MCP server installed to `~/.config/opencode/`. API key is embedded
literally in `~/.config/opencode/opencode.json` (OpenCode cannot expand `{env:...}`
for vars created after it started).

---

## 1. What this is

Full-stack website for **Verdant Customs** (modelled on asbcustoms.com), with a real backend:
Discord sign-in, course sales/access, portfolio approvals, live order status, two-rank roles.

**Stack:** Node 26 + Express + `node:sqlite` (NO native deps) + `express-session`.
Single process serves API + static SPA. Uploads are base64 JSON (no multer).

```
verdant-customs/
  server.js          API + auth + roles + static
  public/index.html  ENTIRE SPA (CSS + JS), hash-routed
  public/assets/     banner-small.png (hero), logo-square.png, giveaway.png
  .env               secrets  (GITIGNORED — not in repo)
  .env.example       template
  render.yaml        Render deploy config
  data.db            SQLite (GITIGNORED, auto-migrates on boot)
  uploads/           uploaded images
```

---

## 2. Ranks (the core feature)

`.env` decides everything — DB `users.role` follows it:

| Env var | Value | Rank | Can do |
|---|---|---|---|
| `STAFF_IDS` | `1455196560357982219` | **management** | everything: staff panel, approvals, order status, roles, courses, settings |
| `DESIGNER_IDS` | `1018449614854176868`, `1566490123762143243` | **designer** | submit portfolio → needs management approval |
| — | anyone else | **member** | buy courses, request access, track orders |

Verified: member `403` on all staff routes + submit; designer `200` on submit but `403` on staff;
management `200` everywhere. Client can NO LONGER self-promote (dev login ignores requested role).

**Staff nav button only appears for management; "Submit work" only for designer/management.**

---

## 3. Discord OAuth — working

- App `Verdant Customs`, Client ID `1576918320744235111` (+ secret in `.env`)
- Redirect registered in Discord portal: `http://localhost:3000/api/auth/discord/callback`
- Verified `302 → discord.com/oauth2/authorize?client_id=...` and a real sign-in completed.
- **When deploying:** add `<PROD_URL>/api/auth/discord/callback` as a 2nd redirect,
  set `BASE_URL` and `DISCORD_REDIRECT_URI` env vars on Render.
- `DEV_LOGIN=1` locally (dev sign-in fallback in the modal).
  **`DEV_LOGIN=0` in render.yaml** — leaving it on in prod would be a security hole.

---

## 4. Routes (hash SPA)

`#/` home · `#/courses` · `#/portfolios` · `#/portfolio/:slug` (shareable) · `#/orders`
`#/news` · `#/legal` · `#/access` · `#/submit` (designer) · `#/dashboard` · `#/staff` (management)

### API
```
GET  /api/me                        GET  /api/settings
GET  /api/courses                   GET  /api/services        <- order status (public)
GET  /api/portfolios                GET  /api/portfolio/:slug
GET  /api/me/courses                POST /api/access
POST /api/auth/discord  + /callback  POST /api/auth/logout
POST /api/auth/dev                  POST /api/upload            (designer)
POST /api/portfolio/submit          GET  /api/me/portfolio
DELETE /api/me/portfolio/:id

-- management only (requireManagement) --
GET  /api/staff/overview | access | orders | courses | portfolio | users
POST /api/staff/access/:id/:approve|deny
POST /api/staff/portfolio/:id/approve|reject|feature
POST|PATCH|DELETE /api/staff/portfolio[/:id]
POST|PATCH|DELETE /api/staff/orders[/:id]
POST|PATCH|DELETE /api/staff/services[/:id]      <- order status rows
POST|PATCH|DELETE /api/staff/courses[/:id]
POST /api/staff/users/:id/role   {role: management|designer|member}
POST /api/staff/users/:id/verify
POST /api/staff/settings
```

---

## 5. Staff panel — 8 tabs (all verified rendering)

Overview · Access requests · Orders · **Order status** (new) · Courses ·
**Portfolio** (approval queue + published w/ copy-link) · **Users** (rank selector) · Settings

Statuses: order-status rows = `open|delayed|closed`. Order fulfilment = `pending|paid|in_progress|delivered|cancelled`.

---

## 6. Completed requirements (the 6 requested changes)

1. **Animations** — count-up numbers, marquee ticker, button ripples, 3D card tilt,
   magnetic buttons, scroll progress bar, shimmer gradient text, page transitions,
   extended `.rv` / `.rv-x` / `.rv-s` reveals, `data-count` counters.
2. **Custom cursor** — ring + dot, lags behind pointer, grows on interactive elements,
   `body.cur-on`. Auto-disabled on touch (`hover:none`) — **expected**.
3. **Vinnie v2** — layered tile, gloss gradient, rim light, cheeks, eye highlights,
   leaf with veins, hands, ground shadow. Arm/eye/leaf pivots updated.
   - FIXED: `prefers-reduced-motion` used to `display:none` him → **that's why he was invisible**
   - FIXED: scroll-hide could strand him off-screen → now failsafe returns him after 2.6 s
   - FIXED: `initMascot` now runs even if `render()` throws; z-index 45
4. **Order status** — public `#/orders` + Home section, ASB-style rows with pulsing
   status dots + legend + "Order in the Discord". Fully controlled from Staff → Order status.
5. **Designer portfolio** — `#/submit` form (title/category/tags/details/image) →
   `pending` → management Approve/Reject → public `#/portfolio/:slug` with copyable share link.
   Seeded slugs backfilled (`winter-uniform-set`, `group-livery-pack`, `server-brand-kit`, `event-gfx`).
6. **Two ranks** — `management` / `designer` badges, nav CTAs, account menu explains each rank,
   Staff → Users has a per-user rank `<select>`.

---

## 7. Bugs found & fixed during verification (do not regress)

- Staff page gated on `state.me.is_staff`, which the API no longer returns → **always 403**.
- Users tab called `POST /api/staff/users/:id/staff` — **endpoint never existed** → now `/role`.
- Router fallback assigned the route **string** instead of the page fn →
  `page is not a function` on `#/portfolio/:slug`.
- Seeded portfolio rows had `slug=''` → share links 404'd → backfill migration added.
- `/api/auth/dev` let any client request `role: management` → now only `.env` grants rank.
- Dev logins overwrote usernames (`probe`) → cleaned; OAuth self-heals on next sign-in.

---

## 8. Git

Repo initialised at project root. **`git` installed via winget** (`C:\Program Files\Git\bin\git.exe`
— NOT on PATH in this shell; use the full path).
Commits:
```
57a3bb3 Neutral placeholder text on portfolio submit form
4ca7ae1 Verdant Customs: Discord OAuth, two-rank roles, order status, portfolio approvals, animations
```
`.env`, `data.db*`, `node_modules` are **correctly excluded** — verified with `git ls-files`.

---

## 9. Deploy — free, with a verdantcustoms domain

**GitHub:** `gh` installed via winget but **NOT on PATH and NOT authenticated**.
Fix PATH (new shell) or call full path, then:
```
gh auth login
gh repo create verdant-customs --private --source . --push
```

**Render (free, Hobby):**
- `render.yaml` is committed — build `npm install`, start `npm start`,
  health check `/api/services`, `NODE_VERSION=24`, **`DEV_LOGIN=0`**
- New Service → Web Service → point at the repo → Render reads `render.yaml`
- **Custom domains ARE free on Render's free plan (2 domains) with free Let's Encrypt TLS.**
  So `verdantcustoms.com` works at $0 hosting — only the **domain itself costs ~$8–12/yr**
  (Namecheap/Porkbun/Cloudflare Registrar).
- Truly $0 total → use the free `*.onrender.com` subdomain, or a free subdomain from
  `is-a.dev` / `eu.org` (e.g. `verdantcustoms.is-a.dev`).

**Set these on Render:** `BASE_URL`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`,
`DISCORD_REDIRECT_URI`, (`STAFF_IDS`/`DESIGNER_IDS` already in render.yaml).

**Caveat:** Render free disk is **ephemeral** — `data.db` and `uploads/` reset on
redeploy/restart. Fine for settings/courses, bad for orders/registrations.
If that matters: Fly.io free + volume, or move to Postgres later.

---

## 10. Known TODO / next actions

- [ ] `gh auth login` → push → Render deploy → live URL
- [ ] Add prod Discord redirect URI once the public URL exists
- [ ] Staff panel "Order status" — confirm rows look right with real content
- [ ] Portfolio images: all 4 seeded pieces are image-less ("no image yet")
- [ ] Consider Postgres (Neon/Supabase free) if data must survive deploys
- [ ] Older unrelated tasks still open elsewhere:
      `formal-02.png` wrong image on SGMAFIA portfolio, leaked Discord token not rotated,
      Netlify shows stale deploy, Horizon ticket bot not uploaded

## 11. Gotchas

- Use **`npm.cmd`** (PowerShell blocks `npm.ps1`)
- Port busy: `Get-NetTCPConnection -LocalPort 3000 -State Listen | % { Stop-Process -Id $_.OwningProcess -Force }`
- `browser.screenshot` fails without a visible desktop → use `browser.evaluate` + `browser.console`
- Browser probes **race page boot** — a freshly opened tab reads `appLen 0` before
  `boot()` finishes. Open the tab, then probe in a *separate* call.
- `count-up` / `.rv` reveals look broken when the tab is **hidden** (rAF + IntersectionObserver
  don't fire). Not a bug — check in a visible tab.
