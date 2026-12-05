"use strict";

const { SlashCommandBuilder } = require("discord.js");
const support = require("../systems/support");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("support")
    .setDescription("Open a private support ticket"),

  async execute(interaction) {
    return support.start(interaction);
  },
};
