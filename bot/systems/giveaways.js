"use strict";

/*
 * Giveaway engine.
 *
 * Public behaviour is fully automated: a branded Components V2 panel with
 * Join / Leave / Requirements, a live entry count, and an automatic winner
 * announcement when the timer ends. Winners picked in the builder are stored
 * privately and are treated exactly like a normal draw outcome in public.
 */

const { ButtonStyle, MessageFlags } = require("discord.js");
const db = require("../db");
const { getSetting, setSetting } = require("../config");
const {
  COLORS,
  EMOJI,
  brandEmbed,
  button,
  giveawayAnnouncement,
  giveawayEmbed,
  giveawayRequirementLines,
  giveawayRequirementsEmbed,
  noticePayload,
  respondError,
  respondSuccess,
  row,
} = require("../ui");
const { isStaff } = require("../permissions");
const { generalLog, logError } = require("../logging");
const activity = require("./activity");
const roblox = require("../roblox");

const MAX_TIMER_DELAY = 2_147_000_000;
const timers = new Map();
const refreshTimers = new Map();

function parsePreset(giveaway) {
  try {
    const parsed = giveaway?.preselected_winners ? JSON.parse(giveaway.preselected_winners) : [];
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter(id => typeof id === "string"))];
  } catch {
    return [];
  }
}

