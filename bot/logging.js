"use strict";

const { getSetting, isEnabled } = require("./config");

/**
 * Fetch a configured log channel. Returns null when the setting is missing,
 * the channel no longer exists, or the channel is not text based.
 */
async function resolveLogChannel(guild, settingKey, fallbackSettingKey = null) {
  if (!guild) return null;
  const candidates = [settingKey, fallbackSettingKey].filter(Boolean);
  for (const key of candidates) {
    const id = getSetting(key, "");
    if (!id) continue;
    const channel =
      guild.channels.cache.get(id) || (await guild.channels.fetch(id).catch(() => null));
    if (channel && channel.isTextBased()) return channel;
  }
  return null;
}

async function safeSend(channel, payload) {
  if (!channel) return null;
  try {
    return await channel.send(payload);
  } catch (error) {
    console.error(`[logging] Failed to send log message: ${error.message}`);
    return null;
  }
}

async function sendTo(guild, settingKey, embed, fallbackSettingKey = null) {
  const channel = await resolveLogChannel(guild, settingKey, fallbackSettingKey);
  return safeSend(channel, { embeds: [embed] });
}

async function generalLog(guild, embed) {
  if (!isEnabled("logging_enabled", true)) return null;
  return sendTo(guild, "log_channel", embed);
}

async function orderLog(guild, embed) {
  return sendTo(guild, "order_log_channel", embed);
}

async function ticketLog(guild, embed) {
  return sendTo(guild, "ticket_log_channel", embed);
}

async function infractionLog(guild, embed) {
  return sendTo(guild, "infraction_log_channel", embed);
}

async function promotionLog(guild, embed) {
  return sendTo(guild, "promotion_log_channel", embed);
}

async function blacklistLog(guild, embed) {
  return sendTo(guild, "blacklist_log_channel", embed);
}

async function verificationLog(guild, embed) {
  return sendTo(guild, "verify_log_channel", embed, "log_channel");
}

function logError(context, error) {
  const message = error && error.stack ? error.stack : String(error);
  console.error(`[${context}] ${message}`);
}

module.exports = {
  resolveLogChannel,
  safeSend,
  sendTo,
  generalLog,
  orderLog,
  ticketLog,
  infractionLog,
  promotionLog,
  blacklistLog,
  verificationLog,
  logError,
};
