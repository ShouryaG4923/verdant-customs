"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const orders = require("../systems/orders");

const data = new SlashCommandBuilder()
  .setName("order")
  .setDescription("Order tools.")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub
      .setName("status")
      .setDescription("Show the public status of an order.")
      .addStringOption(option =>
        option
          .setName("ref")
          .setDescription("Order reference, e.g. VC-1A2B3C")
          .setRequired(true)
          .setMaxLength(20)
      )
  );

async function execute(interaction) {
  if (interaction.options.getSubcommand() === "status") {
    return orders.handleStatusCommand(interaction, interaction.options.getString("ref", true));
  }
}

module.exports = { data, execute };
