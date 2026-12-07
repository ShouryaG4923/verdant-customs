"use strict";

const fs = require("node:fs");
const path = require("node:path");

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  MessageFlags,
} = require("discord.js");

const { getSetting, isEnabled, brandFooter } = require("./config");
const { EMOJI } = require("./emojis");

const COLORS = Object.freeze({
  deepGreen: 0x0b3d2e,
  brightGreen: 0x3ddb5d,
});

const DEFAULT_BANNER_FILE = path.join(__dirname, "..", "public", "assets", "giveaway-banner.png");
const DEFAULT_BANNER_NAME = "giveaway-banner.png";

const STATUS_LABELS = Object.freeze({
  pending: "Pending",
  in_progress: "In Progress",
  awaiting_payment: "Awaiting Payment",
  completed: "Completed",
  cancelled: "Cancelled",
  closed: "Closed",
});

const STATUS_EMOJI = Object.freeze({
  pending: "🟡",
  in_progress: "🟢",
  awaiting_payment: "🟠",
  completed: "✅",
  cancelled: "⚫",
  closed: "⚫",
});

const REVIEW_LABELS = Object.freeze({
  pending: "Pending",
  in_progress: "In Progress",
  awaiting_payment: "Awaiting Payment",
  completed: "Completed",
  cancelled: "Cancelled",
  closed: "Closed",
});

/* ────────────────────────────── time helpers ───────────────────────────── */

function parseDuration(input) {
  const normalized = String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");

  if (!normalized || !/^(?:\d+mo|\d+[smhdw])+$/.test(normalized)) return null;

  const multipliers = {
    s: 1000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
    w: 604_800_000,
    mo: 2_592_000_000,
  };

  let total = 0;
  for (const match of normalized.matchAll(/(?:\d+mo|\d+[smhdw])/g)) {
    const numStr = match[0].replace(/mo$/, "").replace(/[smhdw]$/, "");
    const unit = match[0].replace(/\d+/, "");
    total += Number(numStr) * multipliers[unit];
  }

  if (total < 10_000) return null;
  if (total > 300 * 86_400_000) return null;
  return total;
}

function statusLabel(status, closed = false) {
  if (closed) return STATUS_LABELS.closed;
  return STATUS_LABELS[status] || "Pending";
}

function statusEmoji(status, closed = false) {
  if (closed) return STATUS_EMOJI.closed;
  return STATUS_EMOJI[status] || "🟡";
}

function truncate(str, max = 1024) {
  const s = String(str ?? "");
  if (s.length <= max) return s;
  return s.slice(0, max - 3) + "...";
}

/* ──────────────────────────── component helpers ─────────────────────────── */

function text(content) {
  return new TextDisplayBuilder().setContent(content);
}

function divider() {
  return new SeparatorBuilder().setSpacing(2).setDivider(true);
}

function button(customId, label, style = ButtonStyle.Secondary, options = {}) {
  const btn = new ButtonBuilder()
    .setCustomId(customId)
    .setLabel(label)
    .setStyle(style);
  if (options.emoji) btn.setEmoji(options.emoji);
  if (options.disabled) btn.setDisabled(true);
  return btn;
}

function row(...components) {
  return new ActionRowBuilder().addComponents(...components.flat());
}

function v2(container, extra = {}) {
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
    ...extra,
  };
}

function v2Ephemeral(container, extra = {}) {
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
    ...extra,
  };
}

/* ─────────────────────────────── brand embed ─────────────────────────────── */

function brandEmbed(data) {
  const embed = new EmbedBuilder()
    .setColor(data.color || COLORS.brightGreen)
    .setTitle(data.title || "")
    .setDescription(data.description || "");
  if (data.fields) {
    data.fields.forEach(f => embed.addFields({ name: f.name, value: f.value, inline: f.inline }));
  }
  if (data.footer) embed.setFooter({ text: data.footer });
  if (data.timestamp) embed.setTimestamp(new Date(data.timestamp));
  return embed;
}

/* ──────────────────────────────── giveaways ──────────────────────────────── */

function giveawayRequirementLines(giveaway) {
  const lines = [];
  if (giveaway.require_verified) lines.push("Be a verified member");
  if (Number(giveaway.require_messages) > 0) {
    lines.push(
      `Have sent **${Number(giveaway.require_messages)}+ valid messages** (not spam) in the whole server`
    );
  }
  if (giveaway.require_roblox_group) lines.push("Be part of the Verdant Customs Roblox group");
  if (giveaway.required_role) lines.push(`Have the <@&${giveaway.required_role}> role`);
  lines.push("Have invited **3+ friends** to the server");
  lines.push("Send at least 10 messages every week to remain active in chat");
  return lines;
}

