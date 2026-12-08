"use strict";

/*
 * Giveaway builder.
 * 
 * `/giveaway panel` posts a public Components V2 panel. The panel opens a modal
 * (prize / winners / banner / Robux), then an ephemeral preview where staff can
 * pick the channel, duration, requirements and the private winner list. The
 * winners picked here are never shown in the public giveaway message — they are
 * only revealed when the giveaway ends.
 */
 
const {
  ButtonStyle,
  ContainerBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
} = require("discord.js");
 
const db = require("../db");
const { brandFooter } = require("../config");
const { logError } = require("../logging");
const { isExecutive } = require("../permissions");
const {
  COLORS,
  EMOJI,
  brandEmbed,
  button,
  divider,
  giveawayEmbed,
  noticePayload,
  respondError,
  row,
  text,
  v2,
  v2Ephemeral,
} = require("../ui");
const giveaways = require("./giveaways");
 
const DAY = 24 * 60 * 60 * 1000;
const MAX_DURATION = 365 * DAY;
 
const DURATION_OPTIONS = [
  { label: "1 day", value: DAY },
  { label: "3 days", value: 3 * DAY },
  { label: "1 week", value: 7 * DAY },
  { label: "2 weeks", value: 14 * DAY },
  { label: "1 month", value: 30 * DAY },
  { label: "3 months", value: 90 * DAY },
  { label: "6 months", value: 180 * DAY },
  { label: "1 year", value: 365 * DAY },
];
 
const drafts = new Map();
 
/* ─────────────────────────────── helpers ─────────────────────────────── */
 
function getDraft(userId) {
  return drafts.get(userId) || null;
}
 
function saveDraft(userId, draft) {
  drafts.set(userId, draft);
}
 
function clearDraft(userId) {
  drafts.delete(userId);
}
 
function formatDuration(ms) {
  if (!ms || ms <= 0) return "not set";
  const totalSeconds = Math.floor(ms / 1000);
  const months = Math.floor(totalSeconds / (30 * 24 * 60 * 60));
  const days = Math.floor((totalSeconds % (30 * 24 * 60 * 60)) / (24 * 60 * 60));
  const hours = Math.floor((totalSeconds % (24 * 60 * 60)) / (60 * 60));
  const minutes = Math.floor((totalSeconds % (60 * 60)) / 60);
 
  const parts = [];
  if (months > 0) parts.push(`${months} month${months === 1 ? "" : "s"}`);
  if (days > 0) parts.push(`${days} day${days === 1 ? "" : "s"}`);
  if (hours > 0) parts.push(`${hours} hour${hours === 1 ? "" : "s"}`);
  if (minutes > 0) parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
  return parts.length ? parts.join(" ") : "less than a minute";
}
 
function requirementSummary(draft) {
  const parts = [];
  if (draft.requireVerified) parts.push("verified");
  if (draft.requireMessages > 0) parts.push(`${draft.requireMessages}+ messages`);
  if (draft.requireRobloxGroup) parts.push("Roblox group");
  return parts.length ? parts.join(" · ") : "none";
}

/*
 * The modal takes a channel as free text, so accept every shape a person is
 * likely to paste: a <#mention>, a raw snowflake, "#channel-name" or "channel
 * name". Returns a channel from cache, or null when it cannot be resolved.
 */
