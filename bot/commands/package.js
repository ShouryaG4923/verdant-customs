"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const db = require("../db");
const { respondError, respondSuccess } = require("../ui");
const { requireAdmin } = require("../permissions");

const data = new SlashCommandBuilder()
  .setName("package")
  .setDescription("Manage the packages shown by /packages.")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub
      .setName("add")
      .setDescription("Add a package.")
      .addStringOption(option =>
        option.setName("name").setDescription("Package name").setRequired(true).setMaxLength(100)
      )
      .addStringOption(option =>
        option.setName("price").setDescription("Package price").setRequired(true).setMaxLength(50)
      )
      .addStringOption(option =>
        option
          .setName("contents")
          .setDescription("What is included")
          .setRequired(true)
          .setMaxLength(1000)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName("remove")
      .setDescription("Remove a package by name.")
      .addStringOption(option =>
        option.setName("name").setDescription("Package name").setRequired(true).setMaxLength(100)
      )
  );

async function execute(interaction) {
  if (!(await requireAdmin(interaction))) return;

  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "add") {
    const name = interaction.options.getString("name", true).trim();
    const price = interaction.options.getString("price", true).trim();
    const contents = interaction.options.getString("contents", true).trim();

    if (!name || !price || !contents) {
      return respondError(interaction, "Name, price and contents are required.");
    }
    if (db.packages.byName(interaction.guildId, name)) {
      return respondError(interaction, `A package named **${name}** already exists.`);
    }
    if (db.packages.list(interaction.guildId).length >= 25) {
      return respondError(
        interaction,
        "You can display at most 25 packages. Remove one before adding another."
      );
    }

    try {
      db.packages.add({
        guildId: interaction.guildId,
        name,
        price,
        contents,
        createdBy: interaction.user.id,
      });
    } catch {
      return respondError(interaction, "The package could not be saved. It may already exist.");
    }

    return respondSuccess(interaction, `Package **${name}** added.`);
  }

  const name = interaction.options.getString("name", true).trim();
  const removed = db.packages.remove(interaction.guildId, name);
  if (!removed) return respondError(interaction, `No package named **${name}** was found.`);
  return respondSuccess(interaction, `Package **${name}** removed.`);
}

module.exports = { data, execute };
