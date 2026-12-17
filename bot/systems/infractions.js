"use strict";

const { ContainerBuilder, MessageFlags, PermissionFlagsBits } = require("discord.js");
const db = require("../db");
const { brandFooter } = require("../config");
const {
  COLORS,
  brandEmbed,
  divider,
  infractionLogEmbed,
  parseDuration,
  respondError,
  respondSuccess,
  text,
  truncate,
  v2Ephemeral,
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

async function showWarnings(interaction, user) {
  const guild = interaction.guild;
  if (!guild) return respondError(interaction, "Warnings can only be viewed inside a server.");
  if (!user) return respondError(interaction, "Choose a member to check.");

  const self = user.id === interaction.user.id;
  if (!self && !isStaff(interaction.member)) {
    return respondError(interaction, "You need the configured staff role to view another member's warnings.");
  }

  const warnings = db.infractions.warningsFor(guild.id, user.id, 10);
  const container = new ContainerBuilder().setAccentColor(
    warnings.length ? COLORS.deepGreen : COLORS.brightGreen
  );
  container.addTextDisplayComponents(text(`## Warnings for ${truncate(user.tag, 100)}`));
  container.addTextDisplayComponents(
    text(`**Member:** ${user} (${user.id})\n**Showing:** ${warnings.length} latest warning${warnings.length === 1 ? "" : "s"}`)
  );
  container.addSeparatorComponents(divider());

  if (!warnings.length) {
    container.addTextDisplayComponents(text("No warnings are recorded for this member."));
  } else {
    for (const warning of warnings) {
      const seconds = Math.floor(warning.created_at / 1000);
      container.addTextDisplayComponents(
        text(
          [
            `**Warning #${warning.id}** • <t:${seconds}:F> (<t:${seconds}:R>)`,
            `**Moderator:** <@${warning.moderator_id}>`,
            `**Reason:** ${truncate(warning.reason, 500)}`,
          ].join("\n")
        )
      );
    }
  }

  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
  return interaction.reply(v2Ephemeral(container));
}

async function showTimeouts(interaction) {
  const guild = interaction.guild;
  if (!guild) return respondError(interaction, "Timeouts can only be viewed inside a server.");
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "You need the configured staff role to view active timeouts.");
  }

  let members;
  try {
    members = await guild.members.fetch({ time: 15_000 });
  } catch (error) {
    logError("infractions/timeouts-fetch", error);
    members = guild.members.cache;
  }

  const now = Date.now();
  const timedOut = [...members.values()]
    .filter(member => {
      if (typeof member.isCommunicationDisabled === "function") {
        return member.isCommunicationDisabled();
      }
      const until = member.communicationDisabledUntilTimestamp;
      return Boolean(until && until > now);
    })
    .sort(
      (a, b) =>
        (a.communicationDisabledUntilTimestamp || 0) -
        (b.communicationDisabledUntilTimestamp || 0)
    );

  const shown = timedOut.slice(0, 25);
  const container = new ContainerBuilder().setAccentColor(
    timedOut.length ? COLORS.deepGreen : COLORS.brightGreen
  );
  container.addTextDisplayComponents(text("## Active Timeouts"));
  container.addTextDisplayComponents(
    text(
      timedOut.length
        ? `**Members timed out:** ${timedOut.length}${timedOut.length > shown.length ? ` (showing ${shown.length})` : ""}`
        : "No members are currently timed out."
    )
  );
  container.addSeparatorComponents(divider());

  for (const member of shown) {
    const until = member.communicationDisabledUntilTimestamp || null;
    const untilText = until
      ? `until <t:${Math.floor(until / 1000)}:F> (<t:${Math.floor(until / 1000)}:R>)`
      : "until an unknown time";
    container.addTextDisplayComponents(
      text(`**${member.user.tag}** (${member}) ${untilText}`)
    );
  }

  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
  return interaction.reply(v2Ephemeral(container));
}

module.exports = { runInfraction, showWarnings, showTimeouts };
