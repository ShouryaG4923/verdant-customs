# Pre-Christmas server snapshot — 3 December 2026

Full backup of the Verdant Customs Discord server taken **before** the Christmas role theme was applied, so everything can be reverted exactly.

## What's saved

| File | Contents |
| --- | --- |
| `guild.json` | Guild name, icon/banner hashes, features, boost tier, member counts |
| `roles.json` | All 95 roles with name, colour, gradient colours, position, permissions, hoist, mentionable, icon hash, unicode emoji |
| `icons/` | All 76 custom role icons downloaded as PNG (256px) |
| `emojis.json` | All 182 custom emojis |
| `added-emojis.json` | The 32 Christmas emojis added on 3 Dec 2026 (the only ones a revert would delete) |
| `channels.json` | All 77 channels with names, topics, types and permission overwrites |

## Restore

```powershell
cd "C:\Users\Administrator\OneDrive\Documents\Default Project\verdant-customs"
node backups\pre-christmas-2026-12-03\restore.js
```

That restores every role's name, colour, custom icon (or unicode emoji), hoist and mentionable flag.

Optional flags:

```powershell
# Also restore the original role order (Discord rate-limits this heavily)
node backups\pre-christmas-2026-12-03\restore.js --positions

# Also delete the 32 Christmas emojis added on 3 Dec 2026
node backups\pre-christmas-2026-12-03\restore.js --emojis

# Full revert
node backups\pre-christmas-2026-12-03\restore.js --positions --emojis
```

Roles are matched by **ID**, so renaming roles during the event does not break the restore.

## Notes

- Discord-managed roles (Server Booster, bot roles) were never edited and are skipped.
- The `🔒` role and all separator roles are included.
- Role icons are stored as PNG. If any icon was animated, only a still frame was captured.
- `restore.js` reads the bot token and guild ID from `.env` at the project root.
- Keep this folder until the Christmas theme is no longer needed.