function findChannelFromInput(guild, input) {
  if (!guild || !input) return null;
  const trimmed = String(input).trim();
  if (!trimmed) return null;

  const mention = /^<#(\d{17,20})>$/.exec(trimmed);
  const rawId = mention ? mention[1] : /^\d{17,20}$/.test(trimmed) ? trimmed : null;
  if (rawId) return guild.channels.cache.get(rawId) || null;

  // Servers decorate channel names ("🎁┃giveaways"), so compare on the plain
  // letters/digits a person would type instead of the raw display name.
  const plain = value => String(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const wanted = plain(trimmed.replace(/^#/, ""));
  if (!wanted) return null;

  const textChannels = [...guild.channels.cache.values()].filter(channel => isTextChannel(channel));
  return (
    textChannels.find(channel => plain(channel.name) === wanted) ||
    textChannels.find(channel => plain(channel.name).includes(wanted)) ||
    null
  );
}

function isTextChannel(channel) {
  return Boolean(
    channel &&
      channel.isTextBased &&
      channel.isTextBased() &&
      !(channel.isVoiceBased && channel.isVoiceBased())
  );
}
 
/* ─────────────────────────────── panel ─────────────────────────────── */
 
async function postPanel(interaction) {
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can post the giveaway panel.");
  }
 
  const container = new ContainerBuilder().setAccentColor(COLORS.brightGreen);
  container.addTextDisplayComponents(
    text(`${EMOJI.chevronLeft} **VERDANT • GIVEAWAYS** ${EMOJI.chevronRight}`)
  );
  container.addTextDisplayComponents(text(`## ${EMOJI.giveaway} Giveaway Panel`));
  container.addTextDisplayComponents(
    text(
      "Create a fully automated giveaway with a live entry count, requirements and an automatic winner announcement."
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      `${EMOJI.gift} **Create Giveaway** — prize, winners, banner, duration and channel.\n` +
        `${EMOJI.clipboard} **Manage Giveaways** — end or reroll a running giveaway.`
    )
  );
  container.addActionRowComponents(
    row(
      button("giveaway:panel:create", "Create Giveaway", ButtonStyle.Success, { emoji: EMOJI.gift }),
      button("giveaway:manage:list", "Manage Giveaways", ButtonStyle.Secondary, {
        emoji: EMOJI.clipboard,
      })
    )
  );
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));

  // Acknowledge first so the panel can never miss Discord's 3s window, even if
  // the process is busy when the command arrives.
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply();
  }
  return interaction.editReply(v2(container));
}
 
/* ─────────────────────────────── create ─────────────────────────────── */
 
async function handleCreate(interaction) {
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can use the giveaway builder.");
  }

  const modal = new ModalBuilder().setCustomId("giveaway:build:modal").setTitle("Create Giveaway");

  const field = (customId, label, placeholder, maxLength, required) =>
    new TextInputBuilder()
      .setCustomId(customId)
      .setLabel(label)
      .setStyle(TextInputStyle.Short)
      .setPlaceholder(placeholder)
      .setMaxLength(maxLength)
      .setRequired(required);

  modal.addComponents(
    row(field("prize", "Prize", "e.g. 5x Clothing Course", 200, true)),
    row(field("winners", "Number of winners", "1", 2, true)),
    row(field("banner", "Banner image URL (optional)", "https://…", 400, false)),
    row(field("robux", "Robux value (optional)", "e.g. 10000", 12, false)),
    row(field("channel", "Channel", "#giveaways", 100, true))
  );

  try {
    return await interaction.showModal(modal);
  } catch (error) {
    logError("giveaways/builder-modal", error);
    return respondError(interaction, "I couldn't open the giveaway builder. Please try again.");
  }
}
 
async function handleModalSubmit(interaction) {
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can use the giveaway builder.");
  }
 
  const prize = interaction.fields.getTextInputValue("prize").trim();
  const winnersInput = interaction.fields.getTextInputValue("winners").trim();
  const bannerInput = interaction.fields.getTextInputValue("banner").trim();
  const robuxInput = interaction.fields.getTextInputValue("robux").trim();
  const channelInput = interaction.fields.getTextInputValue("channel").trim();

  if (!prize) return respondError(interaction, "The prize cannot be empty.");

  const channel = findChannelFromInput(interaction.guild, channelInput);
  if (!channel) {
    return respondError(
      interaction,
      `I can't find the channel **${channelInput}**. Use **#channel-name** or a channel ID.`
    );
  }
  if (!isTextChannel(channel)) {
    return respondError(interaction, `**#${channel.name}** cannot receive a giveaway. Pick a text channel.`);
  }
 
  const winners = Number.parseInt(winnersInput, 10);
  if (!Number.isInteger(winners) || winners < 1 || winners > 20) {
    return respondError(interaction, "Winners must be a whole number between **1** and **20**.");
  }
 
  if (bannerInput && !/^https?:\/\/\S+$/i.test(bannerInput)) {
    return respondError(interaction, "The banner must be a valid **https://** image URL, or left blank.");
  }
 
  let robux = null;
  if (robuxInput) {
    const parsed = Number.parseInt(robuxInput.replace(/[,\s]/g, ""), 10);
    if (!Number.isInteger(parsed) || parsed < 0) {
      return respondError(interaction, "The Robux value must be a whole number, or left blank.");
    }
    robux = parsed;
  }
 
  saveDraft(interaction.user.id, {
    userId: interaction.user.id,
    guildId: interaction.guildId,
    channelId: channel.id,
    channelName: channel.name,
    prize,
    winners,
    duration: 7 * DAY,
    bannerUrl: bannerInput || null,
    robux,
    preselectedWinners: [],
    requireVerified: false,
    requireMessages: 0,
    requireRobloxGroup: false,
  });
 
  return showPreview(interaction);
}
 
