"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const db = require("../db");
const { packagesEmbed } = require("../ui");

const data = new SlashCommandBuilder()
  .setName("packages")
  .setDescription("Show the available Verdant Customs packages.")
  .setContexts(InteractionContextType.Guild);

async function execute(interaction) {
  await interaction.reply({
    embeds: [packagesEmbed(db.packages.list(interaction.guildId))],
  });
}

module.exports = { data, execute };
