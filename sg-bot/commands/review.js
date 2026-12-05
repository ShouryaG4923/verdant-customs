"use strict";

const { SlashCommandBuilder } = require("discord.js");
const reviews = require("../systems/reviews");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("review")
    .setDescription("Submit a review for a designer"),

  async execute(interaction) {
    return reviews.startCommand(interaction);
  },
};
