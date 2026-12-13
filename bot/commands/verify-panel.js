"use strict";

const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require("discord.js");
const { getSetting } = require("../config");
const { verifyPanel, respondError, respondSuccess } = require("../ui");
const { requireStaff } = require("../permissions");

const data = new SlashCommandBuilder()
  .setName("verify-panel")
  .setDescription("Post the verification panel in this channel.")
  .setContexts(InteractionContextType.Guild);

async function execute(interaction) {
  if (!(await requireStaff(interaction))) return;

  const roleId = getSetting("verified_role", "");
  if (!roleId) {
    return respondError(
      interaction,
      "Set the verified role first with `/setup role type:verified role:@Role`."
    );
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (!interaction.channel || !interaction.channel.isTextBased()) {
    return respondError(interaction, "This command must be used in a text channel.");
  }

  try {
    await interaction.channel.send(verifyPanel());
  } catch (error) {
    require("../logging").logError("verify-panel", error);
    return respondError(interaction, "The verification panel could not be posted. Check my channel permissions.");
  }

  return respondSuccess(interaction, "Verification panel posted.");
}

module.exports = { data, execute };
