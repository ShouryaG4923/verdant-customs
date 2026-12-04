"use strict";

/*
 * Roblox group checks.
 *
 * Dock links a Discord account to a Roblox account. Once linked we can ask
 * Roblox's public group endpoint whether that account is in the configured
 * group. When Dock is not configured the check is unavailable: the giveaway
 * builder refuses to create a group-locked giveaway rather than guessing.
 */

const DOCK_BASE = "https://api.docksys.xyz";
const DEFAULT_GROUP_ID = "44727467";

function dockConfigured() {
  return Boolean((process.env.DOCK_API_KEY || "").trim() && (process.env.DOCK_PID || "").trim());
}

function groupId() {
  return (process.env.ROBLOX_GROUP_ID || DEFAULT_GROUP_ID).trim();
}

function groupUrl() {
  return (
    (process.env.ROBLOX_GROUP_URL || "").trim() ||
    `https://www.roblox.com/communities/${groupId()}/`
  );
}

async function lookupRobloxId(discordId, guildId) {
  if (!dockConfigured()) return null;
  const url = new URL("/v2/discord", DOCK_BASE);
  url.searchParams.set("discordId", String(discordId));
  url.searchParams.set("guildId", String(guildId));

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${process.env.DOCK_API_KEY.trim()}` },
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!response) return null;
  if (response.status === 404) return null;
  if (!response.ok) return null;

  const body = await response.json().catch(() => null);
  const robloxId = body?.data?.robloxId;
  return robloxId ? String(robloxId) : null;
}

async function isInGroup(robloxId) {
  if (!robloxId) return false;
  const response = await fetch(`https://groups.roblox.com/v2/users/${robloxId}/groups/roles`, {
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!response || !response.ok) return false;

  const body = await response.json().catch(() => null);
  const groups = Array.isArray(body?.data) ? body.data : [];
  return groups.some(entry => String(entry?.group?.id) === groupId());
}

async function checkMembership(discordId, guildId) {
  if (!dockConfigured()) {
    return { ok: false, reason: "unconfigured" };
  }
  const robloxId = await lookupRobloxId(discordId, guildId);
  if (!robloxId) {
    return { ok: false, reason: "unlinked" };
  }
  const member = await isInGroup(robloxId);
  return { ok: member, reason: member ? "member" : "not-member" };
}

module.exports = {
  DEFAULT_GROUP_ID,
  dockConfigured,
  groupId,
  groupUrl,
  lookupRobloxId,
  isInGroup,
  checkMembership,
};
