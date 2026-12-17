"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const polls = require("../systems/polls");

const data = new SlashCommandBuilder()
  .setName("poll")
  .setDescription("Create a poll with up to five choices.")
  .setContexts(InteractionContextType.Guild)
  .addStringOption(option =>
    option
      .setName("question")
      .setDescription("The poll question")
      .setRequired(true)
      .setMaxLength(250)
  )
  .addStringOption(option =>
    option
      .setName("options")
      .setDescription("Choices separated by commas or new lines (alternative to option1–5)")
      .setRequired(false)
      .setMaxLength(500)
  )
  .addStringOption(option =>
    option.setName("option1").setDescription("Choice 1").setRequired(false).setMaxLength(80)
  )
  .addStringOption(option =>
    option.setName("option2").setDescription("Choice 2").setRequired(false).setMaxLength(80)
  )
  .addStringOption(option =>
    option.setName("option3").setDescription("Choice 3").setRequired(false).setMaxLength(80)
  )
  .addStringOption(option =>
    option.setName("option4").setDescription("Choice 4").setRequired(false).setMaxLength(80)
  )
  .addStringOption(option =>
    option.setName("option5").setDescription("Choice 5").setRequired(false).setMaxLength(80)
  );

async function execute(interaction) {
  const direct = ["option1", "option2", "option3", "option4", "option5"]
    .map(name => interaction.options.getString(name))
    .filter(value => value !== null)
    .map(value => value.trim())
    .filter(Boolean);

  let options = direct;
  if (!options.length) {
    const raw = interaction.options.getString("options") || "";
    options = raw
      .split(/[\n,|]+/)
      .map(value => value.trim())
      .filter(Boolean);
  }

  return polls.createPoll(interaction, {
    question: interaction.options.getString("question", true),
    options,
  });
}

module.exports = { data, execute };
