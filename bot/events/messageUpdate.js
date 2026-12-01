"use strict";

const { Events } = require("discord.js");
const { COLORS, brandEmbed, truncate } = require("../ui");
const { generalLog, logError } = require("../logging");

module.exports = {
  name: Events.MessageUpdate,
  async execute(oldMessage, newMessage) {
    if (!newMessage.guild) return;
    if (newMessage.author?.bot) return;

    let before = oldMessage;
    let after = newMessage;
    if (before.partial) before = (await before.fetch().catch(() => null)) || before;
    if (after.partial) after = (await after.fetch().catch(() => null)) || after;

    if (before.content === after.content) return;

    try {
      await generalLog(
        after.guild,
        brandEmbed({
          title: "Message Edited",
          description: `A message was edited in <#${after.channelId}>.`,
          fields: [
            {
              name: "Author",
              value: after.author ? `${after.author.tag} (${after.author.id})` : "Unknown",
              inline: true,
            },
            { name: "Message ID", value: after.id, inline: true },
            {
              name: "Before",
              value: `\`\`\`\n${truncate(before.content || "[unavailable]", 1000)}\n\`\`\``,
              inline: false,
            },
            {
              name: "After",
              value: `\`\`\`\n${truncate(after.content || "[empty]", 1000)}\n\`\`\``,
              inline: false,
            },
          ],
          color: COLORS.deepGreen,
        })
      );
    } catch (error) {
      logError("events/messageUpdate", error);
    }
  },
};
