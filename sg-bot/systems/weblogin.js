"use strict";

const crypto = require("node:crypto");

const TTL = 10 * 60 * 1000;
const MAX_CODES = 500;
const codes = new Map();

function prune() {
  const now = Date.now();
  for (const [code, entry] of codes) {
    if (!entry || entry.expiresAt <= now) codes.delete(code);
  }
  while (codes.size > MAX_CODES) {
    const oldest = codes.keys().next().value;
    if (!oldest) break;
    codes.delete(oldest);
  }
}

function issueCode(user) {
  prune();
  const code = crypto.randomBytes(18).toString("base64url");
  codes.set(code, {
    expiresAt: Date.now() + TTL,
    user: {
      id: String(user.id),
      username: user.username || "customer",
      name: user.globalName || user.displayName || user.username || "Customer",
      avatar: user.displayAvatarURL ? user.displayAvatarURL({ size: 128 }) : user.avatar || "",
    },
  });
  return code;
}

function consumeCode(raw) {
  prune();
  const code = String(raw || "").trim();
  if (!code) return null;
  const entry = codes.get(code);
  if (!entry) return null;
  codes.delete(code);
  if (entry.expiresAt <= Date.now()) return null;
  return entry.user;
}

function pendingCount() {
  prune();
  return codes.size;
}

module.exports = { issueCode, consumeCode, pendingCount, TTL };
