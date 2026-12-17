"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const fun = require("../systems/fun");

const data = new SlashCommandBuilder()
  .setName("coinflip")
  .setDescription("Flip a coin.")
  .setContexts(InteractionContextType.Guild);

async function execute(interaction) {
  return fun.coinflip(interaction);
}

module.exports = { data, execute };
