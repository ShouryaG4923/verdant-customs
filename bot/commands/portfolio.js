"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const portfolio = require("../systems/portfolio");

const data = new SlashCommandBuilder()
  .setName("portfolio")
  .setDescription("Browse the portfolio or add a new piece.")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub
      .setName("add")
      .setDescription("Add a piece to the portfolio (staff only).")
      .addStringOption(option =>
        option.setName("title").setDescription("Piece title").setRequired(true).setMaxLength(100)
      )
      .addStringOption(option =>
        option.setName("category").setDescription("Category").setRequired(true).setMaxLength(50)
      )
      .addStringOption(option =>
        option
          .setName("image")
          .setDescription("Direct http(s) image URL")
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
  )
  .addSubcommand(sub =>
    sub
      .setName("view")
      .setDescription("Browse the portfolio gallery.")
      .addStringOption(option =>
        option
          .setName("category")
          .setDescription("Optional category filter")
          .setRequired(false)
          .setMaxLength(50)
      )
  );

async function execute(interaction) {
  const subcommand = interaction.options.getSubcommand(false);

  if (subcommand === "add") {
    return portfolio.addFromCommand(interaction, {
      title: interaction.options.getString("title", true),
      category: interaction.options.getString("category", true),
      imageUrl: interaction.options.getString("image", true),
      description: interaction.options.getString("description"),
    });
  }

  const category = subcommand === "view" ? interaction.options.getString("category") : null;
  return portfolio.showFromCommand(interaction, category);
}

module.exports = { data, execute };
