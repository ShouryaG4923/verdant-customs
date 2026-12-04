"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const discountSpin = require("../systems/discountSpin");

const data = new SlashCommandBuilder()
  .setName("spin")
  .setDescription("Community discount spin (staff only).")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub
      .setName("panel")
      .setDescription("Post the community discount spin panel in this channel.")
  )
  .addSubcommand(sub =>
    sub
      .setName("status")
      .setDescription("View community spin usage for this server.")
  );

async function execute(interaction) {
  const subcommand = interaction.options.getSubcommand(true);
  if (subcommand === "panel") return discountSpin.postPanel(interaction);
  return discountSpin.handleStatus(interaction);
}

module.exports = { data, execute };