/* ─────────────────────────────── preview ─────────────────────────────── */
 
function buildChannelSelect(draft) {
  const cache = draft.guildChannelCache;
  let options = [];

  if (cache && typeof cache.values === "function") {
    const channels = [...cache.values()]
      .filter(channel => isTextChannel(channel))
      .sort(
        (a, b) =>
          (a.rawPosition ?? 0) - (b.rawPosition ?? 0) || a.name.localeCompare(b.name)
      )
      .slice(0, 25);

    options = channels.map(channel => {
      const option = new StringSelectMenuOptionBuilder()
        .setLabel(`#${channel.name}`.slice(0, 100))
        .setValue(channel.id);
      if (channel.parent && channel.parent.name) {
        option.setDescription(`in ${channel.parent.name}`.slice(0, 100));
      }
      if (channel.id === draft.channelId) option.setDefault(true);
      return option;
    });
  }

  if (!options.length) {
    const id = /^\d{17,20}$/.test(draft.channelId || "") ? draft.channelId : "0";
    options = [
      new StringSelectMenuOptionBuilder()
        .setLabel(`#${draft.channelName || "channel"}`.slice(0, 100))
        .setValue(id)
        .setDefault(true),
    ];
  }

  return new StringSelectMenuBuilder()
    .setCustomId("giveaway:build:channel")
    .setPlaceholder("📍 Pick the giveaway channel")
    .addOptions(options);
}
 
function buildDurationSelect(draft) {
  return new StringSelectMenuBuilder()
    .setCustomId("giveaway:build:duration")
    .setPlaceholder("⏱️ Pick a duration")
    .addOptions(
      DURATION_OPTIONS.map(option =>
        new StringSelectMenuOptionBuilder()
          .setLabel(option.label)
          .setValue(String(option.value))
          .setDefault(option.value === draft.duration)
      )
    )
    .setMinValues(1)
    .setMaxValues(1);
}
 
function buildWinnerSelect(draft) {
  return new UserSelectMenuBuilder()
    .setCustomId("giveaway:build:winners")
    .setPlaceholder("🏆 Pick the private winner(s)")
    .setMinValues(0)
    .setMaxValues(Math.max(1, Math.min(draft.winners, 25)));
}
 
