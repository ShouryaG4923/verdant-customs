"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const music = require("../systems/music");

const data = new SlashCommandBuilder()
  .setName("stop")
  .setDescription("Stop the Spotify preview playback and leave the voice channel.")
  .setContexts(InteractionContextType.Guild);

async function execute(interaction) {
  return music.stopInteraction(interaction);
}

module.exports = { data, execute };
