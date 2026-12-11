"use strict";

const { InteractionContextType, SlashCommandBuilder, MessageFlags } = require("discord.js");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("packages")
    .setDescription("Bundles, prices and add-ons for clothing commissions.")
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const panel = ui.packagesPanel();
    return interaction.reply({
      components: panel.components,
      flags: panel.flags | MessageFlags.Ephemeral,
    });
  },
};
