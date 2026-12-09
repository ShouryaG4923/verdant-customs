"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const ledger = require("../systems/ledger");
const ui = require("../ui");

const PERIODS = {
  week: { label: "Last 7 days", ms: 7 * 24 * 60 * 60 * 1000 },
  month: { label: "Last 30 days", ms: 30 * 24 * 60 * 60 * 1000 },
  all: { label: "All time", ms: 0 },
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName("sales")
    .setDescription("Revenue, designer payouts and the studio cut.")
    .setContexts(InteractionContextType.Guild)
    .addStringOption(option =>
      option
        .setName("period")
        .setDescription("How far back to look")
        .setRequired(false)
        .addChoices(
          { name: "Last 7 days", value: "week" },
          { name: "Last 30 days", value: "month" },
          { name: "All time", value: "all" }
        )
    ),

  async execute(interaction) {
    if (!(await requireStaff(interaction))) return;
    const period = PERIODS[interaction.options.getString("period") || "all"] || PERIODS.all;
    const since = period.ms ? Date.now() - period.ms : 0;
    await interaction.reply(ui.salesPanel(ledger.stats({ since }), { label: period.label }));
  },
};
