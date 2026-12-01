"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const promotions = require("../systems/promotions");

const data = new SlashCommandBuilder()
  .setName("promote")
  .setDescription("Give a member a role and log the promotion.")
  .setContexts(InteractionContextType.Guild)
  .addUserOption(option =>
    option.setName("user").setDescription("Member to promote").setRequired(true)
  )
  .addRoleOption(option =>
    option.setName("role").setDescription("Role to grant").setRequired(true)
  )
  .addStringOption(option =>
    option.setName("reason").setDescription("Reason for the promotion").setRequired(true).setMaxLength(500)
  );

async function execute(interaction) {
  return promotions.runPromotion(interaction, {
    user: interaction.options.getUser("user", true),
    role: interaction.options.getRole("role", true),
    reason: interaction.options.getString("reason", true),
  });
}

module.exports = { data, execute };
