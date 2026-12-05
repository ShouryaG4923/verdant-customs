"use strict";

const fs = require("node:fs");
const path = require("node:path");

const envFile = path.join(__dirname, ".env");
for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
  const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (match) process.env[match[1]] = match[2];
}

async function main() {
  const appId = process.env.DISCORD_CLIENT_ID;
  const response = await fetch(`https://discord.com/api/v10/applications/${appId}/emojis`, {
    headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` },
  });
  if (!response.ok) {
    console.error(`HTTP ${response.status}: ${await response.text()}`);
    process.exit(1);
  }
  const body = await response.json();
  for (const emoji of body.items || []) {
    console.log(`${emoji.animated ? "a" : "s"} ${emoji.name} ${emoji.id} <${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`);
  }
}

main();