async function showPreview(interaction) {
  const draft = getDraft(interaction.user.id);
  if (!draft) {
    return respondError(interaction, "That builder session expired. Press **Create Giveaway** again.");
  }
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can use the giveaway builder.");
  }
 
  if (!draft.guildChannelCache) {
    draft.guildChannelCache = interaction.guild.channels.cache;
    saveDraft(interaction.user.id, draft);
  }
 
  const previewShape = {
    prize: draft.prize,
    winners_count: draft.winners,
    host_id: draft.userId,
    ends_at: Date.now() + (draft.duration || 0),
    robux_amount: draft.robux || null,
    banner_url: draft.bannerUrl || null,
    footer: null,
    status: "active",
    require_verified: draft.requireVerified ? 1 : 0,
    require_messages: draft.requireMessages || 0,
    require_roblox_group: draft.requireRobloxGroup ? 1 : 0,
    required_role: null,
    winners: null,
  };
 
  const payload = giveawayEmbed(previewShape, 0, { actions: false, attachment: false });
  const container = payload.components[0];
 
  const preselected = Array.isArray(draft.preselectedWinners) ? draft.preselectedWinners : [];
 
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      `**Builder**\n-# Preview only — nothing has been posted yet.\n\n` +
        `${EMOJI.clock} **Duration:** ${formatDuration(draft.duration)}\n` +
        `${EMOJI.gift} **Banner:** ${draft.bannerUrl ? "custom image" : "default branded banner"}\n` +
        `${EMOJI.trophy} **Winners:** ${draft.winners}\n` +
        `${EMOJI.user} **Winner picks:** ${preselected.length ? preselected.map(id => `<@${id}>`).join(", ") : "none yet"}\n` +
        `${EMOJI.clipboard} **Channel:** <#${draft.channelId}>\n` + // SHOW CHANNEL IN PREVIEW
        `${EMOJI.dot} **Requirements:** ${requirementSummary(draft)}`
    )
  );
 
  container.addActionRowComponents(row(buildChannelSelect(draft)));
  container.addActionRowComponents(row(buildDurationSelect(draft)));
  container.addActionRowComponents(row(buildWinnerSelect(draft)));
 
  const toggle = (id, label, emoji, enabled) =>
    button(`giveaway:build:toggle:${id}`, label, enabled ? ButtonStyle.Success : ButtonStyle.Secondary, {
      emoji,
    });
 
  container.addActionRowComponents(
    row(
      toggle("verified", "Verified", EMOJI.verified, draft.requireVerified),
      toggle("messages", "50+ Messages", EMOJI.people, draft.requireMessages > 0),
      toggle("roblox", "Roblox Group", EMOJI.events, draft.requireRobloxGroup)
    )
  );
 
  container.addActionRowComponents(
    row(
      button("giveaway:build:post", "Post Giveaway", ButtonStyle.Success, { emoji: EMOJI.gift }),
      button("giveaway:build:cancel", "Cancel", ButtonStyle.Danger, { emoji: EMOJI.cross })
    )
  );
 
  const replyPayload = v2Ephemeral(container);
 
  if (interaction.isAnySelectMenu() || interaction.isButton()) {
    return interaction.update(replyPayload);
  }
  return interaction.reply(replyPayload);
}
 
/* ─────────────────────────────── preview controls ─────────────────────────────── */
 
async function handleChannelSelect(interaction) {
  const draft = getDraft(interaction.user.id);
  if (!draft) return respondError(interaction, "That builder session expired. Press **Create Giveaway** again.");
 
  const channelId = interaction.values[0];
  const channel =
    interaction.guild.channels.cache.get(channelId) ||
    (await interaction.guild.channels.fetch(channelId).catch(() => null));
  if (!channel || !channel.isTextBased() || channel.isVoiceBased()) {
    return respondError(interaction, "That channel cannot receive a giveaway.");
  }
 
  saveDraft(interaction.user.id, { ...draft, channelId: channel.id });
  return showPreview(interaction);
}
 
async function handleDurationSelect(interaction) {
  const draft = getDraft(interaction.user.id);
  if (!draft) return respondError(interaction, "That builder session expired. Press **Create Giveaway** again.");
 
  const duration = Number(interaction.values[0]);
  if (!Number.isFinite(duration) || duration <= 0) {
    return respondError(interaction, "That duration is not valid.");
  }
  if (duration > MAX_DURATION) {
    return respondError(interaction, "The maximum duration is **365 days**.");
  }
 
  saveDraft(interaction.user.id, { ...draft, duration });
  return showPreview(interaction);
}
 
async function handleWinnersSelect(interaction) {
  const draft = getDraft(interaction.user.id);
  if (!draft) return respondError(interaction, "That builder session expired. Press **Create Giveaway** again.");
 
  const selected = [...new Set(interaction.values.filter(id => typeof id === "string"))].slice(
    0,
    draft.winners
  );
 
  saveDraft(interaction.user.id, { ...draft, preselectedWinners: selected });
  return showPreview(interaction);
}
 
async function handleToggle(interaction, key) {
  const draft = getDraft(interaction.user.id);
  if (!draft) return respondError(interaction, "That builder session expired. Press **Create Giveaway** again.");
 
  const next = { ...draft };
  if (key === "verified") next.requireVerified = !draft.requireVerified;
  else if (key === "messages") next.requireMessages = draft.requireMessages > 0 ? 0 : 50;
  else if (key === "roblox") next.requireRobloxGroup = !draft.requireRobloxGroup;
  else return undefined;
 
  saveDraft(interaction.user.id, next);
  return showPreview(interaction);
}
 
/* ─────────────────────────────── post ─────────────────────────────── */
 
