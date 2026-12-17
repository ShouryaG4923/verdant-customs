"use strict";

const { settings } = require("./db");

const BRAND = Object.freeze({
  name: "Verdant Customs",
  tagline: "Details That Defines Style.",
  deepGreen: "#0B3D2E",
  brightGreen: "#3DDB5D",
});

const DEFAULT_FOOTER = `${BRAND.name} · ${BRAND.tagline}`;

const env = {
  token: (process.env.DISCORD_TOKEN || "").trim(),
  clientId: (process.env.CLIENT_ID || "").trim(),
  // Prefer the explicit server id; fall back to the legacy GUILD_ID name.
  guildId: (process.env.DISCORD_GUILD_ID || process.env.GUILD_ID || "").trim(),
  port: Number.parseInt(process.env.PORT || "3000", 10) || 3000,
  // Optional env fallbacks for channel IDs. /setup settings take priority.
  welcomeChannelId: (process.env.WELCOME_CHANNEL_ID || "").trim(),
  rulesChannelId: (process.env.RULES_CHANNEL_ID || "").trim(),
  logChannelId: (process.env.LOG_CHANNEL_ID || "").trim(),
  spotifyClientId: (process.env.SPOTIFY_CLIENT_ID || "").trim(),
  spotifyClientSecret: (process.env.SPOTIFY_CLIENT_SECRET || "").trim(),
  // Optional AI chat provider. Any one key enables /ai and @mention replies.
  aiProvider: (process.env.AI_PROVIDER || "").trim().toLowerCase(),
  geminiApiKey: (process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || "").trim(),
  groqApiKey: (process.env.GROQ_API_KEY || "").trim(),
  openrouterApiKey: (process.env.OPENROUTER_API_KEY || "").trim(),
  openaiApiKey: (process.env.OPENAI_API_KEY || "").trim(),
  aiModel: (process.env.AI_MODEL || "").trim(),
};

const CHANNEL_SETTINGS = Object.freeze({
  join: { key: "welcome_channel", label: "Join / welcome" },
  rules: { key: "rules_channel", label: "Rules" },
  "ticket-log": { key: "ticket_log_channel", label: "Ticket log" },
  "order-log": { key: "order_log_channel", label: "Order log" },
  "infraction-log": { key: "infraction_log_channel", label: "Infraction log" },
  "promotion-log": { key: "promotion_log_channel", label: "Promotion log" },
  "blacklist-log": { key: "blacklist_log_channel", label: "Blacklist log" },
  "general-log": { key: "log_channel", label: "General event log" },
  "purge-log": { key: "purge_log_channel", label: "Purge log" },
  "verify-log": { key: "verify_log_channel", label: "Verification log" },
  feedback: { key: "feedback_channel", label: "Feedback" },
  suggestions: { key: "suggestions_channel", label: "Suggestions" },
  qc: { key: "qc_channel", label: "Quality check queue" },
  "showcase-review": { key: "showcase_review_channel", label: "Showcase review" },
  "showcase-public": { key: "showcase_public_channel", label: "Public showcase" },
  "free-release": { key: "free_release_channel", label: "Free release" },
  hr: { key: "hr_channel", label: "HR team" },
  newsletter: { key: "newsletter_channel", label: "Newsletter / announcements" },
});

const CATEGORY_SETTINGS = Object.freeze({
  ticket: { key: "ticket_category", label: "Ticket category" },
  order: { key: "order_category", label: "Order category" },
});

const ROLE_SETTINGS = Object.freeze({
  staff: { key: "staff_role", label: "Staff" },
  admin: { key: "admin_role", label: "Admin" },
  verified: { key: "verified_role", label: "Verified" },
  unverified: { key: "unverified_role", label: "Unverified" },
  community: { key: "community_role", label: "Community Member" },
});

function getSetting(key, fallback = null) {
  const value = settings.get(key);
  return value === undefined || value === null ? fallback : value;
}

function setSetting(key, value) {
  settings.set(key, value);
  return value;
}

function isEnabled(key, fallback = false) {
  const raw = getSetting(key);
  if (raw === null || raw === undefined || raw.trim() === "") return fallback;
  return ["1", "true", "yes", "on", "enabled"].includes(raw.trim().toLowerCase());
}

function setEnabled(key, value) {
  settings.set(key, value ? "1" : "0");
}

function getTagline() {
  const value = (getSetting("tagline", BRAND.tagline) || "").trim();
  return value || BRAND.tagline;
}

function brandFooter() {
  return `${BRAND.name} · ${getTagline()}`;
}

function getDescription() {
  return getSetting("description", "") || "";
}

function getPaymentMethods() {
  const raw = getSetting("payment_methods", "[]");
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        entry =>
          entry &&
          typeof entry.name === "string" &&
          typeof entry.details === "string" &&
          entry.name.trim() &&
          entry.details.trim()
      )
      .slice(0, 20)
      .map(entry => ({
        name: entry.name.trim().slice(0, 100),
        details: entry.details.trim().slice(0, 1000),
      }));
  } catch {
    return [];
  }
}

function setPaymentMethods(methods) {
  settings.set("payment_methods", JSON.stringify(methods.slice(0, 20)));
}

module.exports = {
  BRAND,
  DEFAULT_FOOTER,
  env,
  CHANNEL_SETTINGS,
  CATEGORY_SETTINGS,
  ROLE_SETTINGS,
  getSetting,
  setSetting,
  isEnabled,
  setEnabled,
  getTagline,
  brandFooter,
  getDescription,
  getPaymentMethods,
  setPaymentMethods,
};
