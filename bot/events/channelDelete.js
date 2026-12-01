"use strict";

const { ChannelType, Events } = require("discord.js");
const { COLORS, brandEmbed } = require("../ui");
const { generalLog, logError } = require("../logging");

module.exports = {
  name: Events.ChannelDelete,
  async execute(channel) {
    if (!channel.guild) return;
    try {
      await generalLog(
        channel.guild,
        brandEmbed({
          title: "Channel Deleted",
          description: `A channel was deleted: **${channel.name}**`,
          fields: [
            { name: "Channel", value: `${channel.name} (${channel.id})`, inline: true },
            {
              name: "Type",
              value: ChannelType[channel.type] || String(channel.type),
              inline: true,
            },
            {
              name: "Category",
              value: channel.parentId ? `<#${channel.parentId}>` : "None",
              inline: true,
            },
          ],
          color: COLORS.deepGreen,
        })
      );
    } catch (error) {
      logError("events/channelDelete", error);
    }
  },
};
