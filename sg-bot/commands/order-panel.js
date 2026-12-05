"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const store = require("../data");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("order-panel")
    .setDescription("Post the order panel in this channel"),

  async execute(interaction) {
    if (!(await requireStaff(interaction))) return;
    await interaction.channel.send(ui.orderPanel(store.layout(), store.serviceStatus()));
    await interaction.reply(ui.successPanel("Order panel posted", `Posted in <#${interaction.channelId}>.`));
  },
};
