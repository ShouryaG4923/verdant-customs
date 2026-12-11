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

async function lookupDock(discordId, guildId) {
  const key = (process.env.DOCK_API_KEY || process.env.DOCKSYS_API_KEY || "").trim();
  if (!key) return null;

  const headers = { Authorization: `Bearer ${key}`, Accept: "application/json" };

  // v2: current contract. Returns the Roblox ID linked to this Discord user.
  try {
    const url = new URL("https://api.docksys.xyz/v2/verifications/discord");
    url.searchParams.set("discordId", String(discordId));
    if (guildId) url.searchParams.set("guildId", String(guildId));
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (response?.ok) {
      const body = await response.json().catch(() => null);
      const link = body?.data;
      if (link?.robloxId) {
        const user = await getUser(link.robloxId);
        if (user) {
          return {
            id: String(link.robloxId),
            username: user.name,
            displayName: user.displayName || user.name,
          };
        }
      }
      // Linked is false: the member has not completed Dock verification yet.
      if (link && link.linked === false) return null;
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
            id: String(v1Data.robloxId),
            username: v1Data.username || user.name,
            displayName: user.displayName || v1Data.username || user.name,
          };
        }
      }
    }
  } catch {
    /* fall through to the public route */
  }

  const url = new URL("https://api.docksys.xyz/api/v1/public/discord-to-roblox");
  url.searchParams.set("discordId", String(discordId));
  url.searchParams.set("guildId", String(guildId || ""));

  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!response || !response.ok) return null;

  const body = await response.json().catch(() => null);
  const robloxId = body?.data?.robloxId;
  if (!robloxId) return null;

  const user = await getUser(robloxId);
  if (!user) return null;

  return {
    id: String(robloxId),
    username: user.name,
    displayName: user.displayName || user.name,
  };
}

/** Public Dock verification link. Sets the member up without asking for a username. */
function dockVerifyUrl(discordId, guildId) {
  const url = new URL("https://api.docksys.xyz/v2/verifications/discord");
  url.searchParams.set("discordId", String(discordId));
  if (guildId) url.searchParams.set("guildId", String(guildId));
  return url.toString();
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
  getUser,
  avatarUrl,
  calculateTax,
};