function parseWinners(giveaway) {
  try {
    const parsed = giveaway?.winners ? JSON.parse(giveaway.winners) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(id => typeof id === "string");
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

async function fetchChannel(client, channelId) {
  return client.channels.fetch(channelId).catch(() => null);
}

async function refreshMessage(client, giveawayId) {
  const pending = refreshTimers.get(giveawayId);
  if (pending) {
    clearTimeout(pending);
    refreshTimers.delete(giveawayId);
  }

  const giveaway = db.giveaways.byId(giveawayId);
  if (!giveaway || !giveaway.message_id) return;
  const channel = await fetchChannel(client, giveaway.channel_id);
  if (!channel || !channel.isTextBased()) return;
  const message = await channel.messages.fetch(giveaway.message_id).catch(() => null);
  if (!message) return;
  const payload = giveawayEmbed(giveaway, db.giveaways.entryCount(giveaway.id), { editing: true });
  try {
    await message.edit(payload);
  } catch (error) {
    // Discord cannot convert an existing Components V2 message into a legacy embed.
    // Replace the panel so older messages pick up the new simple-embed layout.
    if (error?.code === 50035 && /COMPONENTS_V2/i.test(error.message || "")) {
      await message.delete().catch(() => null);
      const sent = await channel
        .send(giveawayEmbed(giveaway, db.giveaways.entryCount(giveaway.id)))
        .catch(sendError => {
          logError("giveaways/refresh-message-repost", sendError);
          return null;
        });
      if (sent) db.giveaways.setMessage(giveaway.id, sent.id);
      return;
    }
    logError("giveaways/refresh-message", error);
  }
}

function scheduleRefresh(client, giveawayId, delay = 1_000) {
  const pending = refreshTimers.get(giveawayId);
  if (pending) clearTimeout(pending);
  const timer = setTimeout(() => {
    refreshTimers.delete(giveawayId);
    refreshMessage(client, giveawayId).catch(error => logError("giveaways/refresh-message", error));
  }, delay);
  refreshTimers.set(giveawayId, timer);
}

function winnerText(giveaway, winners) {
  return winners.length
    ? `Congratulations ${winners.map(id => `<@${id}>`).join(", ")}! You won **${giveaway.prize}**.`
    : `No valid entries were recorded for **${giveaway.prize}**.`;
}

async function announceWinners(client, giveaway, winners, { reroll = false } = {}) {
  const channel = await fetchChannel(client, giveaway.channel_id);
  if (!channel || !channel.isTextBased()) {
    logError(
      "giveaways/announce",
      new Error(`Giveaway #${giveaway.id} channel ${giveaway.channel_id} is unavailable.`)
    );
    return;
  }

  await channel
    .send(
      giveawayAnnouncement(giveaway, winners, {
        reroll,
        entryCount: db.giveaways.entryCount(giveaway.id),
      })
    )
    .catch(error => logError("giveaways/announcement", error));
}

async function drawGiveaway(client, giveawayId) {
  const giveaway = db.giveaways.byId(giveawayId);
  if (!giveaway || giveaway.status !== "active") return null;

  clearTimer(giveaway.id);

  const entries = db.giveaways.entries(giveaway.id);
  const preset = parsePreset(giveaway).slice(0, giveaway.winners_count);

  const winners = [...preset];
  if (winners.length < giveaway.winners_count) {
    winners.push(
      ...pickWinners(
        entries.filter(id => !winners.includes(id)),
        giveaway.winners_count - winners.length
      )
    );
  }

  db.giveaways.finish(giveaway.id, winners);
  const updated = db.giveaways.byId(giveaway.id);
  await refreshMessage(client, giveaway.id);
  await announceWinners(client, updated, winners);

  const guild = client.guilds.cache.get(giveaway.guild_id);
  if (guild) {
    await generalLog(
      guild,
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
  }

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
      await refreshMessage(client, giveaway.id);
      scheduleGiveaway(client, giveaway);
    }
  }
  if (active.length) {
    console.log(`[giveaways] Restored ${active.length} active giveaway(s).`);
  }
}

async function validateRequirementConfig(interaction, draft) {
  const guild = interaction.guild;

  if (draft.requireVerified) {
    let roleId = getSetting("verified_role", process.env.DISCORD_VERIFIED_ROLE_ID || "");
    if (!roleId) {
      const fallback = guild.roles.cache.find(role => /^verified$/i.test(role.name.trim()));
      if (fallback) {
        roleId = fallback.id;
        try {
          setSetting("verified_role", roleId);
        } catch {
          /* non-fatal */
        }
      }
    }
    // A missing verified role is not fatal — the giveaway can still run and the
    // entry check will simply skip verification when no role is configured.
    if (roleId) {
      const role = guild.roles.cache.get(roleId) || (await guild.roles.fetch(roleId).catch(() => null));
      if (!role) {
        console.log("[giveaways] Configured verified role no longer exists; skipping verification.");
      }
    } else {
      console.log("[giveaways] Verified role not configured; proceeding without verification.");
    }
  }

  if (draft.requireMessages > 0) {
    const channel = activity.resolveGeneralChannel(guild);
    if (!channel) {
      await respondError(
        interaction,
        "I cannot find a general chat channel, so the message requirement cannot be checked yet. Set the activity channel in the bot settings first."
      );
      return false;
    }
  }

  if (draft.requireRobloxGroup && !roblox.dockConfigured()) {
    await respondError(
      interaction,
      "Roblox group checks need `DOCK_API_KEY` and `DOCK_PID` in the bot environment. Add them first, or remove the Roblox requirement."
    );
    return false;
  }

  return true;
}

async function createFromBuilder(interaction, draft) {
  const guild = interaction.guild;
  const channel =
    guild.channels.cache.get(draft.channelId) ||
    (await guild.channels.fetch(draft.channelId).catch(() => null));
  if (!channel || !channel.isTextBased() || channel.isVoiceBased()) {
    await respondError(interaction, "That channel is no longer available. Start the builder again.");
    return false;
  }

  const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  const permissions = me ? channel.permissionsFor(me) : null;
  if (
    !permissions?.has("ViewChannel") ||
    !permissions?.has("SendMessages") ||
    !permissions?.has("EmbedLinks")
  ) {
    await respondError(
      interaction,
      `I cannot post in <#${channel.id}>. Check my **View Channel**, **Send Messages** and **Embed Links** permissions.`
    );
    return false;
  }

  if (!(await validateRequirementConfig(interaction, draft))) return false;

  const preset = [...new Set(Array.isArray(draft.preselectedWinners) ? draft.preselectedWinners : [])]
    .filter(id => typeof id === "string")
    .slice(0, draft.winners);

  let giveaway;
  try {
    giveaway = db.giveaways.create({
      guildId: interaction.guildId,
      channelId: channel.id,
      prize: draft.prize,
      winnersCount: draft.winners,
      requiredRole: null,
      hostId: interaction.user.id,
      endsAt: Date.now() + draft.duration,
      robuxAmount: draft.robux || null,
      bannerUrl: draft.bannerUrl || draft.banner || null,
      footer: draft.footer || null,
      winnerMode: preset.length ? "preset" : "random",
      requireVerified: draft.requireVerified,
      requireMessages: draft.requireMessages,
      requireRobloxGroup: draft.requireRobloxGroup,
      preselectedWinners: preset,
    });
  } catch (error) {
    logError("giveaways/builder-create", error);
    await respondError(interaction, "The giveaway could not be saved. Please try again.");
    return false;
  }

  let message;
  try {
    message = await channel.send(
      giveawayEmbed(db.giveaways.byId(giveaway.id), db.giveaways.entryCount(giveaway.id))
    );
  } catch (error) {
    logError("giveaways/builder-post", error);
    db.giveaways.remove(giveaway.id);
    await respondError(interaction, "The giveaway message could not be posted. Check my channel permissions.");
    return false;
  }

  db.giveaways.setMessage(giveaway.id, message.id);
  scheduleGiveaway(interaction.client, db.giveaways.byId(giveaway.id));

  await generalLog(
    guild,
    brandEmbed({
      title: "Giveaway Created",
      description: `**${giveaway.prize}** was posted in <#${channel.id}>.`,
      fields: [
        { name: "Host", value: `<@${interaction.user.id}>`, inline: true },
        { name: "Winners", value: String(giveaway.winners_count), inline: true },
        { name: "Ends", value: `<t:${Math.floor(giveaway.ends_at / 1000)}:f>`, inline: true },
        {
          name: "Requirements",
          value: (() => {
            const req = giveawayRequirementLines(giveaway);
            return req.length ? req.map(line => `• ${line}`).join("\n") : "Everyone can enter";
          })(),
          inline: false,
        },
      ],
      color: COLORS.deepGreen,
    })
  ).catch(error => logError("giveaways/audit", error));

  await respondSuccess(
    interaction,
    `Giveaway **#${giveaway.id}** posted in <#${channel.id}>.\n[Open the giveaway](${message.url})`
  );
  return true;
}

async function endGiveaway(interaction, id) {
  const giveaway = db.giveaways.byId(id);
  if (!giveaway || giveaway.guild_id !== interaction.guildId) {
    return respondError(interaction, `No giveaway with ID **${id}** was found.`);
  }
  if (giveaway.status !== "active") {
    return respondError(interaction, "That giveaway has already ended. Use **Reroll** to draw new winners.");
  }

  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  }

  const winners = await drawGiveaway(interaction.client, giveaway.id);
  if (winners === null) {
    return respondError(interaction, "The giveaway could not be ended. It may have just finished.");
  }

  return respondSuccess(
    interaction,
    winners.length
      ? `Giveaway ended. Winner(s): ${winners.map(userId => `<@${userId}>`).join(", ")}.`
      : "Giveaway ended. There were no entries."
  );
}

