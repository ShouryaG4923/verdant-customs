"use strict";

const { Events } = require("discord.js");
const db = require("../db");
const { resolveGeneralChannel } = require("../systems/activity");
const ai = require("../systems/ai");
const spotify = require("../systems/spotify");

module.exports = {
  name: Events.MessageCreate,
  execute(message) {
    if (!message.inGuild() || !message.guild || message.author?.bot) return;

    // Pasted Spotify links get a playable track card instead of an AI reply.
    if (!message.webhookId && spotify.findSpotifyLink(message.content || "")) {
      Promise.resolve(spotify.handleLinkMessage(message)).catch(() => null);
    } else if (message.client?.user && !message.webhookId) {
      // Talking AI: respond to @mentions (and replies to the bot) in every channel.
      Promise.resolve(ai.handleMention(message)).catch(() => null);
    }

    const channel = resolveGeneralChannel(message.guild);
    if (!channel || message.channelId !== channel.id) return;
    db.activity.add(message.guild.id, message.author.id, channel.id, 1);
  },
};
