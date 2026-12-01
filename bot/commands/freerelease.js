"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const freerelease = require("../systems/freerelease");

const data = new SlashCommandBuilder()
  .setName("freerelease")
  .setDescription("Publish a free asset to the community.")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub
      .setName("add")
      .setDescription("Post a free release.")
      .addStringOption(option =>
        option.setName("title").setDescription("Release title").setRequired(true).setMaxLength(100)
      )
      .addStringOption(option =>
        option
          .setName("link")
          .setDescription("Direct http(s) download link")
          .setRequired(true)
          .setMaxLength(500)
      )
      .addStringOption(option =>
        option
          .setName("description")
          .setDescription("Optional description")
          .setRequired(false)
          .setMaxLength(1000)
      )
      .addStringOption(option =>
        option
          .setName("image")
          .setDescription("Optional preview image URL")
          .setRequired(false)
          .setMaxLength(500)
      )
  );

async function execute(interaction) {
  return freerelease.addFromCommand(interaction, {
    title: interaction.options.getString("title", true),
    link: interaction.options.getString("link", true),
    description: interaction.options.getString("description"),
    imageUrl: interaction.options.getString("image"),
  });
}

module.exports = { data, execute };
