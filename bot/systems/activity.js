"use strict";

const { ChannelType } = require("discord.js");
const db = require("../db");
const { getSetting, setSetting } = require("../config");
const { logError } = require("../logging");

const BACKFILL_MAX_MESSAGES = 3000;
const BACKFILL_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function resolveGeneralChannel(guild) {
  if (!guild) return null;

  const configuredId = (getSetting("activity_channel", "") || "").trim();
  if (configuredId) {
    const configured = guild.channels.cache.get(configuredId);
    if (configured && configured.isTextBased() && !configured.isVoiceBased()) return configured;
  }

  return (
    guild.channels.cache.find(
      channel =>
        channel.type === ChannelType.GuildText &&
        /(^|[^a-z])general([^a-z]|$)/i.test(channel.name)
    ) || null
  );
}

async function backfillGuild(guild) {
  const channel = resolveGeneralChannel(guild);
  if (!channel) return;

  const marker = `activity_backfill_done_${channel.id}`;
  if (getSetting(marker, "")) return;

  let before;
  let fetched = 0;
  const counts = new Map();
  const cutoff = Date.now() - BACKFILL_MAX_AGE_MS;

  while (fetched < BACKFILL_MAX_MESSAGES) {
    const batch = await channel.messages
      .fetch({ limit: 100, ...(before ? { before } : {}) })
      .catch(() => null);
    if (!batch || batch.size === 0) break;

    let reachedCutoff = false;
    for (const message of batch.values()) {
      if (message.createdTimestamp < cutoff) {
        reachedCutoff = true;
        continue;
      }
      if (message.author?.bot) continue;
      counts.set(message.author.id, (counts.get(message.author.id) || 0) + 1);
    }

    fetched += batch.size;
    before = batch.last()?.id;
    if (reachedCutoff || !before) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }

  for (const [userId, count] of counts) {
    db.activity.setFloor(guild.id, userId, channel.id, count);
  }
  setSetting(marker, String(Date.now()));
  console.log(`[activity] Backfilled ${fetched} message(s) for #${channel.name}.`);
}

async function backfill(client) {
  for (const guild of client.guilds.cache.values()) {
    await backfillGuild(guild).catch(error => logError("activity/backfill", error));
  }
}

function countFor(guild, userId) {
  const channel = resolveGeneralChannel(guild);
  if (!channel) return null;
  return {
    channel,
    count: db.activity.count(guild.id, userId, channel.id),
  };
}

module.exports = {
  resolveGeneralChannel,
  backfill,
  countFor,
};
