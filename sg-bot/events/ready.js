"use strict";

const { ActivityType, Events } = require("discord.js");
const { GUILD_ID } = require("../config");
const { startPaymentPoller } = require("../systems/payments");
const giveaways = require("../systems/giveaways");
const { autoSetup } = require("../systems/setup");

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

    try {
      giveaways.restore(client);
    } catch (error) {
      console.error(`[giveaway] restore failed: ${error.message}`);
    }

    if (process.env.SG_AUTO_SETUP !== "false" && GUILD_ID) {
      try {
        const guild = await client.guilds.fetch(GUILD_ID);
        await autoSetup(guild);
      } catch (error) {
        console.error(`[setup] auto setup failed: ${error.message}`);
      }
    }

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
