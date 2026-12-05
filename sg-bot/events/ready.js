"use strict";

const { ActivityType, Events } = require("discord.js");
const { GUILD_ID } = require("../config");
const { startPaymentPoller } = require("../systems/payments");

module.exports = {
  name: Events.ClientReady,
  once: true,

  async execute(client) {
    console.log(`[bot] Logged in as ${client.user.tag}`);
    client.user.setPresence({
      activities: [{ name: "SG's Studios orders", type: ActivityType.Watching }],
      status: "online",
    });
    startPaymentPoller(client);

    const commands = [...client.commands.values()].map(command => command.data.toJSON());
    try {
      if (GUILD_ID) {
        const guild = await client.guilds.fetch(GUILD_ID);
        await guild.commands.set(commands);
        console.log(`[bot] Registered ${commands.length} command(s) in ${guild.name}.`);
      } else {
        await client.application.commands.set(commands);
        console.log(`[bot] Registered ${commands.length} global command(s).`);
      }
    } catch (error) {
      console.error(`[bot] Command registration failed: ${error.message}`);
    }
  },
};
