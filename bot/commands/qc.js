"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const qc = require("../systems/qc");

const data = new SlashCommandBuilder()
  .setName("qc")
  .setDescription("Quality check tools.")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub
      .setName("submit")
      .setDescription("Submit an item to the quality check queue.")
      .addStringOption(option =>
        option.setName("title").setDescription("Item title").setRequired(true).setMaxLength(100)
      )
      .addStringOption(option =>
        option
          .setName("image")
          .setDescription("Direct http(s) image URL")
          .setRequired(false)
          .setMaxLength(500)
      )
      .addAttachmentOption(option =>
        option
          .setName("attachment")
          .setDescription("Or attach an image instead")
          .setRequired(false)
      )
      .addStringOption(option =>
        option
          .setName("notes")
          .setDescription("Notes for the reviewer")
          .setRequired(false)
          .setMaxLength(500)
      )
  );

async function execute(interaction) {
  return qc.submitFromCommand(interaction, {
    title: interaction.options.getString("title", true),
    imageUrl: interaction.options.getString("image"),
    attachment: interaction.options.getAttachment("attachment"),
    notes: interaction.options.getString("notes"),
  });
}

module.exports = { data, execute };
