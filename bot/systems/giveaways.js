"use strict";

const {
  ActionRowBuilder,
  ButtonStyle,
  MessageFlags,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} = require("discord.js");
const db = require("../db");
const { getSetting } = require("../config");
const {
  COLORS,
  brandEmbed,
  button,
  formatDuration,
  giveawayEmbed,
  giveawayRequirementsEmbed,
  parseDuration,
  respondError,
  respondSuccess,
  row,
} = require("../ui");
const { isExecutive, isStaff } = require("../permissions");
const { generalLog, logError } = require("../logging");
const activity = require("./activity");
const roblox = require("../roblox");

const MAX_TIMER_DELAY = 2_147_000_000;
const PICK_PAGE_SIZE = 25;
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

async function fetchChannel(client, channelId) {
  return client.channels.fetch(channelId).catch(() => null);
}

async function refreshMessage(client, giveawayId) {
  const giveaway = db.giveaways.byId(giveawayId);
  if (!giveaway || !giveaway.message_id) return;
  const channel = await fetchChannel(client, giveaway.channel_id);
  if (!channel || !channel.isTextBased()) return;
  const message = await channel.messages.fetch(giveaway.message_id).catch(() => null);
  if (!message) return;
  await message
    .edit(giveawayEmbed(giveaway, db.giveaways.entryCount(giveaway.id)))
    .catch(error => logError("giveaways/refresh-message", error));
}

function winnerText(giveaway, winners) {
  return winners.length
    ? `Congratulations ${winners.map(id => `<@${id}>`).join(", ")}! You won **${giveaway.prize}**.`
    : `No one entered **${giveaway.prize}**, so there is no winner this time.`;
}

async function announceWinners(client, giveaway, winners, { reroll = false, manual = false } = {}) {
  const channel = await fetchChannel(client, giveaway.channel_id);
  if (!channel || !channel.isTextBased()) {
    logError(
      "giveaways/announce",
      new Error(`Giveaway #${giveaway.id} channel ${giveaway.channel_id} is unavailable.`)
    );
    return;
  }

  const text = winnerText(giveaway, winners);
  const fields = [
    { name: "Hosted by", value: `<@${giveaway.host_id || "0"}>`, inline: true },
    { name: "Entries", value: String(db.giveaways.entryCount(giveaway.id)), inline: true },
  ];
  if (giveaway.robux_amount) {
    fields.push({ name: "Robux value", value: String(giveaway.robux_amount), inline: true });
  }
  if (manual) {
    fields.push({ name: "Winner selection", value: "Chosen by the host from real entries", inline: false });
  }

  await channel
    .send({
      embeds: [
        brandEmbed({
          title: reroll ? "Giveaway Rerolled" : manual ? "Winners Chosen" : "Giveaway Ended",
          description: [`**Prize:** ${giveaway.prize}`, "", text].join("\n"),
          fields,
          color: COLORS.brightGreen,
        }),
      ],
      allowedMentions: { users: winners, parse: [] },
    })
    .catch(error => logError("giveaways/announcement", error));
}

function manualPickPayload(giveaway, entries, page, guild) {
  const pages = Math.max(1, Math.ceil(entries.length / PICK_PAGE_SIZE));
  const safePage = Math.min(Math.max(0, Number(page) || 0), pages - 1);
  const slice = entries.slice(safePage * PICK_PAGE_SIZE, safePage * PICK_PAGE_SIZE + PICK_PAGE_SIZE);

  const options = slice.map(id => {
    const member = guild?.members?.cache?.get(id);
    const name = member?.user?.username || `User ${id}`;
    return new StringSelectMenuOptionBuilder()
      .setLabel(name.slice(0, 100))
      .setDescription(`User ID ${id}`)
      .setValue(id);
  });

  const select = new StringSelectMenuBuilder()
    .setCustomId(`giveaway:pick:${giveaway.id}:${safePage}`)
    .setPlaceholder("Choose winner(s) from the real entries")
    .setMinValues(1)
    .setMaxValues(Math.min(Math.max(1, giveaway.winners_count), options.length))
    .addOptions(options);

  const components = [new ActionRowBuilder().addComponents(select)];
  if (pages > 1) {
    components.push(
      row(
        button(`giveaway:pickpage:${giveaway.id}:${safePage - 1}`, "Previous", ButtonStyle.Secondary, {
          disabled: safePage <= 0,
          emoji: "◀️",
        }),
        button(`giveaway:pickpage:${giveaway.id}:${safePage + 1}`, "Next", ButtonStyle.Secondary, {
          disabled: safePage >= pages - 1,
          emoji: "▶️",
        })
      )
    );
  }
  components.push(
    row(
      button(`giveaway:pickrandom:${giveaway.id}`, "Draw Randomly Instead", ButtonStyle.Secondary, {
        emoji: "🎲",
      })
    )
  );

  return {
    embeds: [
      brandEmbed({
        title: `Choose Winner(s) · ${giveaway.prize}`,
        description: [
          `Entries are closed with **${entries.length}** real entrant(s).`,
          `Choose up to **${giveaway.winners_count}** winner(s) below.`,
          "",
          pages > 1 ? `Page **${safePage + 1} / ${pages}**` : "All entries are shown below.",
        ].join("\n"),
        color: COLORS.deepGreen,
      }),
    ],
    components,
  };
}

