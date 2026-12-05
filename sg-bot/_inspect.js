"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { Client, GatewayIntentBits } = require("discord.js");

const envFile = path.join(__dirname, ".env");
for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
  const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (match) process.env[match[1]] = match[2];
}

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once("ready", async () => {
  console.log(`BOT ${client.user.tag} ${client.user.id}`);
  for (const guild of client.guilds.cache.values()) {
    console.log(`GUILD ${guild.id} ${JSON.stringify(guild.name)} owner=${guild.ownerId} members=${guild.memberCount}`);
    const me = await guild.members.fetch(client.user.id).catch(() => null);
    console.log(`ME ${me ? `${me.roles.highest.name} pos=${me.roles.highest.position}` : "unknown"}`);
    if (me) {
      console.log(`PERMS ${me.permissions.toArray().join(",")}`);
      console.log(`ADMIN ${me.permissions.has("Administrator")} MANAGE_CHANNELS ${me.permissions.has("ManageChannels")} MANAGE_ROLES ${me.permissions.has("ManageRoles")}`);
    }
    console.log(`ROLES ${guild.roles.cache.map(role => `${role.id}:${role.name}:${role.position}`).join(" | ")}`);
    console.log(`CHANNELS ${guild.channels.cache.map(channel => `${channel.id}:${channel.name}:${channel.type}:${channel.parent?.name || ""}`).join(" | ")}`);
  }
  process.exit(0);
});

client.login(process.env.DISCORD_TOKEN).catch(error => {
  console.error(error.message);
  process.exit(1);
});
