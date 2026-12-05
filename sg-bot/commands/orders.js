"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const store = require("../data");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("orders")
    .setDescription("List every open order"),

  async execute(interaction) {
    if (!(await requireStaff(interaction))) return;
    await interaction.reply(ui.orderListPanel(store.openOrders()));
  },
};
