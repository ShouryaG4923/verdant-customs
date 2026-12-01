"use strict";

const { MessageFlags } = require("discord.js");
const { getSetting } = require("../config");
const db = require("../db");
const {
  respondError,
  respondSuccess,
  suggestionControls,
  suggestionEmbed,
} = require("../ui");
const { logError } = require("../logging");

async function submitFromCommand(interaction, text) {
  if (!interaction.inGuild()) {
    return respondError(interaction, "Suggestions can only be submitted inside the server.");
  }

  const channelId = getSetting("suggestions_channel", "");
  if (!channelId) {
    return respondError(
      interaction,
      "The suggestions channel is not configured. Ask an administrator to run `/setup channel`."
    );
  }

  const content = String(text || "").trim();
  if (content.length < 3 || content.length > 1000) {
    return respondError(interaction, "Suggestions must be between 3 and 1,000 characters.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    return respondError(interaction, "The configured suggestions channel could not be found.");
  }

  let suggestion;
  try {
    suggestion = db.suggestions.create({
      guildId: interaction.guildId,
      channelId: channel.id,
      userId: interaction.user.id,
      content,
    });
  } catch (error) {
    logError("suggestions/create-record", error);
    return respondError(interaction, "Your suggestion could not be recorded. Please try again.");
  }

  try {
    const message = await channel.send({
      embeds: [suggestionEmbed(suggestion, { up: 0, down: 0 })],
      components: [suggestionControls(suggestion.id, { up: 0, down: 0 })],
    });
    db.suggestions.setMessage(suggestion.id, message.id);
  } catch (error) {
    logError("suggestions/post", error);
    db.suggestions.remove(suggestion.id);
    return respondError(interaction, "Your suggestion could not be posted. Check my channel permissions.");
  }

  await respondSuccess(interaction, "Your suggestion has been posted.");
}

async function handleButton(interaction) {
  const [, action, rawId] = interaction.customId.split(":");
  const id = Number.parseInt(rawId, 10);
  if (!Number.isFinite(id) || (action !== "up" && action !== "down")) return null;

  const suggestion = db.suggestions.byId(id);
  if (!suggestion || suggestion.guild_id !== interaction.guildId) {
    return respondError(interaction, "That suggestion no longer exists.");
  }

  db.suggestions.vote(suggestion.id, interaction.user.id, action);
  const counts = db.suggestions.voteCounts(suggestion.id);

  await interaction.update({
    embeds: [suggestionEmbed(suggestion, counts)],
    components: [suggestionControls(suggestion.id, counts)],
  });
}

module.exports = { submitFromCommand, handleButton };