async function endFromCommand(interaction, id) {
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "Only staff can end giveaways.");
  }
  return endGiveaway(interaction, id);
}

async function performReroll(client, giveaway) {
  const entries = db.giveaways.entries(giveaway.id);
  if (!entries.length) return null;

  const previous = parseWinners(giveaway);
  const winners = pickWinners(entries, giveaway.winners_count, previous);
  db.giveaways.finish(giveaway.id, winners);
  const updated = db.giveaways.byId(giveaway.id);

  await refreshMessage(client, giveaway.id);
  await announceWinners(client, updated, winners, { reroll: true });
  return winners;
}

async function rerollGiveaway(interaction, id) {
  const giveaway = db.giveaways.byId(id);
  if (!giveaway || giveaway.guild_id !== interaction.guildId) {
    return respondError(interaction, `No giveaway with ID **${id}** was found.`);
  }
  if (giveaway.status !== "ended") {
    return respondError(interaction, "That giveaway is still running. End it before rerolling.");
  }

  if (!db.giveaways.entries(giveaway.id).length) {
    return respondError(interaction, "There are no entries to reroll from.");
  }

  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  }

  const winners = await performReroll(interaction.client, giveaway);
  if (winners === null) return respondError(interaction, "There are no entries to reroll from.");

  return respondSuccess(
    interaction,
    `Giveaway rerolled. New winner(s): ${winners.map(userId => `<@${userId}>`).join(", ")}.`
  );
}

async function rerollFromCommand(interaction, id) {
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "Only staff can reroll giveaways.");
  }
  return rerollGiveaway(interaction, id);
}

