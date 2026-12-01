"use strict";

const { MessageFlags, PermissionFlagsBits } = require("discord.js");
const { COLORS, brandEmbed, promotionLogEmbed, respondError, respondSuccess } = require("../ui");
const { isAdmin, isStaff, memberCanManageRole, botCanManageRole } = require("../permissions");
const { promotionLog, logError } = require("../logging");

async function runPromotion(interaction, { user, role, reason }) {
  const guild = interaction.guild;
  if (!guild) return respondError(interaction, "Promotions can only be issued inside a server.");

  const member = interaction.member;
  if (!isAdmin(member) && !(isStaff(member) && member.permissions.has(PermissionFlagsBits.ManageRoles))) {
    return respondError(
      interaction,
      "You need **Manage Roles** and the configured staff role to promote members."
    );
  }

  if (user.id === interaction.user.id) {
    return respondError(interaction, "You cannot promote yourself.");
  }
  if (user.bot) {
    return respondError(interaction, "Bots cannot be promoted.");
  }
  if (role.id === guild.roles.everyone.id) {
    return respondError(interaction, "The @everyone role cannot be assigned.");
  }
  if (role.managed) {
    return respondError(interaction, "That role is managed by an integration and cannot be assigned manually.");
  }
  if (!botCanManageRole(guild, role)) {
    return respondError(interaction, "I cannot assign that role. It must be below my highest role.");
  }
  if (!memberCanManageRole(guild, member, role)) {
    return respondError(interaction, "You cannot assign a role equal to or above your highest role.");
  }
  if (user.id === guild.ownerId) {
    return respondError(interaction, "Use the server settings to manage the owner's roles.");
  }

  const target = await guild.members.fetch(user.id).catch(() => null);
  if (!target) return respondError(interaction, "That user is not a member of this server.");
  if (target.roles.cache.has(role.id)) {
    return respondError(interaction, `${user} already has the ${role} role.`);
  }

  const cleanReason = String(reason || "").trim();
  if (cleanReason.length < 3 || cleanReason.length > 500) {
    return respondError(interaction, "The reason must be between 3 and 500 characters.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    await target.roles.add(role, `Promotion: ${cleanReason} (${interaction.user.tag})`);
  } catch (error) {
    logError("promotions/add-role", error);
    return respondError(
      interaction,
      "I could not add the role. Check my permissions and role hierarchy."
    );
  }

  await target
    .send({
      embeds: [
        brandEmbed({
          title: "Promotion",
          description: `You have been given the ${role} role in **${guild.name}**.`,
          fields: [{ name: "Reason", value: cleanReason, inline: false }],
          color: COLORS.brightGreen,
        }),
      ],
    })
    .catch(() => null);

  await promotionLog(
    guild,
    promotionLogEmbed({ member: target, role, moderator: interaction.user, reason: cleanReason })
  );

  await respondSuccess(interaction, `${user} has been promoted to ${role}.`);
}

module.exports = { runPromotion };
