"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const fun = require("../systems/fun");

const data = new SlashCommandBuilder()
  .setName("8ball")
  .setDescription("Ask the Magic 8 Ball a question.")
  .setContexts(InteractionContextType.Guild)
  .addStringOption(option =>
    option
      .setName("question")
      .setDescription("Your question")
      .setRequired(true)
      .setMaxLength(500)
  );

async function execute(interaction) {
  return fun.eightBall(interaction, interaction.options.getString("question", true));
}

module.exports = { data, execute };
