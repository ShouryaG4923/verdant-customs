"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const infractions = require("../systems/infractions");

const data = new SlashCommandBuilder()
  .setName("timeouts")
  .setDescription("List members who are currently timed out.")
  .setContexts(InteractionContextType.Guild);

async function execute(interaction) {
  return infractions.showTimeouts(interaction);
}

module.exports = { data, execute };
