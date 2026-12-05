"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { DEFAULT_TAX } = require("../config");
const { calculateTax } = require("../roblox");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("tax")
    .setDescription("Roblox tax calculator")
    .addNumberOption(option =>
      option
        .setName("amount")
        .setDescription("The amount in Robux (R$)")
        .setRequired(true)
        .setMinValue(1)
    )
    .addNumberOption(option =>
      option
        .setName("tax")
        .setDescription(`Tax percentage (default ${DEFAULT_TAX}%)`)
        .setRequired(false)
        .setMinValue(0)
        .setMaxValue(99)
    ),

  async execute(interaction) {
    const amount = interaction.options.getNumber("amount", true);
    const pct = interaction.options.getNumber("tax") ?? DEFAULT_TAX;
    await interaction.reply(ui.taxPanel(calculateTax(amount, pct)));
  },
};
