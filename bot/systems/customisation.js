"use strict";

const { ActivityType } = require("discord.js");
const { getSetting, setSetting, setEnabled, getTagline, getDescription, isEnabled } = require("../config");
const { logError } = require("../logging");

const ACTIVITY_TYPES = Object.freeze({
  playing: ActivityType.Playing,
  watching: ActivityType.Watching,
  listening: ActivityType.Listening,
  competing: ActivityType.Competing,
  custom: ActivityType.Custom,
});

const ACTIVITY_LABELS = Object.freeze({
  playing: "Playing",
  watching: "Watching",
  listening: "Listening",
  competing: "Competing",
  custom: "Custom",
});

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

async function downloadAttachment(attachment) {
  if (!attachment) throw new Error("No attachment was provided.");
  const looksLikeImage =
    /^image\/(png|jpe?g|gif|webp)$/i.test(attachment.contentType || "") ||
    /\.(png|jpe?g|gif|webp)(?:\?|$)/i.test(attachment.name || attachment.url || "");
  if (!looksLikeImage) {
    throw new Error("The attachment must be a PNG, JPG, GIF or WEBP image.");
  }
  if (attachment.size > MAX_IMAGE_BYTES) {
    throw new Error("The image must be 10 MB or smaller.");
  }

  const response = await fetch(attachment.url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`The image could not be downloaded (HTTP ${response.status}).`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_IMAGE_BYTES) throw new Error("The image must be 10 MB or smaller.");
  return buffer;
}

async function setAvatar(client, attachment) {
  const buffer = await downloadAttachment(attachment);
  await client.user.setAvatar(buffer);
  return { url: attachment.url };
}

async function setBanner(client, attachment) {
  const buffer = await downloadAttachment(attachment);
  setSetting("banner_url", attachment.url);

  try {
    await client.user.setBanner(buffer);
    return { applied: true, url: attachment.url };
  } catch (error) {
    logError("customise/banner", error);
    return {
      applied: false,
      url: attachment.url,
      reason: error.message || "Discord rejected the banner update.",
    };
  }
}

function setDescription(text) {
  const value = String(text || "").trim();
  if (value.length > 2000) throw new Error("The description must be 2,000 characters or fewer.");
  setSetting("description", value);
  return value;
}

function setTagline(text) {
  const value = String(text || "").trim();
  if (!value) throw new Error("The tagline cannot be empty.");
  if (value.length > 100) throw new Error("The tagline must be 100 characters or fewer.");
  setSetting("tagline", value);
  return value;
}

function setStatus(client, type, text) {
  const key = String(type || "").toLowerCase();
  if (!(key in ACTIVITY_TYPES)) throw new Error("That activity type is not supported.");
  const value = String(text || "").trim();
  if (!value) throw new Error("The status text cannot be empty.");
  if (value.length > 128) throw new Error("The status text must be 128 characters or fewer.");

  setSetting("status_activity_type", ACTIVITY_LABELS[key]);
  setSetting("status_text", value);
  applyPresence(client);
  return { type: ACTIVITY_LABELS[key], text: value };
}

function setWelcomeMessage(text) {
  const value = String(text || "").trim();
  if (!value) throw new Error("The welcome message cannot be empty.");
  if (value.length > 1500) throw new Error("The welcome message must be 1,500 characters or fewer.");
  setSetting("welcome_message", value);
  return value;
}

function setWelcomeDm(enabled, text) {
  let value = null;
  if (text) {
    value = String(text).trim();
    if (value.length > 1500) throw new Error("The welcome DM must be 1,500 characters or fewer.");
  }

  setEnabled("welcome_dm_enabled", enabled);
  if (value) setSetting("welcome_dm_message", value);
  return isEnabled("welcome_dm_enabled", true);
}

function applyPresence(client) {
  if (!client?.user) return;
  const type = (getSetting("status_activity_type", "Watching") || "").toLowerCase();
  const text = getSetting("status_text", "over Verdant Customs") || "over Verdant Customs";
  const activityType = ACTIVITY_TYPES[type] ?? ActivityType.Watching;

  const activity = { name: text, type: activityType };
  if (activityType === ActivityType.Custom) activity.state = text;

  try {
    client.user.setPresence({ activities: [activity], status: "online" });
  } catch (error) {
    logError("customise/presence", error);
  }
}

function summary() {
  return {
    tagline: getTagline(),
    description: getDescription(),
    statusType: getSetting("status_activity_type", "Watching"),
    statusText: getSetting("status_text", "over Verdant Customs"),
    welcomeMessage: getSetting("welcome_message", ""),
    welcomeDmEnabled: isEnabled("welcome_dm_enabled", true),
    welcomeDmMessage: getSetting("welcome_dm_message", ""),
    bannerUrl: getSetting("banner_url", ""),
  };
}

module.exports = {
  ACTIVITY_TYPES,
  setAvatar,
  setBanner,
  setDescription,
  setTagline,
  setStatus,
  setWelcomeMessage,
  setWelcomeDm,
  applyPresence,
  summary,
};
