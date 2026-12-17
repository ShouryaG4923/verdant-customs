"use strict";

const { Events } = require("discord.js");
const db = require("../db");
const { resolveGeneralChannel } = require("../systems/activity");
const ai = require("../systems/ai");

module.exports = {
  name: Events.MessageCreate,
  execute(message) {
    if (!message.inGuild() || !message.guild || message.author?.bot) return;

    // Talking AI: respond to @mentions (and replies to the bot) in every channel.
    if (message.client?.user && !message.webhookId) {
      Promise.resolve(ai.handleMention(message)).catch(() => null);
    }

    const channel = resolveGeneralChannel(message.guild);
    if (!channel || message.channelId !== channel.id) return;
    db.activity.add(message.guild.id, message.author.id, channel.id, 1);
  },
};
