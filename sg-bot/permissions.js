"use strict";

const { PermissionFlagsBits } = require("discord.js");
const { OWNER_ID, ROLE_NAMES } = require("./config");
const store = require("./data");
const { respondError } = require("./ui");

function layoutRoles() {
  return store.layout()?.roles || {};
}

function hasRole(member, roleId) {
  return Boolean(roleId && member?.roles?.cache?.has(roleId));
}

function hasRoleNamed(member, names) {
  const wanted = names.map(name => name.toLowerCase());
  return Boolean(
    member?.roles?.cache?.some(role => wanted.includes(role.name.trim().toLowerCase()))
  );
}

function isOwner(member) {
  if (!member) return false;
  return member.id === OWNER_ID || member.id === member.guild?.ownerId;
}

function isAdmin(member) {
  if (!member) return false;
  if (isOwner(member)) return true;
  if (
    member.permissions?.has(PermissionFlagsBits.Administrator) ||
    member.permissions?.has(PermissionFlagsBits.ManageGuild)
  ) {
    return true;
  }
  const roles = layoutRoles();
  return hasRole(member, roles.founder) || hasRoleNamed(member, [ROLE_NAMES.founder]);
}

function isStaff(member) {
  if (!member) return false;
  if (isAdmin(member)) return true;
  if (
    member.permissions?.has(PermissionFlagsBits.ManageChannels) ||
    member.permissions?.has(PermissionFlagsBits.ManageMessages)
  ) {
    return true;
  }
  const roles = layoutRoles();
  return (
    hasRole(member, roles.management) ||
    hasRole(member, roles.designer) ||
    hasRoleNamed(member, [ROLE_NAMES.management, ROLE_NAMES.designer])
  );
}

function botCanManageRole(guild, role) {
  const me = guild?.members?.me;
  if (!me || !role) return false;
  if (role.managed) return false;
  if (role.id === guild.roles.everyone.id) return false;
  return role.position < me.roles.highest.position;
}

async function requireGuild(interaction) {
  if (interaction.inGuild() && interaction.guild) return true;
  await respondError(interaction, "This command can only be used inside the server.");
  return false;
}

async function requireAdmin(interaction) {
  if (!(await requireGuild(interaction))) return false;
  if (!isAdmin(interaction.member)) {
    await respondError(interaction, "You need **Administrator**, **Manage Server**, or the **Founder** role to use this.");
    return false;
  }
  return true;
}

async function requireStaff(interaction) {
  if (!(await requireGuild(interaction))) return false;
  if (!isStaff(interaction.member)) {
    await respondError(interaction, "You need the **Management** or **Designer** role to use this.");
    return false;
  }
  return true;
}

module.exports = {
  hasRole,
  hasRoleNamed,
  isOwner,
  isAdmin,
  isStaff,
  botCanManageRole,
  requireGuild,
  requireAdmin,
  requireStaff,
};
