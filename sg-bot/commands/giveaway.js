"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const { embedWithGiveaway } = require("../ui");
const giveawayManager = require("../systems/giveaways");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("giveaway")
    .setDescription("Create a new giveaway")
    .addIntegerOption(option =>
      option.setName("prize")
        .setDescription("Prize amount")
        .setRequired(true))
    .addIntegerOption(option =>
      option.setName("duration")
        .setDescription("Duration in days")
        .setRequired(true))
    .addChannelOption(option =>
      option.setName("channel")
        .setDescription("Channel to announce giveaway")
        .setRequired(true)),
  async execute(interaction) {
    if (!(await requireStaff(interaction))) return;

    const prize = interaction.options.getInteger("prize");
    const duration = interaction.options.getInteger("duration");
    const channel = interaction.options.getChannel("channel");

    // Create giveaway
    const giveaway = giveawayManager.createGiveaway({
      prize,
      duration,
      channel,
      interaction
    });

    await interaction.reply({
      content: "Giveaway created!",
      embeds: [embedWithGiveaway(giveaway)],
      ephemeral: false
    });
  }
};