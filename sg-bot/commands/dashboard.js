"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const store = require("../data");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("dashboard")
    .setDescription("Post the SG's Studios dashboard in this channel"),

  async execute(interaction) {
    if (!(await requireStaff(interaction))) return;
    await interaction.channel.send(ui.dashboardPanel(store.layout(), store.serviceStatus()));
    await interaction.reply(ui.successPanel("Dashboard posted", `Posted in <#${interaction.channelId}>.`));
  },
};
