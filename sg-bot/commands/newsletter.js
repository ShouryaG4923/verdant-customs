"use strict";

const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const store = require("../data");
const ui = require("../ui");
const { logError } = require("../logging");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("newsletter")
    .setDescription("Post a newsletter update in the newsletter channel")
    .addStringOption(option =>
      option
        .setName("title")
        .setDescription("Headline for the update")
        .setRequired(true)
        .setMaxLength(100)
    )
    .addStringOption(option =>
      option
        .setName("message")
        .setDescription("The update text")
        .setRequired(true)
        .setMaxLength(3000)
    ),

  async execute(interaction) {
    if (!(await requireStaff(interaction))) return;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
    try {
      const title = interaction.options.getString("title", true);
      const body = interaction.options.getString("message", true);
      const channelId = store.layout()?.channels?.newsletter;
      if (!channelId) throw new Error("Run `/setup` first so the newsletter channel exists.");

      const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
      if (!channel?.isTextBased()) throw new Error("The newsletter channel is not available.");

      await channel.send(ui.newsletterPost({ title, body, authorId: interaction.user.id }));
      await interaction.editReply(
        ui.successPanel("Newsletter posted", `Your update is live in <#${channelId}>.`)
      );
    } catch (error) {
      logError("newsletter", error);
      await interaction.editReply(ui.errorPanel(error.message));
    }
  },
};
