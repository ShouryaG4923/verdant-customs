"use strict";
const fs = require("node:fs");
const path = require("node:path");
const envPath = path.join(__dirname, "..", ".env");
fs.readFileSync(envPath, "utf8").split(/\r?\n/).forEach((l) => {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i.exec(l);
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
});

const token = process.env.DISCORD_TOKEN;
const guild = process.env.GUILD_ID;

async function main() {
  const res = await fetch(`https://discord.com/api/v10/guilds/${guild}/emojis`, {
    headers: { Authorization: "Bot " + token },
  });
  const emojis = await res.json();
  console.log(
    emojis.map((e) => `${e.name} (${e.id}) animated=${e.animated}`).join("\n")
  );
}

main().catch((e) => console.error(e));