function httpImageUrl(value) {
  const raw = String(value ?? "").trim();
  return /^https?:\/\/\S+$/i.test(raw) ? raw : "";
}

function giveawayBanner(value, { attachment = true } = {}) {
  const explicit = httpImageUrl(value);
  if (explicit) return { url: explicit, file: null };

  const stored = httpImageUrl(getSetting("banner_url", ""));
  if (stored) return { url: stored, file: null };

  const base = String(process.env.BASE_URL || "").trim().replace(/\/+$/, "");
  if (/^https:\/\//i.test(base) && !/localhost|127\.0\.0\.1/i.test(base)) {
    return { url: `${base}/assets/giveaway-banner.png`, file: null };
  }

  if (attachment && fs.existsSync(DEFAULT_BANNER_FILE)) {
    return { url: `attachment://${DEFAULT_BANNER_NAME}`, file: DEFAULT_BANNER_FILE };
  }

  return { url: "", file: null };
}

function giveawayBannerUrl(value, options) {
  return giveawayBanner(value, options).url;
}

function prizeHeading(prize) {
  const raw = String(prize ?? "").trim();
  if (!raw) return "Giveaway";
  return /^giveaway\b/i.test(raw) ? raw : `Giveaway: ${raw}`;
}

function giveawayEmbed(giveaway, entryCount = 0, options = {}) {
  const active = giveaway.status === "active";
  const showActions = options.actions !== false;
  const preview = options.preview === true;

  let winners = [];
  try {
    winners = giveaway.winners ? JSON.parse(giveaway.winners) : [];
  } catch {
    winners = [];
  }
  if (!Array.isArray(winners)) winners = [];

  const container = new ContainerBuilder().setAccentColor(active ? COLORS.brightGreen : COLORS.deepGreen);

  const banner = giveawayBanner(giveaway.banner_url, {
    attachment: options.attachment !== false,
  });
  if (banner.url) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(banner.url))
    );
  }

  container.addTextDisplayComponents(text(`# ${EMOJI.gift} ${prizeHeading(giveaway.prize)}`));

  const endsAt = Math.floor(Number(giveaway.ends_at) / 1000);
  const statusLine = active
    ? `${EMOJI.clock} Ends <t:${endsAt}:R> · <t:${endsAt}:f>`
    : `${EMOJI.check} Giveaway ended`;
  container.addTextDisplayComponents(
    text(`${statusLine}\n${EMOJI.user} Hosted by <@${giveaway.host_id || "0"}>`)
  );

  container.addSeparatorComponents(divider());

  const stats = [
    `${EMOJI.trophy} **Winners:** ${Number(giveaway.winners_count) || 0}`,
    `${EMOJI.ticket} **Entries:** ${Number(entryCount) || 0}`,
  ];
  if (giveaway.robux_amount) stats.push(`${EMOJI.coins} **Robux value:** ${giveaway.robux_amount}`);
  container.addTextDisplayComponents(text(stats.join("\n")));

  container.addSeparatorComponents(divider());

  if (active) {
    const requirements = giveawayRequirementLines(giveaway);
    const lines = requirements.length
      ? requirements.map(line => `${EMOJI.dot} ${line}`).join("\n")
      : `${EMOJI.dot} Everyone can enter`;
    container.addTextDisplayComponents(text(`**Requirements:**\n${lines}`));
  } else {
    container.addTextDisplayComponents(
      text(
        `${EMOJI.trophy} **Winner(s):** ${
          winners.length ? winners.map(id => `<@${id}>`).join(", ") : "No entries"
        }`
      )
    );
  }

  const footerText = giveaway.footer || brandFooter();
  container.addTextDisplayComponents(text(`-# ${footerText}`));

  if (showActions && !preview) {
    container.addActionRowComponents(
      row(
        button(`giveaway:enter:${giveaway.id}`, active ? "Join Giveaway" : "Giveaway Ended", ButtonStyle.Success, {
          emoji: EMOJI.gift,
          disabled: !active,
        }),
        button(`giveaway:leave:${giveaway.id}`, "Leave", ButtonStyle.Secondary, {
          emoji: EMOJI.cross,
          disabled: !active,
        }),
        button(`giveaway:requirements:${giveaway.id}`, "Requirements", ButtonStyle.Secondary, {
          emoji: EMOJI.clipboard,
        })
      )
    );
  }

  const payload = v2(container);
  if (banner.file) {
    payload.files = [banner.file];
    if (options.editing) payload.attachments = [];
  }
  return payload;
}

