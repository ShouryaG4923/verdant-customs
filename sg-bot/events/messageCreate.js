"use strict";

const { Events } = require("discord.js");
const ai = require("../systems/ai");
const store = require("../data");
const ui = require("../ui");
const { BRAND, PRICE, PRICE_SINGLE, PAYMENT_SPLIT, REVISIONS } = require("../config");

/**
 * Opt-in message listening.
 *
 * Off by default: Discord gates message content behind a privileged intent that
 * has to be enabled in the developer portal. When SG_AI_READ_MESSAGES=true and
 * the intent is enabled, the assistant answers a message only when it is
 * addressed directly (a mention or a leading ?), and only when it has a
 * confirmed answer. Silence is the default.
 */
const ENABLED = process.env.SG_AI_READ_MESSAGES === "true";
const COOLDOWN = 8000;
const ESCALATE_COOLDOWN = 5 * 60 * 1000;
const lastReply = new Map();
const lastEscalation = new Map();

const ESCALATE = /\b(ping|need|get|call|bring|ask)\b[^.?!]{0,24}\b(manager|management|staff|admin|moderator|mod)\b|\bescalate\b/i;

function resolveRoles(teams, layout) {
  const ids = ai.teamIds(teams, layout);
  const roles = layout?.roles || {};
  return ids.map(id => ({
    id,
    name: ai.TEAMS[Object.keys(roles).find(name => roles[name] === id)] || "Staff",
  }));
}

function context() {
  return [
    `Studio: ${BRAND.name}.`,
    `Sets ${PRICE}. Single shirt or pants ${PRICE_SINGLE}.`,
    `Payment ${PAYMENT_SPLIT}, tax on top. ${REVISIONS}.`,
    "Verify Roblox from Home to unlock ordering.",
    "No refunds after work starts; studio cancellations return the deposit.",
  ].join(" ");
}

function addressed(message, client) {
  if (message.mentions?.has?.(client.user)) return true;
  return /^\s*(\?ai|!ai)\b/i.test(message.content || "");
}

function strip(content, client) {
  return String(content || "")
    .replace(new RegExp(`<@!?${client.user.id}>`, "g"), "")
    .replace(/^\s*(\?ai|!ai)\s*/i, "")
    .trim();
}

module.exports = {
  name: Events.MessageCreate,

  async execute(message, client) {
    if (!ENABLED) return;
    if (!message.guild || message.author?.bot) return;
    if (!message.content?.trim()) return;

    const ticket = store.supportByChannel(message.channelId);
    const now = Date.now();

    // "Ping a manager" inside a ticket: escalate once, to the right roles.
    if (ticket && ESCALATE.test(message.content)) {
      if (now - (lastEscalation.get(message.channelId) || 0) < ESCALATE_COOLDOWN) return;
      lastEscalation.set(message.channelId, now);
      const triage = ai.escalation({
        ticket,
        requestedBy: message.author.id,
        details: message.content,
      });
      return message
        .reply({
          ...ui.supportEscalation({
            ticket,
            triage,
            roles: resolveRoles(triage.teams, store.layout()),
            requestedBy: message.author.id,
          }),
          allowedMentions: {
            parse: [],
            roles: ai.teamIds(triage.teams, store.layout()),
          },
        })
        .catch(() => null);
    }

    if (!addressed(message, client)) return;
    if (now - (lastReply.get(message.channelId) || 0) < COOLDOWN) return;

    const question = strip(message.content, client);
    if (question.length < 4) return;

    let board = "";
    if (ticket) {
      const recent = await message.channel.messages.fetch({ limit: 20 }).catch(() => null);
      board = recent
        ? [...recent.values()]
            .reverse()
            .filter(item => !item.author?.bot && item.content?.trim())
            .map(item => `${item.author.username}: ${item.content.trim()}`)
            .join("\n")
            .slice(-2500)
        : "";
    }

    const result = await ai.answer({
      question,
      context: `${context()}\n${ticket ? `Ticket topic: ${ticket.categoryLabel}. Subject: ${ticket.subject}.` : ""}\n${board}`,
    });
    if (!result) return;

    lastReply.set(message.channelId, now);
    await message
      .reply({
        ...ui.supportAnswer(result),
        allowedMentions: { parse: [], repliedUser: false },
      })
      .catch(() => null);
  },
};
