"use strict";

const { MessageFlags } = require("discord.js");
const db = require("../db");
const {
  COLORS,
  blacklistLogEmbed,
  brandEmbed,
  respondError,
  respondSuccess,
} = require("../ui");
const { isAdmin } = require("../permissions");
const { blacklistLog } = require("../logging");

async function add(interaction, user, reason) {
  const guild = interaction.guild;
  if (!guild) return respondError(interaction, "Blacklists can only be managed inside a server.");
  if (!isAdmin(interaction.member)) {
    return respondError(interaction, "You need **Administrator** or **Manage Server** to blacklist members.");
  }
  if (user.id === interaction.user.id) {
    return respondError(interaction, "You cannot blacklist yourself.");
  }
  if (user.id === interaction.client.user.id) {
    return respondError(interaction, "I cannot be blacklisted.");
  }
  if (user.bot) {
    return respondError(interaction, "Bots cannot be blacklisted.");
  }
  if (user.id === guild.ownerId) {
    return respondError(interaction, "The server owner cannot be blacklisted.");
  }

  const targetMember = await guild.members.fetch(user.id).catch(() => null);
  if (targetMember && isAdmin(targetMember)) {
    return respondError(interaction, "Administrators cannot be blacklisted. Remove their roles first.");
  }

  const cleanReason = String(reason || "").trim();
  if (cleanReason.length < 3 || cleanReason.length > 500) {
    return respondError(interaction, "The reason must be between 3 and 500 characters.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const existing = db.blacklist.get(guild.id, user.id);
  db.blacklist.add({
    guildId: guild.id,
    userId: user.id,
    reason: cleanReason,
    moderatorId: interaction.user.id,
  });

  await blacklistLog(
    guild,
    blacklistLogEmbed({
      action: "add",
      user,
      moderator: interaction.user,
      reason: cleanReason,
    })
  );

  await user
    .send({
      embeds: [
        brandEmbed({
          title: "Blacklisted",
          description: `You have been blacklisted from opening tickets and placing orders in **${guild.name}**.`,
          fields: [{ name: "Reason", value: cleanReason, inline: false }],
          color: COLORS.deepGreen,
        }),
      ],
    })
    .catch(() => null);

  await respondSuccess(
    interaction,
    existing
      ? `${user} was already blacklisted; the reason has been updated.`
      : `${user} has been blacklisted.`
  );
}

async function remove(interaction, user, reason) {
  const guild = interaction.guild;
  if (!guild) return respondError(interaction, "Blacklists can only be managed inside a server.");
  if (!isAdmin(interaction.member)) {
    return respondError(interaction, "You need **Administrator** or **Manage Server** to manage the blacklist.");
  }

  const existing = db.blacklist.get(guild.id, user.id);
  if (!existing) return respondError(interaction, `${user} is not on the blacklist.`);

  const cleanReason = String(reason || "Blacklist removed by staff.").trim().slice(0, 500);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  db.blacklist.remove(guild.id, user.id);
  await blacklistLog(
    guild,
    blacklistLogEmbed({
      action: "remove",
      user,
      moderator: interaction.user,
      reason: cleanReason,
    })
  );

  await user
    .send({
      embeds: [
        brandEmbed({
          title: "Blacklist Removed",
          description: `Your blacklist in **${guild.name}** has been removed. You can open tickets and place orders again.`,
          color: COLORS.brightGreen,
        }),
      ],
    })
    .catch(() => null);

  await respondSuccess(interaction, `${user} has been removed from the blacklist.`);
}

module.exports = { add, remove };
