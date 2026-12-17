"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const reminders = require("../systems/reminders");

const data = new SlashCommandBuilder()
  .setName("remind")
  .setDescription("Set a reminder and receive it by DM.")
  .setContexts(InteractionContextType.Guild)
  .addStringOption(option =>
    option
      .setName("duration")
      .setDescription("When to remind you, e.g. 10m, 2h, 1d or 1h30m")
      .setRequired(true)
      .setMaxLength(40)
  )
  .addStringOption(option =>
    option
      .setName("message")
      .setDescription("What to remind you about")
      .setRequired(true)
      .setMaxLength(1500)
  );

async function execute(interaction) {
  return reminders.createReminder(interaction, {
    duration: interaction.options.getString("duration", true),
    message: interaction.options.getString("message", true),
  });
}

module.exports = { data, execute };
