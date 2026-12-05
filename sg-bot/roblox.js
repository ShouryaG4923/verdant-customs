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
  const key = (process.env.DOCK_API_KEY || "").trim();
  if (!key) return null;

  const url = new URL("https://api.docksys.xyz/api/v1/public/discord-to-roblox");
  url.searchParams.set("discordId", String(discordId));
  url.searchParams.set("guildId", String(guildId));

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${key}` },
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
