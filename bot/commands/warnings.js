"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const infractions = require("../systems/infractions");

const data = new SlashCommandBuilder()
  .setName("warnings")
  .setDescription("View a member's recorded warnings.")
  .setContexts(InteractionContextType.Guild)
  .addUserOption(option =>
    option
      .setName("user")
      .setDescription("Member to check (defaults to you)")
      .setRequired(false)
  );

async function execute(interaction) {
  const user = interaction.options.getUser("user") || interaction.user;
  return infractions.showWarnings(interaction, user);
}

module.exports = { data, execute };
