"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { Client, GatewayIntentBits } = require("discord.js");

const envFile = path.join(__dirname, ".env");
for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
  const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (match) process.env[match[1]] = match[2];
}

const { setupGuild } = require("./systems/setup");

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once("ready", async () => {
  try {
    const guild = await client.guilds.fetch(process.env.SG_GUILD_ID);
    console.log(`SETUP ${guild.name} (${guild.id})`);
    const result = await setupGuild(guild);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.stack || error);
    process.exitCode = 1;
  } finally {
    client.destroy();
    process.exit(process.exitCode || 0);
  }
});

client.login(process.env.DISCORD_TOKEN).catch(error => {
  console.error(error.message);
  process.exit(1);
});
