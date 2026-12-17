"use strict";

const { randomBytes } = require("node:crypto");

/*
 * Short-lived registry for "Play in VC" buttons on /spotify cards. The button
 * customId only carries a random token (not the full track payload) so it
 * always stays within Discord's 100-character customId limit.
 */
const TTL_MS = 15 * 60 * 1000;
const MAX_ENTRIES = 300;
const pending = new Map();

function prune(now = Date.now()) {
  for (const [token, entry] of pending) {
    if (now - entry.createdAt > TTL_MS) pending.delete(token);
  }
  while (pending.size > MAX_ENTRIES) {
    const oldest = pending.keys().next().value;
    if (oldest === undefined) break;
    pending.delete(oldest);
  }
}

function add(track) {
  prune();
  const token = randomBytes(7).toString("hex");
  pending.set(token, { track, createdAt: Date.now() });
  return token;
}

function get(token) {
  prune();
  const entry = pending.get(token);
  return entry ? entry.track : null;
}

module.exports = { add, get };
