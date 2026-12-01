"use strict";

const { MessageFlags } = require("discord.js");
const db = require("../db");
const { COLORS, brandEmbed, giveawayEmbed, formatDuration, parseDuration, respond, respondError, respondSuccess } = require("../ui");
const { isStaff } = require("../permissions");
const { generalLog, logError } = require("../logging");

const MAX_TIMER_DELAY = 2_147_000_000;
const timers = new Map();

function parseWinners(giveaway) {
  try {
    const parsed = giveaway?.winners ? JSON.parse(giveaway.winners) : [];
    return Array.isArray(parsed) ? parsed.filter(id => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function pickWinners(entries, count, exclude = []) {
  const excluded = new Set(exclude);
  let pool = entries.filter(id => !excluded.has(id));
  if (pool.length < count) pool = [...entries];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(count, pool.length));
}

function clearTimer(id) {
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
}

async function refreshMessage(client, giveawayId) {
  const giveaway = db.giveaways.byId(giveawayId);
  if (!giveaway || !giveaway.message_id) return;
  const channel = await client.channels.fetch(giveaway.channel_id).catch(() => null);
  if (!channel || !channel.isTextBased()) return;
  const message = await channel.messages.fetch(giveaway.message_id).catch(() => null);
  if (!message) return;
  await message
    .edit(giveawayEmbed(giveaway, db.giveaways.entryCount(giveaway.id)))
    .catch(error => logError("giveaways/refresh-message", error));
}

async function announceWinners(client, giveaway, winners, { reroll = false } = {}) {
  const channel = await client.channels.fetch(giveaway.channel_id).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    logError(
      "giveaways/announce",
      new Error(`Giveaway #${giveaway.id} channel ${giveaway.channel_id} is unavailable.`)
    );
    return;
  }

  const winnerText = winners.length
    ? `🎉 Congratulations ${winners.map(id => `<@${id}>`).join(", ")}! You won **${giveaway.prize}**.`
    : `No one entered **${giveaway.prize}**, so there is no winner this time.`;

  await channel
    .send({
      content: winnerText,
      embeds: [
        brandEmbed({
          title: reroll ? "Giveaway Rerolled" : "Giveaway Ended",
          description: [
            `**Prize:** ${giveaway.prize}`,
            `**Hosted by:** <@${giveaway.host_id || "0"}>`,
            `**Entries:** ${db.giveaways.entryCount(giveaway.id)}`,
            "",
            winnerText,
          ].join("\n"),
          color: COLORS.brightGreen,
        }),
      ],
      allowedMentions: { users: winners, parse: [] },
    })
    .catch(error => logError("giveaways/announcement", error));
}

async function drawGiveaway(client, giveawayId) {
  const giveaway = db.giveaways.byId(giveawayId);
  if (!giveaway || giveaway.status !== "active") return null;

  const entries = db.giveaways.entries(giveaway.id);
  const winners = pickWinners(entries, giveaway.winners_count);
  db.giveaways.finish(giveaway.id, winners);
  clearTimer(giveaway.id);

  const updated = db.giveaways.byId(giveaway.id);
  await refreshMessage(client, giveaway.id);
  await announceWinners(client, updated, winners);
  await generalLog(
    client.guilds.cache.get(giveaway.guild_id),
    brandEmbed({
      title: "Giveaway Ended",
      description: `**${giveaway.prize}** ended with ${winners.length} winner(s).`,
      fields: [
        { name: "Entries", value: String(entries.length), inline: true },
        {
          name: "Winner(s)",
          value: winners.length ? winners.map(id => `<@${id}>`).join(", ") : "No entries",
          inline: false,
        },
      ],
      color: COLORS.deepGreen,
    })
  );
  return winners;
}

function scheduleGiveaway(client, giveaway) {
  clearTimer(giveaway.id);
  const remaining = giveaway.ends_at - Date.now();
  if (remaining <= 0) {
    drawGiveaway(client, giveaway.id).catch(error => logError("giveaways/draw", error));
    return;
  }

  const delay = Math.min(remaining, MAX_TIMER_DELAY);
  const timer = setTimeout(() => {
    timers.delete(giveaway.id);
    const current = db.giveaways.byId(giveaway.id);
    if (!current || current.status !== "active") return;
    if (current.ends_at > Date.now()) {
      scheduleGiveaway(client, current);
      return;
    }
    drawGiveaway(client, giveaway.id).catch(error => logError("giveaways/draw", error));
  }, delay);

  timers.set(giveaway.id, timer);
}

async function restore(client) {
  const active = db.giveaways.active();
  for (const giveaway of active) {
    if (giveaway.ends_at <= Date.now()) {
      await drawGiveaway(client, giveaway.id).catch(error => logError("giveaways/restore-draw", error));
    } else {
      scheduleGiveaway(client, giveaway);
    }
  }
  if (active.length) {
    console.log(`[giveaways] Restored ${active.length} active giveaway(s).`);
  }
}

async function startFromCommand(interaction, { prize, duration, winners, requiredRole }) {
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "Only staff can start giveaways.");
  }
  if (!prize || !prize.trim()) {
    return respondError(interaction, "The prize cannot be empty.");
  }

  const parsed = parseDuration(duration);
  if (!parsed) {
    return respondError(
      interaction,
      "That duration is not valid. Use a format such as `30m`, `1h`, `2d` or `1h30m` (minimum 10 seconds, maximum 90 days)."
    );
  }
  if (winners < 1 || winners > 20) {
    return respondError(interaction, "Winners must be between 1 and 20.");
  }

  const channel = interaction.channel;
  if (!channel || !channel.isTextBased()) {
    return respondError(interaction, "Giveaways can only be started in a text channel.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const endsAt = Date.now() + parsed;
  let giveaway;
  try {
    giveaway = db.giveaways.create({
      guildId: interaction.guildId,
      channelId: channel.id,
      prize,
      winnersCount: winners,
      requiredRole: requiredRole ? requiredRole.id : null,
      hostId: interaction.user.id,
      endsAt,
    });
  } catch (error) {
    logError("giveaways/create", error);
    return respondError(interaction, "The giveaway could not be saved. Please try again.");
  }

  let message;
  try {
    message = await channel.send(giveawayEmbed(giveaway, 0));
  } catch (error) {
    logError("giveaways/post", error);
    db.giveaways.remove(giveaway.id);
    return respondError(interaction, "The giveaway message could not be posted. Check my channel permissions.");
  }

  db.giveaways.setMessage(giveaway.id, message.id);
  scheduleGiveaway(interaction.client, db.giveaways.byId(giveaway.id));

  await respondSuccess(
    interaction,
    `Giveaway **#${giveaway.id}** started in <#${channel.id}> and ends in **${formatDuration(parsed)}**.\n[Open the giveaway](${message.url})`
  );
}

async function endFromCommand(interaction, id) {
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "Only staff can end giveaways.");
  }

  const giveaway = db.giveaways.byId(id);
  if (!giveaway || giveaway.guild_id !== interaction.guildId) {
    return respondError(interaction, `No giveaway with ID **${id}** was found.`);
  }
  if (giveaway.status !== "active") {
    return respondError(interaction, "That giveaway has already ended. Use `/giveaway reroll` to pick new winners.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const winners = await drawGiveaway(interaction.client, giveaway.id);
  if (winners === null) {
    return respondError(interaction, "The giveaway could not be ended. It may have just finished.");
  }

  await respondSuccess(
    interaction,
    winners.length
      ? `Giveaway ended. Winner(s): ${winners.map(userId => `<@${userId}>`).join(", ")}.`
      : "Giveaway ended. There were no entries."
  );
}

async function rerollFromCommand(interaction, id) {
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "Only staff can reroll giveaways.");
  }

  const giveaway = db.giveaways.byId(id);
  if (!giveaway || giveaway.guild_id !== interaction.guildId) {
    return respondError(interaction, `No giveaway with ID **${id}** was found.`);
  }
  if (giveaway.status !== "ended") {
    return respondError(interaction, "That giveaway is still running. End it before rerolling.");
  }

  const entries = db.giveaways.entries(giveaway.id);
  if (!entries.length) {
    return respondError(interaction, "There are no entries to reroll from.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const previous = parseWinners(giveaway);
  const winners = pickWinners(entries, giveaway.winners_count, previous);
  db.giveaways.finish(giveaway.id, winners);
  const updated = db.giveaways.byId(giveaway.id);

  await refreshMessage(interaction.client, giveaway.id);
  await announceWinners(interaction.client, updated, winners, { reroll: true });

  await respondSuccess(
    interaction,
    `Giveaway rerolled. New winner(s): ${winners.map(userId => `<@${userId}>`).join(", ")}.`
  );
}

async function handleEnter(interaction) {
  const id = Number.parseInt(interaction.customId.split(":")[2], 10);
  const giveaway = db.giveaways.byId(id);

  if (
    !giveaway ||
    giveaway.guild_id !== interaction.guildId ||
    giveaway.status !== "active"
  ) {
    return respondError(interaction, "This giveaway has ended.");
  }
  if (giveaway.ends_at <= Date.now()) {
    return respondError(interaction, "This giveaway has just ended.");
  }
  if (giveaway.required_role && !interaction.member.roles.cache.has(giveaway.required_role)) {
    return respondError(interaction, `You need the <@&${giveaway.required_role}> role to enter this giveaway.`);
  }
  if (!db.giveaways.addEntry(giveaway.id, interaction.user.id)) {
    return respondError(interaction, "You have already entered this giveaway.");
  }

  await interaction.reply({
    embeds: [
      brandEmbed({
        title: "You Are Entered",
        description: `Good luck! You are now entered in **${giveaway.prize}**.`,
        color: COLORS.brightGreen,
      }),
    ],
    flags: MessageFlags.Ephemeral,
  });

  await refreshMessage(interaction.client, giveaway.id);
}

async function handleButton(interaction) {
  if (interaction.customId.split(":")[1] === "enter") return handleEnter(interaction);
  return null;
}

module.exports = {
  restore,
  startFromCommand,
  endFromCommand,
  rerollFromCommand,
  handleButton,
};
