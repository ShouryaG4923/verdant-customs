"use strict";

const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { requireAdmin } = require("../permissions");
const { setupGuild } = require("../systems/setup");
const ui = require("../ui");
const { logError } = require("../logging");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("setup")
    .setDescription("Create the SG's Studios roles, channels and panels"),

  async execute(interaction) {
    if (!(await requireAdmin(interaction))) return;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
    try {
      const result = await setupGuild(interaction.guild);
      await interaction.editReply(ui.setupSummary(result));
    } catch (error) {
      logError("setup", error);
      await interaction.editReply(ui.errorPanel(error.message));
    }
  },
};
