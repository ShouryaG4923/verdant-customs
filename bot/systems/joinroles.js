"use strict";

/*
 * Roles handed out the moment someone joins.
 *
 * New members land on **Unverified**, and everyone who is Unverified also
 * carries **Community Member** so they appear as part of the community while
 * they work through verification. Verification later swaps Unverified for
 * Verified and leaves Community Member in place.
 *
 * Both roles fall back to their names when the setup command has not stored
 * an id, so this works on a fresh database after a Render redeploy. The
 * server's community role is currently named **Member**, so the community
 * lookup accepts either **Community Member** or **Member**.
 */

const { getSetting } = require("../config");
const { botCanManageRole } = require("../permissions");
const { logError } = require("../logging");

const FALLBACK = {
  unverified: "Unverified",
  community: "Community Member",
};

const ROLE_NAME_ALIASES = Object.freeze({
  community_role: ["Community Member", "Member"],
});

function resolveRole(guild, settingKey, fallbackName) {
  if (!guild) return null;
  const id = getSetting(settingKey, "");
  if (id) {
    const byId = guild.roles.cache.get(id);
    if (byId) return byId;
  }
  const names = [...new Set([fallbackName, ...(ROLE_NAME_ALIASES[settingKey] || [])].filter(Boolean))];
  for (const name of names) {
    const exact = guild.roles.cache.find(role => role.name === name);
    if (exact) return exact;
  }
  for (const name of names) {
    const lower = name.toLowerCase();
    const found = guild.roles.cache.find(role => role.name.trim().toLowerCase() === lower);
    if (found) return found;
  }
  return null;
}

async function applyJoinRoles(member) {
  if (!member || member.user.bot) return [];

  const guild = member.guild;
  const unverified = resolveRole(guild, "unverified_role", FALLBACK.unverified);
  const community = resolveRole(guild, "community_role", FALLBACK.community);
  const added = [];

  let isUnverified = unverified ? member.roles.cache.has(unverified.id) : true;

  if (unverified && !isUnverified && botCanManageRole(guild, unverified)) {
    try {
      await member.roles.add(unverified, "Automatic join role");
      added.push(unverified);
      isUnverified = true;
    } catch (error) {
      logError("joinroles/unverified", error);
    }
  }

  if (community && isUnverified && !member.roles.cache.has(community.id) && botCanManageRole(guild, community)) {
    try {
      await member.roles.add(community, "Community Member for joining");
      added.push(community);
    } catch (error) {
      logError("joinroles/community", error);
    }
  }

  return added;
}

module.exports = { applyJoinRoles, resolveRole, FALLBACK };
