"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const ai = require("../systems/ai");

const data = new SlashCommandBuilder()
  .setName("ai")
  .setDescription("Ask the Verdant AI assistant a question.")
  .setContexts(InteractionContextType.Guild)
  .addStringOption(option =>
    option
      .setName("prompt")
      .setDescription("What do you want to ask or talk about?")
      .setRequired(true)
      .setMaxLength(1500)
  )
  .addBooleanOption(option =>
    option
      .setName("reset")
      .setDescription("Clear this channel's @mention chat memory before answering")
      .setRequired(false)
  );

async function execute(interaction) {
  return ai.runAICommand(
    interaction,
    interaction.options.getString("prompt", true),
    { reset: Boolean(interaction.options.getBoolean("reset")) }
  );
}

module.exports = { data, execute };