async function announceManualPick(client, giveaway) {
  const channel = await fetchChannel(client, giveaway.channel_id);
  if (!channel || !channel.isTextBased()) {
    logError(
      "giveaways/manual-channel",
      new Error(`Giveaway #${giveaway.id} channel ${giveaway.channel_id} is unavailable.`)
    );
    return;
  }

  const entries = db.giveaways.entries(giveaway.id);
  if (!entries.length) {
    db.giveaways.finish(giveaway.id, []);
    await refreshMessage(client, giveaway.id);
    await announceWinners(client, db.giveaways.byId(giveaway.id), []);
    return;
  }

  await channel
    .send({
      content: `<@${giveaway.host_id}> entries are closed — choose the winner(s) from the real entries below.`,
      allowedMentions: { users: [giveaway.host_id], parse: [] },
      ...manualPickPayload(giveaway, entries, 0, channel.guild),
    })
    .catch(error => logError("giveaways/manual-pick", error));
}

async function drawGiveaway(client, giveawayId) {
  const giveaway = db.giveaways.byId(giveawayId);
  if (!giveaway || giveaway.status !== "active") return null;

  const entries = db.giveaways.entries(giveaway.id);

  if (giveaway.winner_mode === "manual") {
    clearTimer(giveaway.id);
    db.giveaways.setStatus(giveaway.id, "awaiting");
    const updated = db.giveaways.byId(giveaway.id);
    await refreshMessage(client, giveaway.id);
    await announceManualPick(client, updated);
    return [];
  }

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

async function validateRequirementConfig(interaction, draft) {
  const guild = interaction.guild;

  if (draft.requireVerified) {
    const roleId = getSetting("verified_role", process.env.DISCORD_VERIFIED_ROLE_ID || "");
    if (!roleId) {
      await respondError(
        interaction,
        "The verified role is not configured. Set it with `/setup` or remove the verified requirement."
      );
      return false;
    }
    const role = guild.roles.cache.get(roleId) || (await guild.roles.fetch(roleId).catch(() => null));
    if (!role) {
      await respondError(
        interaction,
        "The configured verified role no longer exists. Fix the role setting or remove the requirement."
      );
      return false;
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
      bannerUrl: draft.banner || null,
      footer: draft.footer || null,
      requirements: null,
      winnerMode: draft.winnerMode,
      requireVerified: draft.requireVerified,
      requireMessages: draft.requireMessages,
      requireRobloxGroup: draft.requireRobloxGroup,
    });
  } catch (error) {
    logError("giveaways/builder-create", error);
    await respondError(interaction, "The giveaway could not be saved. Please try again.");
    return false;
  }

  let message;
  try {
    message = await channel.send(giveawayEmbed(giveaway, 0));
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
          name: "Winner mode",
          value: giveaway.winner_mode === "manual" ? "Host picks from real entries" : "Random draw",
          inline: true,
        },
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
  if (giveaway.winner_mode === "manual") {
    return respondSuccess(
      interaction,
      "Entries are closed. The host can choose the winners from the picker posted in the giveaway channel."
    );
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
  const winners =
    giveaway.winner_mode === "manual"
      ? pickWinners(entries, giveaway.winners_count, previous)
      : pickWinners(entries, giveaway.winners_count, previous);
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

  if (!giveaway || giveaway.guild_id !== interaction.guildId || giveaway.status !== "active") {
    return respondError(interaction, "This giveaway has ended.");
  }
  if (giveaway.ends_at <= Date.now()) {
    return respondError(interaction, "This giveaway has just ended.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    if (giveaway.required_role && !interaction.member.roles.cache.has(giveaway.required_role)) {
      return respondError(interaction, `You need the <@&${giveaway.required_role}> role to enter this giveaway.`);
    }

    if (giveaway.require_verified) {
      const roleId = getSetting("verified_role", process.env.DISCORD_VERIFIED_ROLE_ID || "");
      if (!roleId) {
        return respondError(interaction, "Verification is not configured right now. Please ask a staff member.");
      }
      if (!interaction.member.roles.cache.has(roleId)) {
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
      return respondError(interaction, "You have already entered this giveaway.");
    }

    await interaction.editReply({
      embeds: [
        brandEmbed({
          title: "You Are Entered",
          description: [
            `Good luck! You are now entered in **${giveaway.prize}**.`,
            giveaway.winner_mode === "manual"
              ? "The host will choose the winner from the real entries after it ends."
              : "",
          ]
            .filter(Boolean)
            .join("\n"),
          color: COLORS.brightGreen,
        }),
      ],
    });

    await refreshMessage(interaction.client, giveaway.id);
  } catch (error) {
    logError("giveaways/enter", error);
    await respondError(interaction, "Something went wrong while checking your entry. Please try again.");
  }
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

async function handlePickPage(interaction) {
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can choose giveaway winners.");
  }
  const [, , idText, pageText] = interaction.customId.split(":");
  const giveaway = db.giveaways.byId(Number.parseInt(idText, 10));
  if (!giveaway || giveaway.status !== "awaiting") {
    return respondError(interaction, "That giveaway is not waiting for a winner.");
  }
  const entries = db.giveaways.entries(giveaway.id);
  return interaction.update(manualPickPayload(giveaway, entries, Number.parseInt(pageText, 10), interaction.guild));
}

async function finishManual(client, giveaway, winners, interaction) {
  await interaction.deferUpdate();
  db.giveaways.finish(giveaway.id, winners);
  const updated = db.giveaways.byId(giveaway.id);
  await refreshMessage(client, giveaway.id);
  await announceWinners(client, updated, winners, { manual: true });
  await interaction.editReply({
    embeds: [
      brandEmbed({
        title: "Winners Chosen",
        description: winners.length
          ? winners.map(id => `<@${id}>`).join(", ")
          : "No winner was chosen.",
        color: COLORS.brightGreen,
      }),
    ],
    components: [],
  });
}

async function handleManualSelect(interaction) {
  const [, , idText] = interaction.customId.split(":");
  const giveaway = db.giveaways.byId(Number.parseInt(idText, 10));
  if (!giveaway || giveaway.status !== "awaiting") {
    return respondError(interaction, "That giveaway is not waiting for a winner.");
  }
  if (interaction.user.id !== giveaway.host_id && !isExecutive(interaction.member)) {
    return respondError(interaction, "Only the host or an executive can choose the winner.");
  }

  const entries = new Set(db.giveaways.entries(giveaway.id));
  const winners = interaction.values.filter(id => entries.has(id)).slice(0, giveaway.winners_count);
  if (!winners.length) {
    return respondError(interaction, "Choose at least one real entry.");
  }

  await finishManual(interaction.client, giveaway, winners, interaction);
}

async function handlePickRandom(interaction) {
  const id = Number.parseInt(interaction.customId.split(":")[2], 10);
  const giveaway = db.giveaways.byId(id);
  if (!giveaway || giveaway.status !== "awaiting") {
    return respondError(interaction, "That giveaway is not waiting for a winner.");
  }
  if (interaction.user.id !== giveaway.host_id && !isExecutive(interaction.member)) {
    return respondError(interaction, "Only the host or an executive can draw the winner.");
  }

  const entries = db.giveaways.entries(giveaway.id);
  const winners = pickWinners(entries, giveaway.winners_count);
  await finishManual(interaction.client, giveaway, winners, interaction);
}

async function handleButton(interaction) {
  const action = interaction.customId.split(":")[1];
  if (action === "enter") return handleEnter(interaction);
  if (action === "requirements") return handleRequirementsButton(interaction);
  if (action === "pickpage") return handlePickPage(interaction);
  if (action === "pickrandom") return handlePickRandom(interaction);
  return undefined;
}

async function handleSelect(interaction) {
  if (interaction.customId.startsWith("giveaway:pick:")) return handleManualSelect(interaction);
  return undefined;
}

module.exports = {
  restore,
  startFromCommand,
  endFromCommand,
  rerollFromCommand,
  createFromBuilder,
  handleButton,
  handleSelect,
};
