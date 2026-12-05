"use strict";

const { SlashCommandBuilder } = require("discord.js");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Check the bot latency"),

  async execute(interaction) {
    const started = Date.now();
    await interaction.reply(
      ui.successPanel(
        "Pong",
        `WebSocket: **${Math.round(interaction.client.ws.ping)}ms**\nRound trip: **${Date.now() - started}ms**`
      )
    );
  },
};
