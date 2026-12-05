"use strict";
const fs = require("node:fs");
const path = require("node:path");
const envPath = path.join(__dirname, "..", ".env");
fs.readFileSync(envPath, "utf8").split(/\r?\n/).forEach((l) => {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i.exec(l);
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
});

const token = process.env.DISCORD_TOKEN;
const app = process.env.CLIENT_ID;
const guild = process.env.GUILD_ID;

async function main() {
  const meRes = await fetch("https://discord.com/api/v10/users/@me", {
    headers: { Authorization: "Bot " + token },
  });
  const me = await meRes.json();
  console.log("bot:", me.username, me.id, meRes.status);

  const cmdRes = await fetch(
    `https://discord.com/api/v10/applications/${app}/guilds/${guild}/commands`,
    { headers: { Authorization: "Bot " + token } }
  );
  const cmds = await cmdRes.json();
  console.log(
    "guild commands:",
    Array.isArray(cmds) ? cmds.map((c) => c.name).join(", ") : JSON.stringify(cmds)
  );

  const globalRes = await fetch(
    `https://discord.com/api/v10/applications/${app}/commands`,
    { headers: { Authorization: "Bot " + token } }
  );
  const globals = await globalRes.json();
  console.log(
    "global commands:",
    Array.isArray(globals) ? globals.map((c) => c.name).join(", ") : JSON.stringify(globals)
  );
}

main().catch((e) => console.error(e));
