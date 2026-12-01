"use strict";

const { MessageFlags } = require("discord.js");
const { getSetting } = require("../config");
const { freeReleaseEmbed, isValidHttpUrl, respondError, respondSuccess } = require("../ui");
const { isStaff } = require("../permissions");
const { logError } = require("../logging");

async function addFromCommand(interaction, { title, link, description, imageUrl }) {
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "Only staff can publish free releases.");
  }

  const cleanTitle = String(title || "").trim();
  const cleanLink = String(link || "").trim();
  const cleanDescription = String(description || "").trim();
  const cleanImage = String(imageUrl || "").trim();

  if (!cleanTitle || cleanTitle.length > 100) {
    return respondError(interaction, "The title must be between 1 and 100 characters.");
  }
  if (!isValidHttpUrl(cleanLink)) {
    return respondError(interaction, "The download link must be a valid **http://** or **https://** URL.");
  }
  if (cleanImage && !isValidHttpUrl(cleanImage)) {
    return respondError(interaction, "The preview image must be a valid **http://** or **https://** URL.");
  }
  if (cleanDescription.length > 1000) {
    return respondError(interaction, "The description must be 1,000 characters or fewer.");
  }

  const channelId = getSetting("free_release_channel", "");
  if (!channelId) {
    return respondError(
      interaction,
      "The free release channel is not configured. Ask an administrator to run `/setup channel`."
    );
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    return respondError(interaction, "The configured free release channel could not be found.");
  }

  try {
    await channel.send(
      freeReleaseEmbed({
        title: cleanTitle,
        description: cleanDescription,
        imageUrl: cleanImage || undefined,
        link: cleanLink,
        userId: interaction.user.id,
      })
    );
  } catch (error) {
    logError("freerelease/post", error);
    return respondError(interaction, "The free release could not be posted. Check my channel permissions.");
  }

  await respondSuccess(interaction, `Free release **${cleanTitle}** posted in <#${channel.id}>.`);
}

module.exports = { addFromCommand };
