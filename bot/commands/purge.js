"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const purge = require("../systems/purge");

const data = new SlashCommandBuilder()
  .setName("purge")
  .setDescription("Bulk-delete recent messages in this channel.")
  .setContexts(InteractionContextType.Guild)
  .addIntegerOption(option =>
    option
      .setName("amount")
      .setDescription("Number of messages to delete (1-100)")
      .setRequired(true)
      .setMinValue(1)
      .setMaxValue(100)
  )
  .addUserOption(option =>
    option
      .setName("user")
      .setDescription("Only delete messages from this user")
      .setRequired(false)
  )
  .addStringOption(option =>
    option
      .setName("reason")
      .setDescription("Optional reason for the purge log")
      .setRequired(false)
      .setMaxLength(300)
  );

async function execute(interaction) {
  return purge.purgeMessages(interaction, {
    amount: interaction.options.getInteger("amount", true),
    user: interaction.options.getUser("user"),
    reason: interaction.options.getString("reason"),
  });
}

module.exports = { data, execute };
