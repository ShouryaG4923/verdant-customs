"use strict";

const { Events } = require("discord.js");
const db = require("../db");
const { resolveGeneralChannel } = require("../systems/activity");

module.exports = {
  name: Events.MessageCreate,
  execute(message) {
    if (!message.inGuild() || !message.guild || message.author?.bot) return;
    const channel = resolveGeneralChannel(message.guild);
    if (!channel || message.channelId !== channel.id) return;
    db.activity.add(message.guild.id, message.author.id, channel.id, 1);
  },
};
