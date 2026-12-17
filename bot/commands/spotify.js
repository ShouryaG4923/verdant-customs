"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const spotify = require("../systems/spotify");

const data = new SlashCommandBuilder()
  .setName("spotify")
  .setDescription("Search Spotify or show a member's current Spotify activity.")
  .setContexts(InteractionContextType.Guild)
  .addStringOption(option =>
    option
      .setName("query")
      .setDescription("Song, artist or album to search for")
      .setRequired(false)
      .setMaxLength(200)
  )
  .addUserOption(option =>
    option
      .setName("user")
      .setDescription("Member whose Spotify activity to show (defaults to you)")
      .setRequired(false)
  );

async function execute(interaction) {
  const user = interaction.options.getUser("user") || interaction.user;
  const query = interaction.options.getString("query") || "";
  return spotify.runSpotify(interaction, { query, user });
}

module.exports = { data, execute };
