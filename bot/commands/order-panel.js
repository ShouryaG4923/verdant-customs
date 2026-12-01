"use strict";

const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require("discord.js");
const { orderPanel, respondError, respondSuccess } = require("../ui");
const { requireStaff } = require("../permissions");

const data = new SlashCommandBuilder()
  .setName("order-panel")
  .setDescription("Post the custom order panel in this channel.")
  .setContexts(InteractionContextType.Guild);

async function execute(interaction) {
  if (!(await requireStaff(interaction))) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (!interaction.channel || !interaction.channel.isTextBased()) {
    return respondError(interaction, "This command must be used in a text channel.");
  }

  try {
    await interaction.channel.send(orderPanel());
  } catch {
    return respondError(interaction, "The order panel could not be posted. Check my channel permissions.");
  }

  return respondSuccess(interaction, "Order panel posted.");
}

module.exports = { data, execute };
