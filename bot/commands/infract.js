"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const infractions = require("../systems/infractions");

const data = new SlashCommandBuilder()
  .setName("infract")
  .setDescription("Issue an infraction and log it.")
  .setContexts(InteractionContextType.Guild)
  .addUserOption(option =>
    option.setName("user").setDescription("Member to infract").setRequired(true)
  )
  .addStringOption(option =>
    option
      .setName("type")
      .setDescription("Infraction type")
      .setRequired(true)
      .addChoices(
        { name: "Warning", value: "warn" },
        { name: "Timeout", value: "timeout" },
        { name: "Kick", value: "kick" },
        { name: "Ban", value: "ban" }
      )
  )
  .addStringOption(option =>
    option.setName("reason").setDescription("Reason").setRequired(true).setMaxLength(500)
  )
  .addStringOption(option =>
    option
      .setName("duration")
      .setDescription("Timeout duration, e.g. 10m (timeout only)")
      .setRequired(false)
      .setMaxLength(20)
  );

async function execute(interaction) {
  return infractions.runInfraction(interaction, {
    user: interaction.options.getUser("user", true),
    type: interaction.options.getString("type", true),
    reason: interaction.options.getString("reason", true),
    duration: interaction.options.getString("duration"),
  });
}

module.exports = { data, execute };
