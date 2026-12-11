"use strict";

const USERNAME_URL = "https://users.roblox.com/v1/usernames/users";
const USER_URL = "https://users.roblox.com/v1/users";
const THUMBNAIL_URL = "https://thumbnails.roblox.com/v1/users/avatar-headshot";

async function lookupUsername(username) {
  const name = String(username || "").trim();
  if (!name) return null;

  const response = await fetch(USERNAME_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ usernames: [name], excludeBannedUsers: true }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!response || !response.ok) return null;

  const body = await response.json().catch(() => null);
  const user = Array.isArray(body?.data) ? body.data[0] : null;
  if (!user) return null;

  return {
    id: String(user.id),
    username: user.name,
    displayName: user.displayName || user.name,
  };
}

async function lookupDockStatus(discordId, guildId) {
  const key = (process.env.DOCK_API_KEY || process.env.DOCKSYS_API_KEY || "").trim();
  if (!key) return { error: "Dock API key is not configured." };

  const headers = { Authorization: `Bearer ${key}`, Accept: "application/json" };

  // v2: current contract. Returns the Roblox ID linked to this Discord user.
  try {
    const url = new URL("https://api.docksys.xyz/v2/verifications/discord");
    url.searchParams.set("discordId", String(discordId));
    if (guildId) url.searchParams.set("guildId", String(guildId));
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(8000) }).catch(() => null);

    if (response?.ok) {
      const body = await response.json().catch(() => null);
      const link = body?.data;
      if (link?.robloxId) {
        const user = await getUser(link.robloxId);
        if (user) {
          return {
            user: {
              id: String(link.robloxId),
              username: user.name,
              displayName: user.displayName || user.name,
            },
          };
        }
      }
      if (link && link.linked === false) {
        return { error: "No Roblox account is linked to this Discord yet." };
      }
      return { error: "Dock did not return a linked account." };
    }

    if (response) {
      const body = await response.json().catch(() => null);
      const message = body?.error?.message;
      if (message) return { error: message };
      return { error: `Dock returned ${response.status}.` };
    }
  } catch {
    /* fall through to v1 */
  }

  // v1: legacy endpoint kept for keys that only work there.
  try {
    const v1Res = await fetch(`https://api.docksys.xyz/v1/user?id=${discordId}`, {
      headers,
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);

    if (v1Res && v1Res.ok) {
      const v1Data = await v1Res.json().catch(() => null);
      if (v1Data?.robloxId) {
        const user = await getUser(v1Data.robloxId);
        if (user) {
          return {
            user: {
              id: String(v1Data.robloxId),
              username: v1Data.username || user.name,
              displayName: user.displayName || v1Data.username || user.name,
            },
          };
        }
      }
    }
  } catch {
    /* report the generic error below */
  }

  return { error: "Dock could not be reached. Try again in a moment." };
}

async function lookupDock(discordId, guildId) {
  const status = await lookupDockStatus(discordId, guildId);
  return status.user || null;
}

/** The studio's Dock integration. Sessions created with it expire, so each click makes a new one. */
const DOCK_PID = (process.env.SG_DOCK_PID || "").trim() || "PID-UG7tvn5l";

function dockVerifyUrl(sessionId, pid = DOCK_PID) {
  const url = new URL("https://docksys.xyz/verify");
  url.searchParams.set("pid", pid);
  if (sessionId) url.searchParams.set("sid", sessionId);
  return url.toString();
}

/**
 * Create a fresh hosted verification session for one member.
 * Returns { url, id } or { error }.
 */
async function createDockSession(discordId, guildId) {
  const key = (process.env.DOCK_API_KEY || process.env.DOCKSYS_API_KEY || "").trim();
  if (!key) return { error: "Dock API key is not configured." };

  const response = await fetch("https://api.docksys.xyz/v2/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      pid: DOCK_PID,
      clientId: String(discordId),
      guildId: guildId ? String(guildId) : undefined,
    }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);

  if (!response) return { error: "Dock could not be reached. Try again in a moment." };

  const body = await response.json().catch(() => null);
  const data = body?.data;
  if (response.ok && data?.id) {
    return { id: data.id, url: dockVerifyUrl(data.id, data.pid || DOCK_PID) };
  }
  return { error: body?.error?.message || `Dock returned ${response.status}.` };
}

async function getUser(userId) {
  const response = await fetch(`${USER_URL}/${encodeURIComponent(userId)}`, {
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!response || !response.ok) return null;
  return response.json().catch(() => null);
}

async function avatarUrl(userId) {
  const url = new URL(THUMBNAIL_URL);
  url.searchParams.set("userIds", String(userId));
  url.searchParams.set("size", "420x420");
  url.searchParams.set("format", "Png");
  url.searchParams.set("isCircular", "false");

  const response = await fetch(url, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!response || !response.ok) return null;
  const body = await response.json().catch(() => null);
  return body?.data?.[0]?.imageUrl || null;
}

function calculateTax(amount, pct = 30) {
  const gross = Math.max(0, Math.floor(Number(amount) || 0));
  const rate = Math.max(0, Math.min(99, Number(pct) || 30));
  const fee = Math.ceil((gross * rate) / 100);
  const net = gross - fee;
  const grossUp = Math.ceil(gross / (1 - rate / 100));
  const grossFee = Math.ceil((grossUp * rate) / 100);
  const grossNet = grossUp - grossFee;

  return { amount: gross, pct: rate, fee, net, grossUp, grossFee, grossNet };
}

module.exports = {
  lookupUsername,
  lookupDock,
  lookupDockStatus,
  createDockSession,
  dockVerifyUrl,
  getUser,
  avatarUrl,
  calculateTax,
};
