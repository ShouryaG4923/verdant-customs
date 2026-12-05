"use strict";

const { SlashCommandBuilder } = require("discord.js");
const verification = require("../systems/verification");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("verify")
    .setDescription("Verify your Roblox username"),

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply(ui.errorPanel("Verification is only available inside the server."));
    }
    return verification.showModal(interaction);
  },
};
