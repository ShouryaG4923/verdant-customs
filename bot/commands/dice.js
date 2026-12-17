"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const fun = require("../systems/fun");

const data = new SlashCommandBuilder()
  .setName("dice")
  .setDescription("Roll one or more dice.")
  .setContexts(InteractionContextType.Guild)
  .addIntegerOption(option =>
    option
      .setName("sides")
      .setDescription("Number of sides per die (default 6)")
      .setRequired(false)
      .setMinValue(2)
      .setMaxValue(1000)
  )
  .addIntegerOption(option =>
    option
      .setName("count")
      .setDescription("Number of dice to roll (1-10, default 1)")
      .setRequired(false)
      .setMinValue(1)
      .setMaxValue(10)
  );

async function execute(interaction) {
  return fun.dice(interaction, {
    sides: interaction.options.getInteger("sides") ?? 6,
    count: interaction.options.getInteger("count") ?? 1,
  });
}

module.exports = { data, execute };
