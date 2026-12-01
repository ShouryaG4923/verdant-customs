"use strict";

const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require("discord.js");
const { getPaymentMethods } = require("../config");
const { paymentPanel, respondError, respondSuccess } = require("../ui");
const { requireStaff } = require("../permissions");

const data = new SlashCommandBuilder()
  .setName("payment-panel")
  .setDescription("Post the configured payment methods in this channel.")
  .setContexts(InteractionContextType.Guild);

async function execute(interaction) {
  if (!(await requireStaff(interaction))) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (!interaction.channel || !interaction.channel.isTextBased()) {
    return respondError(interaction, "This command must be used in a text channel.");
  }

  try {
    await interaction.channel.send(paymentPanel());
  } catch {
    return respondError(interaction, "The payment panel could not be posted. Check my channel permissions.");
  }

  const count = getPaymentMethods().length;
  return respondSuccess(
    interaction,
    count
      ? `Payment panel posted with **${count}** method(s).`
      : "Payment panel posted, but no payment methods are configured yet."
  );
}

module.exports = { data, execute };
