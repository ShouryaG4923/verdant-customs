"use strict";

const { Events } = require("discord.js");
const { COLORS, brandEmbed, truncate } = require("../ui");
const { generalLog, logError } = require("../logging");

module.exports = {
  name: Events.MessageDelete,
  async execute(message) {
    if (!message.guild) return;
    let target = message;

    if (target.partial) {
      target = (await target.fetch().catch(() => null)) || message;
    }
    if (target.author?.bot) return;

    const author = target.author
      ? `${target.author.tag} (${target.author.id})`
      : "Unknown author";
    const content = target.content
      ? truncate(target.content, 1000)
      : target.attachments?.size
        ? `[${target.attachments.size} attachment(s)]`
        : "[content unavailable]";

    try {
      await generalLog(
        target.guild,
        brandEmbed({
          title: "Message Deleted",
          description: `A message was deleted in <#${target.channelId}>.`,
          fields: [
            { name: "Author", value: author, inline: true },
            { name: "Channel", value: `<#${target.channelId}>`, inline: true },
            { name: "Message ID", value: target.id, inline: true },
            { name: "Content", value: `\`\`\`\n${content}\n\`\`\``, inline: false },
          ],
          color: COLORS.deepGreen,
        })
      );
    } catch (error) {
      logError("events/messageDelete", error);
    }
  },
};
