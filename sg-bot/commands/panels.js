"use strict";

const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const { postPanels } = require("../systems/setup");
const ui = require("../ui");
const { logError } = require("../logging");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("panels")
    .setDescription("Re-post every SG's Studios panel in its configured channel"),

  async execute(interaction) {
    if (!(await requireStaff(interaction))) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
    try {
      const posted = await postPanels(interaction.guild);
      await interaction.editReply(
        ui.successPanel("Panels refreshed", posted.length ? `Updated: ${posted.join(", ")}` : "No panels were configured.")
      );
    } catch (error) {
      logError("panels", error);
      await interaction.editReply(ui.errorPanel(error.message));
    }
  },
};
