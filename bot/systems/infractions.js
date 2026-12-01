"use strict";

const { MessageFlags, PermissionFlagsBits } = require("discord.js");
const db = require("../db");
const {
  COLORS,
  brandEmbed,
  infractionLogEmbed,
  parseDuration,
  respondError,
  respondSuccess,
} = require("../ui");
const { isAdmin, isStaff } = require("../permissions");
const { infractionLog, logError } = require("../logging");

const ACTION_PERMISSIONS = {
  timeout: PermissionFlagsBits.ModerateMembers,
  kick: PermissionFlagsBits.KickMembers,
  ban: PermissionFlagsBits.BanMembers,
};

const MAX_TIMEOUT = 28 * 86_400_000;

async function runInfraction(interaction, { user, type, reason, duration }) {
  const guild = interaction.guild;
  if (!guild) return respondError(interaction, "Infractions can only be issued inside a server.");

  if (!isStaff(interaction.member)) {
    return respondError(interaction, "You need the configured staff role to issue infractions.");
  }

  const required = ACTION_PERMISSIONS[type];
  if (required && !isAdmin(interaction.member) && !interaction.member.permissions.has(required)) {
    return respondError(interaction, `You need the **${type}** permission to issue a ${type}.`);
  }

  if (user.id === interaction.user.id) {
    return respondError(interaction, "You cannot infract yourself.");
  }
  if (user.bot) {
    return respondError(interaction, "Bots cannot be infracted.");
  }

  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member) {
    return respondError(interaction, "That user is not a member of this server.");
  }
  if (user.id === guild.ownerId) {
    return respondError(interaction, "The server owner cannot be infracted with this command.");
  }
  if (member.roles.highest.position >= guild.members.me.roles.highest.position) {
    return respondError(interaction, "I cannot action that member because their role is not below mine.");
  }
  if (
    !isAdmin(interaction.member) &&
    member.roles.highest.position >= interaction.member.roles.highest.position
  ) {
    return respondError(interaction, "You cannot infract a member with an equal or higher role.");
  }

  const cleanReason = String(reason || "").trim();
  if (cleanReason.length < 3 || cleanReason.length > 500) {
    return respondError(interaction, "The reason must be between 3 and 500 characters.");
  }

  let timeoutMs = null;
  if (type === "timeout") {
    timeoutMs = duration ? parseDuration(duration) : 600_000;
    if (!timeoutMs || timeoutMs < 10_000 || timeoutMs > MAX_TIMEOUT) {
      return respondError(interaction, "Timeout duration must be between 10 seconds and 28 days.");
    }
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const description = {
    warn: "You received a warning in",
    timeout: "You were timed out in",
    kick: "You were kicked from",
    ban: "You were banned from",
  }[type];

  await member
    .send({
      embeds: [
        brandEmbed({
          title: `Infraction · ${type}`,
          description: `${description} **${guild.name}**.\n\n**Reason:** ${cleanReason}`,
          fields:
            type === "timeout"
              ? [{ name: "Duration", value: `${Math.round(timeoutMs / 60000)} minute(s)`, inline: true }]
              : [],
          color: COLORS.deepGreen,
        }),
      ],
    })
    .catch(() => null);

  const reasonForDiscord = `${type}: ${cleanReason} (${interaction.user.tag})`;

  try {
    if (type === "timeout") {
      await member.timeout(timeoutMs, reasonForDiscord);
    } else if (type === "kick") {
      await member.kick(reasonForDiscord);
    } else if (type === "ban") {
      await guild.members.ban(member.id, { reason: reasonForDiscord });
    }
  } catch (error) {
    logError(`infractions/${type}`, error);
    return respondError(
      interaction,
      `I could not apply the ${type}. Check that my role is above the target and that I have the required permission.`
    );
  }

  const createdAt = Date.now();
  try {
    db.infractions.add({
      guildId: guild.id,
      userId: user.id,
      moderatorId: interaction.user.id,
      type,
      reason: cleanReason,
    });
  } catch (error) {
    logError("infractions/record", error);
  }

  await infractionLog(
    guild,
    infractionLogEmbed({
      type,
      user,
      moderator: interaction.user,
      reason: cleanReason,
      createdAt,
    })
  );

  await respondSuccess(
    interaction,
    `**${type}** applied to ${user}.${type === "timeout" ? ` Duration: ${Math.round(timeoutMs / 60000)} minute(s).` : ""}`
  );
}

module.exports = { runInfraction };
