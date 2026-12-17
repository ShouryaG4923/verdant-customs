"use strict";

const { PermissionFlagsBits } = require("discord.js");
const { getSetting } = require("./config");
const { respondError } = require("./ui");

function hasRole(member, roleId) {
  return Boolean(roleId && member?.roles?.cache?.has(roleId));
}

function hasAnyRole(member, roleIds) {
  return roleIds.some(roleId => hasRole(member, roleId));
}

function isAdmin(member) {
  if (!member) return false;
  if (member.guild?.ownerId === member.id) return true;
  if (
    member.permissions?.has(PermissionFlagsBits.Administrator) ||
    member.permissions?.has(PermissionFlagsBits.ManageGuild)
  ) {
    return true;
  }
  return hasRole(member, getSetting("admin_role", ""));
}

function isStaff(member) {
  if (!member) return false;
  if (isAdmin(member)) return true;
  if (
    member.permissions?.has(PermissionFlagsBits.ManageMessages) ||
    member.permissions?.has(PermissionFlagsBits.ManageChannels)
  ) {
    return true;
  }
  return hasRole(member, getSetting("staff_role", ""));
}

/*
 * Executive+ is deliberately stricter than staff. The configured role wins;
 * otherwise we recognise the executive ranks by name so the panel works
 * without extra setup. Executive Board counts as executive, as do the
 * Co-/Assistant Executive ranks.
 */
const EXECUTIVE_ROLE_PATTERN = /^(co-|assistant )?executive( board)?$/i;

function isExecutive(member) {
  if (!member) return false;
  if (member.guild?.ownerId === member.id) return true;
  if (isAdmin(member)) return true;
  if (hasRole(member, getSetting("executive_role", ""))) return true;
  return Boolean(
    member.roles?.cache?.some(role => EXECUTIVE_ROLE_PATTERN.test(role.name.trim()))
  );
}

async function requireGuild(interaction) {
  if (interaction.inGuild() && interaction.guild) return true;
  await respondError(interaction, "This command can only be used inside a server.");
  return false;
}

async function requireAdmin(interaction) {
  if (!(await requireGuild(interaction))) return false;
  if (!isAdmin(interaction.member)) {
    await respondError(interaction, "You need **Administrator** or **Manage Server** to use this.");
    return false;
  }
  return true;
}

async function requireStaff(interaction) {
  if (!(await requireGuild(interaction))) return false;
  if (!isStaff(interaction.member)) {
    await respondError(interaction, "You need the configured staff role to use this.");
    return false;
  }
  return true;
}

async function requireExecutive(interaction) {
  if (!(await requireGuild(interaction))) return false;
  if (!isExecutive(interaction.member)) {
    await respondError(interaction, "Only **Executive+** can use the giveaway builder.");
    return false;
  }
  return true;
}

function botCanManageRole(guild, role) {
  const me = guild?.members?.me;
  if (!me || !role) return false;
  if (role.managed) return false;
  if (role.id === guild.roles.everyone.id) return false;
  return role.position < me.roles.highest.position;
}

function memberCanManageRole(guild, member, role) {
  if (!member || !role) return false;
  if (isAdmin(member)) return botCanManageRole(guild, role);
  return role.position < member.roles.highest.position && botCanManageRole(guild, role);
}

module.exports = {
  hasRole,
  hasAnyRole,
  isAdmin,
  isStaff,
  isExecutive,
  requireGuild,
  requireAdmin,
  requireStaff,
  requireExecutive,
  botCanManageRole,
  memberCanManageRole,
};
