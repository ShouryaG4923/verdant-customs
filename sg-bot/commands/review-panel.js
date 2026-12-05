"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("review-panel")
    .setDescription("Post the review panel in this channel"),

  async execute(interaction) {
    if (!(await requireStaff(interaction))) return;
    await interaction.channel.send(ui.reviewPanel());
    await interaction.reply(ui.successPanel("Review panel posted", `Posted in <#${interaction.channelId}>.`));
  },
};