async function handlePost(interaction) {
  const draft = getDraft(interaction.user.id);
  if (!draft) {
    return respondError(interaction, "That builder session expired. Press **Create Giveaway** again.");
  }
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can use the giveaway builder.");
  }
  if (!draft.duration || draft.duration <= 0) {
    return respondError(interaction, "Pick a duration before posting.");
  }

  // Acknowledge inside Discord's 3s window before the network-heavy work below
  // (channel fetch, permission checks, posting, audit log).
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferUpdate();
  }

  const guild = interaction.guild;
  const channel =
    guild.channels.cache.get(draft.channelId) ||
    (await guild.channels.fetch(draft.channelId).catch(() => null));
 
  if (!channel || !channel.isTextBased() || channel.isVoiceBased()) {
    return respondError(interaction, "That channel is no longer available. Start the builder again.");
  }
 
  const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  const permissions = me ? channel.permissionsFor(me) : null;
  if (
    !permissions?.has("ViewChannel") ||
    !permissions?.has("SendMessages") ||
    !permissions?.has("EmbedLinks")
  ) {
    return respondError(
      interaction,
      `I cannot post in <#${channel.id}>. Check my **View Channel**, **Send Messages** and **Embed Links** permissions.`
    );
  }
 
  if (!(await giveaways.validateRequirementConfig(interaction, draft))) return;
 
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
      hostId: draft.userId,
      endsAt: Date.now() + draft.duration,
      robuxAmount: draft.robux || null,
      bannerUrl: draft.bannerUrl || null,
      footer: null,
      winnerMode: preset.length ? "preset" : "random",
      requireVerified: draft.requireVerified || false,
      requireMessages: draft.requireMessages || 0,
      requireRobloxGroup: draft.requireRobloxGroup || false,
      preselectedWinners: preset,
    });
  } catch (error) {
    logError("giveaways/builder-create", error);
    return respondError(interaction, "The giveaway could not be saved. Please try again.");
  }
 
  let message;
  try {
    message = await channel.send(
      giveawayEmbed(db.giveaways.byId(giveaway.id), db.giveaways.entryCount(giveaway.id))
    );
  } catch (error) {
    logError("giveaways/builder-post", error);
    db.giveaways.remove(giveaway.id);
    return respondError(interaction, "The giveaway message could not be posted. Check my channel permissions.");
  }
 
  db.giveaways.setMessage(giveaway.id, message.id);
  giveaways.scheduleGiveaway(interaction.client, db.giveaways.byId(giveaway.id));
 
  const guildLog = interaction.guild;
  if (guildLog) {
    // Non-fatal audit trail; the public giveaway itself is the V2 message.
    const { generalLog } = require("../logging");
    generalLog(
      guildLog,
      brandEmbed({
        title: "Giveaway Created",
        description: `**${giveaway.prize}** was posted in <#${channel.id}>.`,
        fields: [
          { name: "Host", value: `<@${interaction.user.id}>`, inline: true },
          { name: "Winners", value: String(giveaway.winners_count), inline: true },
          { name: "Ends", value: `<t:${Math.floor(giveaway.ends_at / 1000)}:f>`, inline: true },
        ],
        color: COLORS.deepGreen,
      })
    ).catch(() => null);
  }
 
  clearDraft(interaction.user.id);

  return interaction.editReply(
    noticePayload(
      "Giveaway Posted",
      `**#${giveaway.id}** · **${giveaway.prize}** is live in <#${channel.id}>.\n[Open the giveaway](${message.url})`,
      { color: COLORS.brightGreen, ephemeral: true }
    )
  );
}
 
/* ─────────────────────────────── manage ─────────────────────────────── */
 
