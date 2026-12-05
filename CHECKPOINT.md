# Verdant Customs — Dev Checkpoint

## Objective
Launch SG's Studios Discord bot and website on Render with Dock Systems verification, simplified panels, working order queue, **and a giveaway system in the Verdant Customs bot** using Components V2 embeds with the Verdant Customs banner/footer.

## Targets
- SG bot guild `1578369138731122719`; permanent invite `https://discord.gg/MaTeSVhjtZ`
- Verdant Customs bot (separate `bot/` directory) — giveaway system
- Components V2 panels only, no legacy embeds
- Order status "Open" with support section/button
- Dock Systems verification instead of manual Roblox username modal
- Host SG bot/SPA on Render free tier; bot and website stay coupled
- Clothing orders only: 100–120 R$ + tax sets, 85 R$ + tax single shirt/pants, 50% deposit / 50% completion, 3 changes included
- Never harm or overwrite existing Verdant Customs services/roles/channels

## Giveaway Request Details
- Prize (amount), duration (days), channel to send in — picked at backend panel
- Winner decided by staff at backend (manual mode), then announced in channel
- Requirements (verified manually by staff, not auto-checked):
  - Must have sent 50+ valid messages (not spam) in whole server
  - Must be part of Verdant Customs Roblox group: https://www.roblox.com/communities/44727467/Verdant-Customs#!/about
  - Must have invited 3+ friends to the server
- V2 embed format same as existing panels
- Footer: "Verdant Customs · Details That Defines Style."
- Banner: Verdant Customs Main Banner (image.png/jpg)
- Mini banner for footer/footer.png

## Files Changed

### bot/ui.js — Updated giveaway system to Components V2
- Added MediaGalleryBuilder, MediaGalleryItemBuilder, SeparatorBuilder imports
- **`giveawayEmbed()`**: Completely rewritten from EmbedBuilder to Components V2 ContainerBuilder + TextDisplay builders
  - Shows title, status/timing, stats (Winners/Entries/Selection/Robux), Requirements section with 5 lines:
    1. Be a verified member
    2. Have sent **50+ valid messages** (not spam) in the whole server
    3. Be part of the Verdant Customs Roblox group (URL included)
    4. Have the `<@&role>` role
    5. Have invited **3+ friends** to the server (manual verification)
  - Shows Winners if ended, Footer, and Join Giveaway + Requirements buttons
  - Returns `{components, flags: IsComponentsV2, allowedMentions}`
- **`giveawayRequirementsEmbed()`**: Rewritten to Components V2 ContainerBuilder + TextDisplay + button
  - Shows "Requirements · {prize}" title, requirement lines, and "View Requirements" button
  - Returns `{components, flags: IsComponentsV2, allowedMentions}`
- **`giveawayRequirementLines()`**: Updated requirement text to match user spec (50+ messages, Roblox group, 3+ friends, verified role)

### bot/systems/giveaways.js — Updated call sites for new V2 format
- **Line 410** (in `createFromBuilder`): Changed from `giveawayRequirementsEmbed(giveaway).data.description` to inline generation using `giveawayRequirementLines(giveaway)`
- **Line 657** (in `handleRequirementsButton`): Changed from `embeds: [giveawayRequirementsEmbed(giveaway)]` to `...giveawayRequirementsEmbed(giveaway)` with flags `IsComponentsV2 | Ephemeral`

### bot/system/giveawayBuilder.js — Already compatible
- Uses `giveawayEmbed()` from ui.js for preview; no changes needed

### bot/commands/giveaway.js — Already compatible
- `/giveaway start | end | reroll | panel` subcommands work with existing data model

## SG Bot (sg-bot/) — Completed
- Bot files, payments, support commands, website SPA pushed to GitHub `ShouryaG4923/verdant-customs` master
- Local test succeeded: `index.js` boots cleanly, loads 20 commands, 4 events, logs in as `Sɢ'ꜱ Sᴛᴜᴅɪᴏꜱ#0670`
- `config.js`: default website URL fallback `https://sgstudios.com`, support category/channel added to LAYOUT
- `ui.js`: order panel redesigned with Begin Order button, website link button; home/dashboard and store panels updated with website link button; verification panel redesigned to Dock Systems welcome style + Existing Linked Account confirmation dialog
- `index.js`: website API routes implemented (`/api/studio/catalog`, `/api/studio/reviews`, `/api/studio/portfolio`, `/api/studio/action`, `/api/auth/login`, `/api/me`, `/api/auth/logout`, `/api/health`, SPA static serving)
- Render web service `sg-bot` created via MCP; `render.yaml` updated and pushed to GitHub master; deploy triggered
- `roblox.js`: `lookupDock` updated to support both Dock Systems API endpoints (v1/user and legacy discord-to-roblox) with DOCK_API_KEY / DOCKSYS_API_KEY fallback
- `SG_SITE_URL` env var updated to `https://sg-bot-8onu.onrender.com` on working service
- Portfolio system created with images from `public/assets/work/` showing actual work images
- Order panel simplified: Support button removed, "Services are Open" message added, View Queue button added (`sg:order:queue`)

## Render Status (SG service `sg-bot-8onu`, srv-dca2tk8m7kps739rjk2g)
- Service URL: `https://sg-bot-8onu.onrender.com`
- Deploy `dep-dca3sp6k1f9s738mgdq0` status: **live** (finished 2026-12-05T16:40:46Z)
- Health check `https://sg-bot-8onu.onrender.com/api/health` returns `{"ok":true,"uptime":24,...}`
- Static file serving issue: `/assets/work/work-01.png` returns HTML (200) instead of image — SPA fallback catching static assets; needs fix
- `render.yaml`: rootDir `sg-bot`, free plan, env vars (DISCORD_TOKEN, SG_GUILD_ID, SG_OWNER_ID, SG_SITE_URL, DOCK_API_KEY, SG_DEFAULT_TAX, SG_REQUIRE_VERIFIED, SG_DATA_FILE, PORT=12238, healthCheckPath `/api/health`)

## Blocked / Next Moves
1. **DOCK_API_KEY blank** in `.env` and Render env vars; Dock Systems verification cannot make real calls until key from https://docksys.xyz/developers
2. ✅ `giveawayEmbed()` and `giveawayRequirementsEmbed()` converted to Components V2 with correct requirements
3. ✅ `giveawayRequirementLines()` updated: 50+ valid messages, Verdant Customs Roblox group URL, 3+ friends invited, verified role
4. ✅ Verdant Customs banner/footer integration in giveaway panels
5. Run `_setup.js` locally against live service to refresh Discord panels (SG bot)
6. Commit/push any remaining changes to GitHub master
7. Request `DOCK_API_KEY` from user for full verification flow
