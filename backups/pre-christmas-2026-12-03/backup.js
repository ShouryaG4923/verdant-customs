"use strict";
/**
 * Full pre-Christmas snapshot of the Verdant Customs Discord server.
 * Saves roles (with icon images), emojis, guild info and channels.
 * Run: node backups/pre-christmas-2026-12-03/backup.js
 */
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const projectRoot = path.resolve(root, "..", "..");

const env = {};
for (const line of fs.readFileSync(path.join(projectRoot, ".env"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const token = env.DISCORD_TOKEN || env.DISCORD_BOT_TOKEN;
const guild = env.DISCORD_GUILD_ID || env.GUILD_ID;
if (!token || !guild) throw new Error("Missing DISCORD_TOKEN or guild id in .env");

const api = async (p) => {
  const r = await fetch("https://discord.com/api/v10" + p, {
    headers: { authorization: `Bot ${token}` },
  });
  if (!r.ok) throw new Error(`${p} -> ${r.status} ${await r.text()}`);
  return r.json();
};

const write = (name, data) => {
  fs.writeFileSync(path.join(root, name), JSON.stringify(data, null, 2));
  console.log(`WROTE ${name}`);
};

/* The 32 emojis uploaded on 3 Dec 2026, so a revert can remove exactly these. */
const ADDED_EMOJI_IDS = [
  "1577935315492929606", "1577935320060792943", "1577935324800229376",
  "1577935330613403709", "1577935335013482569", "1577935339581079604",
  "1577935343938969601", "1577935348661489815", "1577935352818045048",
  "1577935356655833130", "1577935362234257498", "1577935366994796706",
  "1577935371176644758", "1577935375911882893", "1577935380928528475",
  "1577935385953173545", "1577935390344745040", "1577935395235041362",
  "1577935399337205790", "1577935404542337074", "1577935409479032852",
  "1577935414298288148", "1577935420107264060", "1577935424964272168",
  "1577935429083209851", "1577935433407406110", "1577935438331510934",
  "1577935442748252240", "1577935447307591803", "1577935452550463552",
  "1577935457436696618", "1577935462381781082",
];

(async () => {
  const [guildData, roles, emojis, channels] = await Promise.all([
    api(`/guilds/${guild}?with_counts=true`),
    api(`/guilds/${guild}/roles`),
    api(`/guilds/${guild}/emojis`),
    api(`/guilds/${guild}/channels`),
  ]);

  write("guild.json", guildData);
  write("roles.json", roles);
  write("emojis.json", emojis);
  write("channels.json", channels);

  const added = emojis.filter((e) => ADDED_EMOJI_IDS.includes(e.id));
  write("added-emojis.json", added);
  const missingAdded = ADDED_EMOJI_IDS.filter((id) => !emojis.some((e) => e.id === id));
  if (missingAdded.length) console.log(`WARN  ${missingAdded.length} of the 32 new emojis are missing from the guild`);

  const iconDir = path.join(root, "icons");
  fs.mkdirSync(iconDir, { recursive: true });
  let downloaded = 0, failed = 0;
  for (const role of roles) {
    if (!role.icon) continue;
    const animated = role.icon.startsWith("a_");
    const ext = animated ? "gif" : "png";
    const url = `https://cdn.discordapp.com/role-icons/${role.id}/${role.icon}.${ext}?size=256`;
    const r = await fetch(url);
    if (!r.ok) {
      console.log(`MISS  icon ${role.name} (${role.id}) -> ${r.status}`);
      failed++;
      continue;
    }
    const buf = Buffer.from(await r.arrayBuffer());
    fs.writeFileSync(path.join(iconDir, `${role.id}.${ext}`), buf);
    downloaded++;
  }

  const withIcons = roles.filter((r) => r.icon).length;
  console.log(`\nSnapshot complete.`);
  console.log(`  roles:    ${roles.length} (${withIcons} with custom icons, ${downloaded} icons saved, ${failed} failed)`);
  console.log(`  emojis:   ${emojis.length} (${added.length} from the Christmas pack)`);
  console.log(`  channels: ${channels.length}`);
  console.log(`  folder:   ${root}`);
})().catch((err) => {
  console.error("BACKUP FAILED:", err.message);
  process.exit(1);
});
