"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("verify-panel")
    .setDescription("Post the verification panel in this channel"),

  async execute(interaction) {
    if (!(await requireStaff(interaction))) return;
    await interaction.channel.send(ui.verifyPanel());
    await interaction.reply(ui.successPanel("Verification panel posted", `Posted in <#${interaction.channelId}>.`));
  },
};
