"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const showcase = require("../systems/showcase");

const data = new SlashCommandBuilder()
  .setName("showcase")
  .setDescription("Submit work to the community showcase.")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub.setName("submit").setDescription("Open the showcase submission form.")
  );

async function execute(interaction) {
  return showcase.showModal(interaction);
}

module.exports = { data, execute };
