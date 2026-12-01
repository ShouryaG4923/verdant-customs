"use strict";

const { ChannelType, Events } = require("discord.js");
const { COLORS, brandEmbed } = require("../ui");
const { generalLog, logError } = require("../logging");

module.exports = {
  name: Events.ChannelCreate,
  async execute(channel) {
    if (!channel.guild) return;
    try {
      await generalLog(
        channel.guild,
        brandEmbed({
          title: "Channel Created",
          description: `A channel was created: **${channel.name}**`,
          fields: [
            { name: "Channel", value: `<#${channel.id}>`, inline: true },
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
          color: COLORS.brightGreen,
        })
      );
    } catch (error) {
      logError("events/channelCreate", error);
    }
  },
};
