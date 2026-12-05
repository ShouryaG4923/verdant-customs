"use strict";

const { SlashCommandBuilder } = require("discord.js");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("help")
    .setDescription("Show every SG's Studios command"),

  async execute(interaction) {
    await interaction.reply(ui.helpPanel());
  },
};