async function handleManageList(interaction) {
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can manage giveaways.");
  }
 
  const active = db.giveaways.openForGuild(interaction.guildId);
  const ended = db.giveaways.recentEndedForGuild(interaction.guildId);
  const items = [...active, ...ended].slice(0, 25);
 
  const container = new ContainerBuilder().setAccentColor(COLORS.deepGreen);
  container.addTextDisplayComponents(
    text(`${EMOJI.chevronLeft} **VERDANT • GIVEAWAYS** ${EMOJI.chevronRight}`)
  );
  container.addTextDisplayComponents(text(`## ${EMOJI.clipboard} Manage Giveaways`));
 
  if (!items.length) {
    container.addTextDisplayComponents(text("There are no giveaways to manage yet."));
    container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
    return interaction.reply(v2Ephemeral(container));
  }
 
  const options = items.map(giveaway => {
    const endedItem = giveaway.status !== "active";
    return new StringSelectMenuOptionBuilder()
      .setLabel(`#${giveaway.id} · ${giveaway.prize}`.slice(0, 100))
      .setDescription(
        (
          `${endedItem ? "Ended" : "Active"} · ${giveaway.winners_count} winner(s)` +
          (giveaway.message_id ? "" : " · no message")
        ).slice(0, 100)
      )
      .setValue(String(giveaway.id));
  });
 
  container.addTextDisplayComponents(
    text(
      `${active.length} active · ${ended.length} recently ended\nPick a giveaway below to end it or draw new winners.`
    )
  );
  container.addActionRowComponents(
    row(
      new StringSelectMenuBuilder()
        .setCustomId("giveaway:manage:pick")
        .setPlaceholder("Select a giveaway")
        .addOptions(options)
        .setMinValues(1)
        .setMaxValues(1)
    )
  );
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
 
  return interaction.reply(v2Ephemeral(container));
}
 
async function handleManagePick(interaction) {
  const id = Number.parseInt(interaction.values[0], 10);
  const giveaway = db.giveaways.byId(id);
  if (!giveaway || giveaway.guild_id !== interaction.guildId) {
    return respondError(interaction, "That giveaway no longer exists.");
  }
 
  const active = giveaway.status === "active";
  const ended = giveaway.status !== "active";
 
  const container = new ContainerBuilder().setAccentColor(active ? COLORS.brightGreen : COLORS.deepGreen);
  container.addTextDisplayComponents(
    text(`${EMOJI.chevronLeft} **VERDANT • GIVEAWAYS** ${EMOJI.chevronRight}`)
  );
  container.addTextDisplayComponents(text(`## ${EMOJI.giveaway} Giveaway #${giveaway.id}`));
  container.addTextDisplayComponents(
    text(
      `${EMOJI.gift} **Prize:** ${giveaway.prize}\n` +
        `${EMOJI.clock} **Ends:** <t:${Math.floor(giveaway.ends_at / 1000)}:f>\n` +
        `${EMOJI.trophy} **Winners:** ${giveaway.winners_count}\n` +
        `${EMOJI.ticket} **Entries:** ${db.giveaways.entryCount(giveaway.id)}\n` +
        `${EMOJI.dot} **Status:** ${active ? "Active" : "Ended"}`
    )
  );
  container.addSeparatorComponents(divider());
 
  const buttons = [];
  if (active) {
    buttons.push(
      button(`giveaway:manage:end:${giveaway.id}`, "End Now", ButtonStyle.Danger, {
        emoji: EMOJI.cross,
      })
    );
  }
  if (ended) {
    buttons.push(
      button(`giveaway:manage:reroll:${giveaway.id}`, "Reroll Winners", ButtonStyle.Success, {
        emoji: EMOJI.trophy,
      })
    );
  }
  buttons.push(button("giveaway:manage:list", "Back", ButtonStyle.Secondary, { emoji: EMOJI.chevronLeft }));
 
  container.addActionRowComponents(row(buttons));
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
 
  return interaction.update(v2Ephemeral(container));
}
 
async function handleManageEnd(interaction, id) {
  const giveaway = db.giveaways.byId(id);
  if (!giveaway || giveaway.guild_id !== interaction.guildId) {
    return interaction.update(noticePayload("Giveaway Missing", "That giveaway no longer exists.", { ephemeral: true }));
  }
  if (giveaway.status !== "active") {
    return interaction.update(noticePayload("Already Ended", "That giveaway has already ended.", { ephemeral: true }));
  }

  if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate();

  const winners = await giveaways.drawGiveaway(interaction.client, giveaway.id);
  if (winners === null) {
    return interaction.editReply(
      noticePayload("Could Not End", "The giveaway could not be ended. It may have just finished.", {
        ephemeral: true,
      })
    );
  }

  return interaction.editReply(
    noticePayload(
      "Giveaway Ended",
      winners.length
        ? `Winner(s): ${winners.map(userId => `<@${userId}>`).join(", ")}`
        : "There were no entries.",
      { color: COLORS.brightGreen, ephemeral: true }
    )
  );
}

