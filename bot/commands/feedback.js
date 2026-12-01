"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const feedback = require("../systems/feedback");

const data = new SlashCommandBuilder()
  .setName("feedback")
  .setDescription("Send private feedback to the team.")
  .setContexts(InteractionContextType.Guild);

async function execute(interaction) {
  return feedback.showModal(interaction);
}

module.exports = { data, execute };
