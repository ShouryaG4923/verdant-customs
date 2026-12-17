"use strict";

const { ContainerBuilder } = require("discord.js");
const db = require("../db");
const { brandFooter } = require("../config");
const {
  COLORS,
  divider,
  respondError,
  text,
  truncate,
  v2,
  v2Ephemeral,
} = require("../ui");
const { logError } = require("../logging");

const MAX_TIMER_MS = 2_147_000_000;
const MAX_REMINDER_MS = 365 * 86_400_000;

const timers = new Map();
const delivering = new Set();

function parseReminderDuration(input) {
  const normalized = String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
  if (!normalized || !/^(?:\d+[smhdw])+$/.test(normalized)) return null;

  const multipliers = {
    s: 1000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
    w: 604_800_000,
  };
  let total = 0;
  for (const match of normalized.matchAll(/(\d+)([smhdw])/g)) {
    const amount = Number(match[1]);
    if (!Number.isSafeInteger(amount)) return null;
    total += amount * multipliers[match[2]];
    if (total > MAX_REMINDER_MS) return null;
  }
  if (total < 1000) return null;
  return total;
}

function reminderContainer(reminder, { mention = false } = {}) {
  const container = new ContainerBuilder().setAccentColor(COLORS.brightGreen);
  container.addTextDisplayComponents(text("## Reminder"));
  container.addTextDisplayComponents(
    text(`${mention ? `<@${reminder.userId}> ` : ""}${truncate(reminder.message, 1800)}`)
  );
  container.addSeparatorComponents(divider());

  const meta = [`**Set:** <t:${Math.floor(reminder.createdAt / 1000)}:R>`];
  if (reminder.channelId) meta.push(`**Channel:** <#${reminder.channelId}>`);
  container.addTextDisplayComponents(text(meta.join("\n")));
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));

  return v2(container, {
    allowedMentions: { users: [reminder.userId], parse: [] },
  });
}

async function deliver(client, reminder) {
  if (delivering.has(reminder.id)) return;
  delivering.add(reminder.id);
  try {
    let delivered = false;
    const user = await client.users.fetch(reminder.userId).catch(() => null);
    if (user) {
      delivered = await user
        .send(reminderContainer(reminder))
        .then(() => true)
        .catch(() => false);
    }

    if (!delivered && reminder.channelId) {
      const channel = await client.channels.fetch(reminder.channelId).catch(() => null);
      if (channel && channel.isTextBased()) {
        await channel
          .send(reminderContainer(reminder, { mention: true }))
          .catch(error => logError("reminders/channel-fallback", error));
      }
    }
  } finally {
    delivering.delete(reminder.id);
  }

  try {
    db.reminders.markDelivered(reminder.id);
  } catch (error) {
    logError("reminders/mark-delivered", error);
  }
}

function arm(client, reminder) {
  const existing = timers.get(reminder.id);
  if (existing) clearTimeout(existing);

  const remaining = reminder.remindAt - Date.now();
  const wait = Math.max(0, Math.min(remaining, MAX_TIMER_MS));
  const timer = setTimeout(async () => {
    timers.delete(reminder.id);
    if (Date.now() < reminder.remindAt) {
      arm(client, reminder);
      return;
    }
    await deliver(client, reminder);
  }, wait);
  if (typeof timer.unref === "function") timer.unref();
  timers.set(reminder.id, timer);
}

function restore(client) {
  let pending = [];
  try {
    pending = db.reminders.pending();
  } catch (error) {
    logError("reminders/load", error);
    return;
  }

  for (const reminder of pending) {
    if (reminder.remindAt <= Date.now()) {
      deliver(client, reminder).catch(error => logError("reminders/missed", error));
    } else {
      arm(client, reminder);
    }
  }
  if (pending.length) {
    console.log(`[reminders] Restored ${pending.length} pending reminder(s).`);
  }
}

async function createReminder(interaction, { duration, message }) {
  const delay = parseReminderDuration(duration);
  if (!delay) {
    return respondError(
      interaction,
      "Use a duration like `10m`, `2h`, `1d` or `1h30m` (between 1 second and 365 days)."
    );
  }

  const cleanMessage = String(message || "").trim();
  if (!cleanMessage || cleanMessage.length > 1500) {
    return respondError(interaction, "The reminder must be between 1 and 1,500 characters.");
  }

  const remindAt = Date.now() + delay;
  let reminder;
  try {
    reminder = db.reminders.add({
      guildId: interaction.guildId,
      channelId: interaction.channelId,
      userId: interaction.user.id,
      message: cleanMessage,
      remindAt,
    });
  } catch (error) {
    logError("reminders/create", error);
    return respondError(interaction, "The reminder could not be saved. Please try again.");
  }

  arm(interaction.client, reminder);

  const seconds = Math.floor(remindAt / 1000);
  const container = new ContainerBuilder().setAccentColor(COLORS.brightGreen);
  container.addTextDisplayComponents(text("## Reminder Set"));
  container.addTextDisplayComponents(
    text(`I'll remind you <t:${seconds}:R> (<t:${seconds}:F>).`)
  );
  container.addTextDisplayComponents(text(`**Message:** ${truncate(cleanMessage, 1500)}`));
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
  return interaction.reply(v2Ephemeral(container));
}

module.exports = { createReminder, restore, parseReminderDuration };
