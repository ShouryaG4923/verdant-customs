"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const store = require("../data");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("payments")
    .setDescription("List recent payment requests (staff)"),

  async execute(interaction) {
    if (!(await requireStaff(interaction))) return;
    const list = [...store.data.payments].sort((a, b) => {
      if (a.status === "pending" && b.status !== "pending") return -1;
      if (b.status === "pending" && a.status !== "pending") return 1;
      return b.createdAt - a.createdAt;
    });
    await interaction.reply(ui.paymentListPanel(list));
  },
};
