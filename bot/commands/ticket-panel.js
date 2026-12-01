"use strict";

const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require("discord.js");
const { ticketPanel, respondError, respondSuccess } = require("../ui");
const { requireStaff } = require("../permissions");

const data = new SlashCommandBuilder()
  .setName("ticket-panel")
  .setDescription("Post the support ticket panel in this channel.")
  .setContexts(InteractionContextType.Guild);

async function execute(interaction) {
  if (!(await requireStaff(interaction))) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (!interaction.channel || !interaction.channel.isTextBased()) {
    return respondError(interaction, "This command must be used in a text channel.");
  }

  try {
    await interaction.channel.send(ticketPanel());
  } catch {
    return respondError(interaction, "The ticket panel could not be posted. Check my channel permissions.");
  }

  return respondSuccess(interaction, "Ticket panel posted.");
}

module.exports = { data, execute };