async function handleEnter(interaction) {
  const id = Number.parseInt(interaction.customId.split(":")[2], 10);
  const giveaway = db.giveaways.byId(id);

  if (!giveaway || giveaway.guild_id !== interaction.guildId || giveaway.status !== "active") {
    return respondError(interaction, "This giveaway has ended.");
  }
  if (giveaway.ends_at <= Date.now()) {
    return respondError(interaction, "This giveaway has just ended.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    if (db.giveaways.hasEntry(giveaway.id, interaction.user.id)) {
      return interaction.editReply(
        noticePayload("Already Entered", `You are already entered in **${giveaway.prize}**.`, {
          color: COLORS.deepGreen,
          buttons: [
            button(`giveaway:leave:${giveaway.id}`, "Leave Giveaway", ButtonStyle.Danger, {
              emoji: EMOJI.cross,
            }),
          ],
          ephemeral: true,
        })
      );
    }

    if (giveaway.required_role && !interaction.member.roles.cache.has(giveaway.required_role)) {
      return respondError(interaction, `You need the <@&${giveaway.required_role}> role to enter this giveaway.`);
    }

    if (giveaway.require_verified) {
      let roleId = getSetting("verified_role", process.env.DISCORD_VERIFIED_ROLE_ID || "");
      if (!roleId) {
        const fallback = interaction.guild.roles.cache.find(role => /^verified$/i.test(role.name.trim()));
        if (fallback) {
          roleId = fallback.id;
          try {
            setSetting("verified_role", roleId);
          } catch {
            /* non-fatal */
          }
        }
      }
      if (roleId && !interaction.member.roles.cache.has(roleId)) {
        return respondError(interaction, "You need to be **verified** before entering this giveaway.");
      }
    }

    if (Number(giveaway.require_messages) > 0) {
      const result = activity.countFor(interaction.guild, interaction.user.id);
      if (!result) {
        return respondError(
          interaction,
          "I cannot check general chat activity right now. Please ask a staff member to set the activity channel."
        );
      }
      if (result.count < Number(giveaway.require_messages)) {
        const needed = Number(giveaway.require_messages) - result.count;
        return respondError(
          interaction,
          `You need **${needed}** more message(s) in <#${result.channel.id}> to enter. You have **${result.count}** so far.`
        );
      }
    }

    if (giveaway.require_roblox_group) {
      const check = await roblox.checkMembership(interaction.user.id, interaction.guildId);
      if (check.reason === "unconfigured") {
        return respondError(
          interaction,
          "Roblox group checks are not available right now. Please ask a staff member to configure them."
        );
      }
      if (check.reason === "unlinked") {
        return respondError(
          interaction,
          `I could not find a linked Roblox account. Verify with Dock first, then try again.\n${roblox.groupUrl()}`
        );
      }
      if (!check.ok) {
        return respondError(
          interaction,
          `You need to join the Verdant Customs Roblox group before entering.\n${roblox.groupUrl()}`
        );
      }
    }

    if (!db.giveaways.addEntry(giveaway.id, interaction.user.id)) {
      return respondError(interaction, "You are already entered in this giveaway.");
    }

    await interaction.editReply(
      noticePayload("You Are Entered", `Good luck! You are now entered in **${giveaway.prize}**.`, {
        color: COLORS.brightGreen,
        ephemeral: true,
      })
    );

    scheduleRefresh(interaction.client, giveaway.id);
  } catch (error) {
    logError("giveaways/enter", error);
    await respondError(interaction, "Something went wrong while checking your entry. Please try again.");
  }
}

async function handleLeave(interaction) {
  const id = Number.parseInt(interaction.customId.split(":")[2], 10);
  const giveaway = db.giveaways.byId(id);
  if (!giveaway || giveaway.guild_id !== interaction.guildId || giveaway.status !== "active") {
    return respondError(interaction, "That giveaway is not active anymore.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (!db.giveaways.removeEntry(giveaway.id, interaction.user.id)) {
    return respondError(interaction, "You are not entered in this giveaway.");
  }

  scheduleRefresh(interaction.client, giveaway.id);

  return interaction.editReply(
    noticePayload(
      "Entry Removed",
      `You left **${giveaway.prize}**. You can join again while entries are open.`,
      { color: COLORS.deepGreen, ephemeral: true }
    )
  );
}

async function handleRequirementsButton(interaction) {
  const id = Number.parseInt(interaction.customId.split(":")[2], 10);
  const giveaway = db.giveaways.byId(id);
  if (!giveaway || giveaway.guild_id !== interaction.guildId) {
    return respondError(interaction, "That giveaway no longer exists.");
  }
  return interaction.reply({
    ...giveawayRequirementsEmbed(giveaway),
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
  });
}

async function handleButton(interaction) {
  const action = interaction.customId.split(":")[1];
  if (action === "enter") return handleEnter(interaction);
  if (action === "leave") return handleLeave(interaction);
  if (action === "requirements") return handleRequirementsButton(interaction);
  return undefined;
}

module.exports = {
  restore,
  createFromBuilder,
  validateRequirementConfig,
  endFromCommand,
  rerollFromCommand,
  endGiveaway,
  rerollGiveaway,
  drawGiveaway,
  performReroll,
  scheduleGiveaway,
  refreshMessage,
  handleButton,
};
