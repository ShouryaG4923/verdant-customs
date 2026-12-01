"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const suggestions = require("../systems/suggestions");

const data = new SlashCommandBuilder()
  .setName("suggest")
  .setDescription("Post a suggestion in the suggestions channel.")
  .setContexts(InteractionContextType.Guild)
  .addStringOption(option =>
    option
      .setName("text")
      .setDescription("Your suggestion")
      .setRequired(true)
      .setMinLength(3)
      .setMaxLength(1000)
  );

async function execute(interaction) {
  return suggestions.submitFromCommand(interaction, interaction.options.getString("text", true));
}

module.exports = { data, execute };
