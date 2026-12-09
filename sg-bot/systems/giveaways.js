"use strict";

const {
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
} = require("discord.js");
const store = require("../data");
const ui = require("../ui");
const { logError, sendLog } = require("../logging");

const TIMERS = new Map();
const MAX_TIMEOUT = 2 ** 31 - 1;
const DURATION_RE = /^(\d+)\s*(m|min|minute|h|hr|hour|d|day|w|week)s?$/i;

/* ------------------------------------------------------------- helpers */

function parseDuration(input) {
  if (!input) return null;
  const text = String(input).trim().toLowerCase();
  const match = DURATION_RE.exec(text);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = match[2];
  const ms = unit.startsWith("m") ? 60_000 : unit.startsWith("h") ? 3_600_000 : unit.startsWith("d") ? 86_400_000 : 604_800_000;
  return value * ms;
}

function formatDuration(ms) {
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function requirementsText(giveaway) {
  const req = giveaway.requirements || {};
  const lines = [];
  if (req.verified) lines.push("Roblox account verified with the bot");
  if (req.roleId) lines.push(`Has the <@&${req.roleId}> role`);
  if (req.minAccountDays) lines.push(`Discord account older than ${req.minAccountDays} day(s)`);
  return lines.length ? lines.map(line => `• ${line}`).join("\n") : "None — everyone can enter";
}

/* --------------------------------------------------------------- cards */

function giveawayCard(giveaway, { ended = false } = {}) {
  const total = (giveaway.entrants || []).length;
  const won = ended || giveaway.status === "ended";
  const container = new ContainerBuilder().setAccentColor(won ? 0x22c55e : 0xe81d1e);

  container.addTextDisplayComponents(
    ui.text(`## ${won ? "🎉" : "🎁"} ${ui.clean(giveaway.prize, 120)}`)
  );
  if (giveaway.description) {
    container.addTextDisplayComponents(ui.text(ui.clean(giveaway.description, 900)));
  }
  container.addSeparatorComponents(ui.divider());

  const lines = [
    `**Winners** · ${giveaway.winnersCount}`,
    `**Entries** · ${total}`,
    won
      ? `**Ended** · ${ui.timestamp(giveaway.endedAt || giveaway.endsAt)}`
      : `**Ends** · ${ui.timestamp(giveaway.endsAt)} (${ui.timestamp(giveaway.endsAt).replace(":f", ":R")})`,
  ];
  if (!won) {
    lines.push("", `### Requirements`, requirementsText(giveaway));
  }
  container.addTextDisplayComponents(ui.text(lines.join("\n")));

  if (won) {
    const winners = giveaway.winners || [];
    container.addTextDisplayComponents(
      ui.text(
        winners.length
          ? `### 🏆 ${winners.length === 1 ? "Winner" : "Winners"}\n${winners.map(id => `<@${id}>`).join(" · ")}`
          : `### 😔 No valid entries\nNobody entered before the timer ended.`
      )
    );
  }

  const row = [
    ui.button(`sg:giveaway:enter:${giveaway.id}`, "Enter Giveaway", ButtonStyle.Success, {
      emoji: "🎁",
      disabled: won,
    }),
    ui.button(`sg:giveaway:leave:${giveaway.id}`, "Leave", ButtonStyle.Secondary, { disabled: won }),
    ui.button(`sg:giveaway:count:${giveaway.id}`, "Entries", ButtonStyle.Secondary, {
      emoji: "📊",
    }),
  ];
  container.addActionRowComponents(ui.row(...row));
  container.addTextDisplayComponents(ui.text(ui.footer(`Giveaway #${giveaway.id}`)));
  return ui.payload(container);
}

/* -------------------------------------------------------------- entries */

function eligibility(member, giveaway) {
  if (!member) return "Join the server first, then press **Enter Giveaway**.";
  const req = giveaway.requirements || {};
  if (req.roleId && !member.roles?.cache?.has(req.roleId)) {
    return `You need the <@&${req.roleId}> role to enter.`;
  }
  if (req.verified) {
    const verification = store.verification(member.id);
    if (!verification) {
      return "You must verify your Roblox account first — open **Home → Verification**.";
    }
  }
  if (req.minAccountDays) {
    const ageDays = (Date.now() - member.user.createdAt.getTime()) / 86_400_000;
    if (ageDays < req.minAccountDays) {
      return `Your Discord account must be at least **${req.minAccountDays} days** old.`;
    }
  }
  return null;
}

async function enter(interaction) {
  const id = Number(interaction.customId.split(":")[3]);
  const giveaway = store.giveawayById(id);
  if (!giveaway || giveaway.guildId !== interaction.guildId) {
    return ui.respondError(interaction, "That giveaway does not exist any more.");
  }
  if (giveaway.status !== "active" || giveaway.endsAt <= Date.now()) {
    return ui.respondError(interaction, "That giveaway has already ended.");
  }
  const blocked = eligibility(interaction.member, giveaway);
  if (blocked) return ui.respondError(interaction, blocked);

  if ((giveaway.entrants || []).includes(interaction.user.id)) {
    return ui.respondError(interaction, "You are already entered in this giveaway.");
  }

  await store.updateGiveaway(id, current => ({
    entrants: [...(current.entrants || []), interaction.user.id],
  }));

  const updated = store.giveawayById(id);
  await refreshMessage(interaction.client, updated);

  return ui.respondSuccess(
    interaction,
    `You are entered in **${updated.prize}** — good luck! (${updated.entrants.length} entries)`
  );
}

async function leave(interaction) {
  const id = Number(interaction.customId.split(":")[3]);
  const giveaway = store.giveawayById(id);
  if (!giveaway) return ui.respondError(interaction, "That giveaway does not exist any more.");
  if (giveaway.status !== "active") {
    return ui.respondError(interaction, "That giveaway has already ended.");
  }
  if (!(giveaway.entrants || []).includes(interaction.user.id)) {
    return ui.respondError(interaction, "You are not entered in this giveaway.");
  }
  await store.updateGiveaway(id, current => ({
    entrants: (current.entrants || []).filter(userId => userId !== interaction.user.id),
  }));
  const updated = store.giveawayById(id);
  await refreshMessage(interaction.client, updated);
  return ui.respondSuccess(interaction, `You left **${updated.prize}**.`);
}

async function count(interaction) {
  const id = Number(interaction.customId.split(":")[3]);
  const giveaway = store.giveawayById(id);
  if (!giveaway) return ui.respondError(interaction, "That giveaway does not exist any more.");
  const entrants = giveaway.entrants || [];
  const shown = entrants.slice(0, 60).map(userId => `<@${userId}>`).join(", ");
  return interaction.reply(
    ui.ephemeral(
      new ContainerBuilder()
        .setAccentColor(0xe81d1e)
        .addTextDisplayComponents(
          ui.text(
            `## 📊 ${ui.clean(giveaway.prize, 100)}\n**${entrants.length}** entr${entrants.length === 1 ? "y" : "ies"}\n${
              shown || "_Nobody has entered yet._"
            }${entrants.length > 60 ? `\n…and ${entrants.length - 60} more` : ""}`
          )
        )
    )
  );
}

/* --------------------------------------------------------------- logic */

async function refreshMessage(client, giveaway) {
  if (!giveaway?.channelId || !giveaway.messageId) return null;
  const channel = await client.channels.fetch(giveaway.channelId).catch(() => null);
  if (!channel) return null;
  const message = await channel.messages.fetch(giveaway.messageId).catch(() => null);
  if (!message) return null;
  const card = giveawayCard(giveaway);
  await message
    .edit({ components: card.components, allowedMentions: { parse: [] } })
    .catch(error => logError("giveaway/refresh", error));
  return message;
}

function pickWinners(entrants, count) {
  const pool = [...new Set(entrants)];
  const winners = [];
  while (winners.length < count && pool.length) {
    const index = Math.floor(Math.random() * pool.length);
    winners.push(pool.splice(index, 1)[0]);
  }
  return winners;
}

async function endGiveaway(client, id, { reason = "timer" } = {}) {
  const giveaway = store.giveawayById(id);
  if (!giveaway) return null;
  if (giveaway.status === "ended") return giveaway;

  const winners = pickWinners(giveaway.entrants || [], giveaway.winnersCount);
  const endedAt = Date.now();
  const updated = await store.updateGiveaway(id, { status: "ended", winners, endedAt });

  const channel = await client.channels.fetch(updated.channelId).catch(() => null);
  if (channel) {
    await refreshMessage(client, updated);
    const mentions = winners.map(userId => `<@${userId}>`).join(", ");
    const announcement = winners.length
      ? `🎉 **${updated.prize}** — congratulations ${mentions}! You won **${updated.prize}**!`
      : `😔 **${updated.prize}** ended with no valid entries.`;
    const message = await channel
      .send({ content: announcement, allowedMentions: { users: winners } })
      .catch(error => {
        logError("giveaway/announce", error);
        return null;
      });
    if (message) await store.updateGiveaway(id, { announcementId: message.id });
    if (channel.guild) {
      sendLog(channel.guild, "order-logs", {
        title: `Giveaway #${updated.id} ended (${reason})`,
        description: `**${updated.prize}** · ${winners.length} winner(s) from ${(updated.entrants || []).length} entries.`,
      }).catch(() => null);
    }
  }
  return updated;
}

async function reroll(client, id) {
  const giveaway = store.giveawayById(id);
  if (!giveaway) throw new Error("That giveaway does not exist.");
  if (giveaway.status !== "ended") throw new Error("End the giveaway before rerolling it.");
  const winners = pickWinners(giveaway.entrants || [], giveaway.winnersCount);
  if (!winners.length) throw new Error("That giveaway had no entries.");
  const updated = await store.updateGiveaway(id, { winners, rerolledAt: Date.now() });
  await refreshMessage(client, updated);
  const channel = await client.channels.fetch(updated.channelId).catch(() => null);
  if (channel) {
    await channel.send({
      content: `🔄 **Reroll** — ${winners.map(userId => `<@${userId}>`).join(" · ")} won **${updated.prize}**!`,
      allowedMentions: { users: winners },
    }).catch(() => null);
  }
  return updated;
}

function schedule(client, giveaway) {
  if (!giveaway || giveaway.status !== "active") return;
  const existing = TIMERS.get(giveaway.id);
  if (existing) clearTimeout(existing);

  const remaining = giveaway.endsAt - Date.now();
  if (remaining <= 0) {
    endGiveaway(client, giveaway.id).catch(error => logError("giveaway/auto-end", error));
    return;
  }
  const delay = Math.min(remaining + 500, MAX_TIMEOUT);
  const timer = setTimeout(() => {
    TIMERS.delete(giveaway.id);
    const current = store.giveawayById(giveaway.id);
    if (!current || current.status !== "active") return;
    if (current.endsAt > Date.now()) {
      schedule(client, current);
      return;
    }
    endGiveaway(client, current.id).catch(error => logError("giveaway/auto-end", error));
  }, delay);
  if (typeof timer.unref === "function") timer.unref();
  TIMERS.set(giveaway.id, timer);
}

async function create(client, { guildId, channel, hostId, prize, description, winnersCount, durationMs, requirements }) {
  const id = store.nextGiveawayId();
  const giveaway = {
    id,
    guildId,
    channelId: channel.id,
    messageId: null,
    hostId,
    prize,
    description: description || "",
    winnersCount,
    endsAt: Date.now() + durationMs,
    createdAt: Date.now(),
    status: "active",
    entrants: [],
    winners: [],
    requirements: requirements || {},
  };
  store.addGiveaway(giveaway);
  const card = giveawayCard(giveaway);
  const message = await channel.send(card);
  giveaway.messageId = message.id;
  store.save();
  schedule(client, giveaway);
  return giveaway;
}

function restore(client) {
  const active = store.activeGiveaways();
  for (const giveaway of active) schedule(client, giveaway);
  if (active.length) console.log(`[giveaway] Restored ${active.length} active giveaway(s).`);
  return active.length;
}

async function handleButton(interaction) {
  const action = interaction.customId.split(":")[2];
  if (action === "enter") return enter(interaction);
  if (action === "leave") return leave(interaction);
  if (action === "count") return count(interaction);
  return undefined;
}

module.exports = {
  parseDuration,
  formatDuration,
  giveawayCard,
  create,
  endGiveaway,
  reroll,
  schedule,
  restore,
  refreshMessage,
  handleButton,
};