function giveawayRequirementsEmbed(giveaway) {
  const requirements = giveawayRequirementLines(giveaway);
  const lines = requirements.length
    ? requirements.map(line => `${EMOJI.dot} ${line}`).join("\n")
    : `${EMOJI.dot} Everyone can enter`;

  const container = new ContainerBuilder().setAccentColor(COLORS.deepGreen);
  container.addTextDisplayComponents(
    text(`${EMOJI.chevronLeft} **VERDANT • GIVEAWAYS** ${EMOJI.chevronRight}`)
  );
  container.addTextDisplayComponents(text(`## ${EMOJI.clipboard} Requirements`));
  container.addTextDisplayComponents(text(`**${giveaway.prize}**\n\n${lines}`));
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(text(`-# ${giveaway.footer || brandFooter()}`));
  return v2(container);
}

function giveawayAnnouncement(giveaway, winners, { reroll = false, entryCount = 0 } = {}) {
  const container = new ContainerBuilder().setAccentColor(COLORS.brightGreen);
  container.addTextDisplayComponents(
    text(`${EMOJI.chevronLeft} **VERDANT • GIVEAWAYS** ${EMOJI.chevronRight}`)
  );
  container.addTextDisplayComponents(
    text(`## ${reroll ? EMOJI.giveaway : EMOJI.trophy} ${reroll ? "Giveaway Rerolled" : "Giveaway Ended"}`)
  );

  container.addTextDisplayComponents(
    text(
      winners.length
        ? `Congratulations ${winners.map(id => `<@${id}>`).join(", ")}!\nYou won **${giveaway.prize}**.`
        : `No valid entries were recorded for **${giveaway.prize}**.`
    )
  );

  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      `${EMOJI.gift} **Prize:** ${giveaway.prize}\n` +
        `${EMOJI.ticket} **Entries:** ${Number(entryCount) || 0}\n` +
        `${EMOJI.user} **Hosted by** <@${giveaway.host_id || "0"}>`
    )
  );
  container.addTextDisplayComponents(text(`-# ${giveaway.footer || brandFooter()}`));

  return v2(container, {
    allowedMentions: winners.length ? { users: winners, parse: [] } : { parse: [] },
  });
}

function giveawayPanel() {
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
      `${EMOJI.gift} **Create Giveaway** — prize, winners, banner, duration and channel.\n${EMOJI.clipboard} **Manage Giveaways** — end or reroll a running giveaway.`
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
  return v2(container);
}

function noticePayload(title, description, options = {}) {
  const container = new ContainerBuilder().setAccentColor(options.color ?? COLORS.deepGreen);
  container.addTextDisplayComponents(text(`### ${title}\n${description}`));
  if (Array.isArray(options.buttons) && options.buttons.length) {
    container.addActionRowComponents(row(options.buttons));
  }
  if (options.footer !== false) {
    container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
  }
  return options.ephemeral ? v2Ephemeral(container) : v2(container);
}

/* ───────────────────────────── interaction replies ───────────────────────── */

async function respondError(interaction, message) {
  if (!interaction?.isRepliable?.()) return null;
  const payload = { content: `❌ ${message}`, flags: MessageFlags.Ephemeral };
  try {
    if (interaction.deferred && !interaction.replied) {
      return await interaction.editReply({ content: `❌ ${message}` });
    }
    if (interaction.replied) {
      return await interaction.followUp(payload);
    }
    return await interaction.reply(payload);
  } catch {
    return null;
  }
}

async function respondSuccess(interaction, message) {
  if (!interaction?.isRepliable?.()) return null;
  const payload = { content: `✅ ${message}`, flags: MessageFlags.Ephemeral };
  try {
    if (interaction.deferred && !interaction.replied) {
      return await interaction.editReply({ content: `✅ ${message}` });
    }
    if (interaction.replied) {
      return await interaction.followUp(payload);
    }
    return await interaction.reply(payload);
  } catch {
    return null;
  }
}

module.exports = {
  COLORS,
  STATUS_LABELS,
  STATUS_EMOJI,
  REVIEW_LABELS,
  EMOJI,
  parseDuration,
  statusLabel,
  statusEmoji,
  truncate,
  text,
  divider,
  button,
  row,
  v2,
  v2Ephemeral,
  brandEmbed,
  giveawayRequirementLines,
  giveawayBannerUrl,
  giveawayEmbed,
  giveawayPanel,
  giveawayRequirementsEmbed,
  giveawayAnnouncement,
  noticePayload,
  respondError,
  respondSuccess,
};
