"use strict";

const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const { logError } = require("../logging");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("say")
    .setDescription("Send a message as the bot.")
    .setContexts(InteractionContextType.Guild)
    .addStringOption(option =>
      option
        .setName("message")
        .setDescription("What to say")
        .setRequired(true)
        .setMaxLength(2000)
    )
    .addChannelOption(option =>
      option.setName("channel").setDescription("Where to post it (defaults to here)").setRequired(false)
    )
    .addBooleanOption(option =>
      option.setName("embed").setDescription("Post it as a styled panel").setRequired(false)
    ),

  async execute(interaction) {
    if (!(await requireStaff(interaction))) return;

    const message = interaction.options.getString("message", true).trim();
    const channel = interaction.options.getChannel("channel") || interaction.channel;
    const embed = interaction.options.getBoolean("embed") || false;

    if (!channel?.isTextBased?.()) {
      return interaction.reply({
        content: "Pick a text channel.",
        flags: MessageFlags.Ephemeral,
      });
    }

    const payload = embed
      ? {
          components: [
            {
              type: 17,
              accent_color: 0xe81d1e,
              components: [{ type: 10, content: message }],
            },
          ],
          flags: MessageFlags.IsComponentsV2,
          allowedMentions: { parse: [] },
        }
      : { content: message, allowedMentions: { parse: [] } };

    const sent = await channel.send(payload).catch(error => {
      logError("say/send", error);
      return null;
    });

    if (!sent) {
      return interaction.reply({
        content: "I could not post that message. Check my permissions in that channel.",
        flags: MessageFlags.Ephemeral,
      });
    }

    return interaction.reply({
      content: `Posted in ${channel}.`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
