"use strict";

/*
 * Shared runtime counters. Discord can show the bot as online while the
 * gateway delivers nothing, so "did the interaction ever arrive?" has to be
 * observable from outside the process.
 */
const diag = {
  startedAt: Date.now(),
  logins: 0,
  loginFailures: 0,
  lastEventAt: 0,
  lastEventName: null,
  lastInteractionAt: 0,
  lastInteractionLabel: null,
  lastInteractionType: null,
  interactionsSeen: 0,
  shardEvents: [],
};

function noteShard(name, detail) {
  diag.shardEvents.push(`${new Date().toISOString()} ${name}${detail ? ` ${detail}` : ""}`);
  if (diag.shardEvents.length > 20) diag.shardEvents.shift();
}

module.exports = { diag, noteShard };