async function handleManageReroll(interaction, id) {
  const giveaway = db.giveaways.byId(id);
  if (!giveaway || giveaway.guild_id !== interaction.guildId) {
    return interaction.update(noticePayload("Giveaway Missing", "That giveaway no longer exists.", { ephemeral: true }));
  }
  if (giveaway.status !== "ended") {
    return interaction.update(
      noticePayload("Still Running", "That giveaway is still running. End it before rerolling.", {
        ephemeral: true,
      })
    );
  }

  if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate();

  const winners = await giveaways.performReroll(interaction.client, giveaway);
  if (winners === null) {
    return interaction.editReply(noticePayload("No Entries", "There are no entries to reroll from.", { ephemeral: true }));
  }

  return interaction.editReply(
    noticePayload("Giveaway Rerolled", `New winner(s): ${winners.map(userId => `<@${userId}>`).join(", ")}`, {
      color: COLORS.brightGreen,
      ephemeral: true,
    })
  );
}
 
/* ─────────────────────────────── routing ─────────────────────────────── */
 
async function handleInteraction(interaction) {
  const customId = interaction.customId;
 
  if (interaction.isButton()) {
    if (customId === "giveaway:panel:create") return handleCreate(interaction);
    if (customId === "giveaway:manage:list") return handleManageList(interaction);
    if (customId.startsWith("giveaway:manage:end:")) {
      return handleManageEnd(interaction, Number.parseInt(customId.split(":")[3], 10));
    }
    if (customId.startsWith("giveaway:manage:reroll:")) {
      return handleManageReroll(interaction, Number.parseInt(customId.split(":")[3], 10));
    }
    if (customId === "giveaway:build:post") return handlePost(interaction);
    if (customId === "giveaway:build:cancel") {
      clearDraft(interaction.user.id);
      return interaction.update(
        noticePayload("Builder Closed", "No giveaway was posted.", { color: COLORS.deepGreen, ephemeral: true })
      );
    }
    if (customId.startsWith("giveaway:build:toggle:")) {
      return handleToggle(interaction, customId.split(":")[3]);
    }
    return undefined;
  }
 
  if (interaction.isAnySelectMenu()) {
    if (customId === "giveaway:build:channel") return handleChannelSelect(interaction);
    if (customId === "giveaway:build:duration") return handleDurationSelect(interaction);
    if (customId === "giveaway:build:winners") return handleWinnersSelect(interaction);
    if (customId === "giveaway:manage:pick") return handleManagePick(interaction);
    return undefined;
  }
 
  if (interaction.isModalSubmit()) {
    if (customId === "giveaway:build:modal") return handleModalSubmit(interaction);
    return undefined;
  }
 
  return undefined;
}
 
module.exports = {
  findChannelFromInput,
  handleInteraction,
  postPanel,
  handleCreate,
  handleModalSubmit,
  showPreview,
  handleChannelSelect,
  handleDurationSelect,
  handleWinnersSelect,
  handleToggle,
  handlePost,
  handleManageList,
  handleManagePick,
  handleManageEnd,
  handleManageReroll,
  buildOptionsPayload,
};

/**
 * Builds the ephemeral preview's option rows (channel, duration, winner picker,
 * toggles and post/cancel buttons) as a raw Components V2 payload.
 * Used for testing / preview verification without an interaction context.
 */
function buildOptionsPayload(draft) {
  const container = new ContainerBuilder().setAccentColor(COLORS.brightGreen);
  container.addTextDisplayComponents(text(`## ${EMOJI.giveaway} Giveaway Panel Preview`));
  container.addTextDisplayComponents(
    text(`**Prize:** ${draft.prize}\n**Winners:** ${draft.winners}\n**Duration:** ${formatDuration(draft.duration)}`)
  );
  container.addSeparatorComponents(divider());
  container.addActionRowComponents(row(buildChannelSelect(draft)));
  container.addActionRowComponents(row(buildDurationSelect(draft)));
  container.addActionRowComponents(row(buildWinnerSelect(draft)));
  container.addActionRowComponents(
    row(
      button("giveaway:build:post", "Post Giveaway", ButtonStyle.Success, { emoji: EMOJI.gift }),
      button("giveaway:build:cancel", "Cancel", ButtonStyle.Danger, { emoji: EMOJI.cross })
    )
  );
  return {
    components: [container],
    flags: 32768, // IsComponentsV2,
    allowedMentions: { parse: [] },
    embeds: [],
  };
}