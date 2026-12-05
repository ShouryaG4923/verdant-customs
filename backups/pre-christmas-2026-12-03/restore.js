"use strict";
/**
 * Restore the Verdant Customs Discord roles from the pre-Christmas snapshot.
 *
 *   node backups/pre-christmas-2026-12-03/restore.js
 *   node backups/pre-christmas-2026-12-03/restore.js --positions
 *   node backups/pre-christmas-2026-12-03/restore.js --emojis
 *
 * Default: restores every role's name, colour, custom icon / unicode emoji,
 * hoist and mentionable flag.
 * --positions: also restores the original role order (heavy rate limit).
 * --emojis: also deletes the 32 Christmas emojis added on 3 Dec 2026.
 */
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const projectRoot = path.resolve(root, "..", "..");
const args = new Set(process.argv.slice(2));

const env = {};
for (const line of fs.readFileSync(path.join(projectRoot, ".env"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const token = env.DISCORD_TOKEN || env.DISCORD_BOT_TOKEN;
const guild = env.DISCORD_GUILD_ID || env.GUILD_ID;
if (!token || !guild) throw new Error("Missing DISCORD_TOKEN or guild id in .env");

const roles = JSON.parse(fs.readFileSync(path.join(root, "roles.json"), "utf8"));
const addedEmojis = JSON.parse(fs.readFileSync(path.join(root, "added-emojis.json"), "utf8"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (method, p, body) => {
  const r = await fetch("https://discord.com/api/v10" + p, {
    method,
    headers: { authorization: `Bot ${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: r.status, ok: r.ok, data };
};

const retry = async (method, p, body, label) => {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await api(method, p, body);
    if (res.status !== 429) return res;
    const wait = Math.ceil((Number(res.data?.retry_after) || 2) * 1000) + 400;
    console.log(`RATE  ${label} — waiting ${wait}ms (attempt ${attempt})`);
    await sleep(wait);
  }
  return api(method, p, body);
};

(async () => {
  console.log(`Restoring ${roles.length} roles from snapshot...\n`);

  let ok = 0, failed = 0;
  for (const role of roles.sort((a, b) => b.position - a.position)) {
    if (role.id === guild) continue; // @everyone

    const body = {
      name: role.name,
      color: role.color,
      colors: role.colors || {
        primary_color: role.color,
        secondary_color: null,
        tertiary_color: null,
      },
      hoist: role.hoist,
      mentionable: role.mentionable,
    };

    if (role.icon) {
      const png = path.join(root, "icons", `${role.id}.png`);
      const gif = path.join(root, "icons", `${role.id}.gif`);
      const file = fs.existsSync(png) ? png : fs.existsSync(gif) ? gif : null;
      if (!file) {
        console.log(`WARN  ${role.name}: original icon file missing, leaving icon unchanged`);
      } else {
        const mime = file.endsWith(".gif") ? "image/gif" : "image/png";
        body.icon = `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
      }
    } else if (role.unicode_emoji) {
      body.icon = null;
      body.unicode_emoji = role.unicode_emoji;
    } else {
      body.icon = null;
      body.unicode_emoji = null;
    }

    const res = await retry("PATCH", `/guilds/${guild}/roles/${role.id}`, body, role.name);
    if (res.ok) {
      console.log(`OK    ${role.name}`);
      ok++;
    } else {
      console.log(`FAIL  ${role.name}  ${res.status} ${JSON.stringify(res.data).slice(0, 180)}`);
      failed++;
    }
    await sleep(350);
  }

  if (args.has("--positions")) {
    console.log("\nRestoring role positions...");
    const body = roles
      .filter((r) => r.id !== guild)
      .map((r) => ({ id: r.id, position: r.position }));
    const res = await retry("PATCH", `/guilds/${guild}/roles`, { roles: body }, "positions");
    console.log(res.ok ? "OK    positions" : `FAIL  positions  ${res.status} ${JSON.stringify(res.data).slice(0, 180)}`);
  }

  if (args.has("--emojis")) {
    console.log("\nDeleting the 32 Christmas emojis...");
    let removed = 0, emojiFailed = 0;
    for (const emoji of addedEmojis) {
      const res = await retry("DELETE", `/guilds/${guild}/emojis/${emoji.id}`, null, emoji.name);
      if (res.ok || res.status === 404) {
        console.log(`DEL   ${emoji.name}`);
        removed++;
      } else {
        console.log(`FAIL  ${emoji.name}  ${res.status} ${JSON.stringify(res.data).slice(0, 160)}`);
        emojiFailed++;
      }
      await sleep(350);
    }
    console.log(`Emojis removed: ${removed}, failed: ${emojiFailed}`);
  }

  console.log(`\nRestore complete. restored=${ok} failed=${failed}`);
  if (!args.has("--positions")) console.log("Role order untouched. Add --positions to restore it.");
  if (!args.has("--emojis")) console.log("Christmas emojis kept. Add --emojis to remove them.");
})().catch((err) => {
  console.error("RESTORE FAILED:", err.message);
  process.exit(1);
});
