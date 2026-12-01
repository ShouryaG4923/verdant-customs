"use strict";

const {
  ActionRowBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require("discord.js");
const { getSetting } = require("../config");
const db = require("../db");
const { feedbackEmbed, respondError, respondSuccess } = require("../ui");
const { logError } = require("../logging");

async function showModal(interaction) {
  if (!getSetting("feedback_channel", "")) {
    return respondError(
      interaction,
      "Feedback is not configured yet. Ask an administrator to run `/setup channel`."
    );
  }

  const modal = new ModalBuilder().setCustomId("feedback:submit").setTitle("Send Feedback");

  const rating = new TextInputBuilder()
    .setCustomId("rating")
    .setLabel("Rating (1-5)")
    .setPlaceholder("5")
    .setStyle(TextInputStyle.Short)
    .setMinLength(1)
    .setMaxLength(1)
    .setRequired(true);

  const text = new TextInputBuilder()
    .setCustomId("text")
    .setLabel("Your feedback")
    .setPlaceholder("What worked well? What could we do better?")
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(5)
    .setMaxLength(1000)
    .setRequired(true);

  modal.addComponents(
    new ActionRowBuilder().addComponents(rating),
    new ActionRowBuilder().addComponents(text)
  );

  await interaction.showModal(modal);
}

async function handleModal(interaction) {
  if (!interaction.inGuild() || !interaction.guild) {
    return respondError(interaction, "Feedback can only be sent inside the server.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const rating = Number.parseInt(interaction.fields.getTextInputValue("rating").trim(), 10);
  const content = interaction.fields.getTextInputValue("text").trim();

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return respondError(interaction, "The rating must be a whole number from 1 to 5.");
  }
  if (content.length < 5 || content.length > 1000) {
    return respondError(interaction, "Feedback must be between 5 and 1,000 characters.");
  }

  const channelId = getSetting("feedback_channel", "");
  if (!channelId) {
    return respondError(interaction, "The feedback channel is not configured.");
  }

  const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    return respondError(interaction, "The configured feedback channel could not be found.");
  }

  const entry = {
    user_id: interaction.user.id,
    rating,
    content,
    created_at: Date.now(),
  };

  try {
    await channel.send({ embeds: [feedbackEmbed(entry)] });
  } catch (error) {
    logError("feedback/post", error);
    return respondError(interaction, "Your feedback could not be delivered. Check my channel permissions.");
  }

  db.feedback.add({
    guildId: interaction.guildId,
    userId: interaction.user.id,
    rating,
    content,
  });

  await respondSuccess(interaction, "Thank you — your feedback has been sent privately to the team.");
}

module.exports = { showModal, handleModal };
