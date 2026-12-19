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
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextDisplayBuilder,
  MessageFlags,
} = require("discord.js");

const {
  BRAND,
  getSetting,
  isEnabled,
  brandFooter,
  getPaymentMethods,
} = require("./config");
const { EMOJI } = require("./emojis");

const DEFAULT_BANNER_FILE = path.join(__dirname, "..", "public", "assets", "giveaway-banner.png");
const DEFAULT_BANNER_NAME = "giveaway-banner.png";

const COLORS = Object.freeze({
  deepGreen: 0x0b3d2e,
  brightGreen: 0x3ddb5d,
});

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
  approved: "Approved",
  rejected: "Rejected",
});

function reviewLabel(status) {
  return REVIEW_LABELS[status] || "Pending";
}

const STATUS_CHOICES = Object.freeze([
  { label: "Pending", value: "pending" },
  { label: "In Progress", value: "in_progress" },
  { label: "Awaiting Payment", value: "awaiting_payment" },
  { label: "Completed", value: "completed" },
  { label: "Cancelled", value: "cancelled" },
]);

/* -------------------------------------------------------------------- utils */

function truncate(value, max = 1024) {
  const text = String(value ?? "");
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text;
}

function isValidHttpUrl(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const url = new URL(value.trim());
    return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function formatDuration(ms) {
  let remaining = Math.max(0, Number(ms) || 0);
  if (remaining < 1000) return "0s";
  const units = [
    ["d", 86_400_000],
    ["h", 3_600_000],
    ["m", 60_000],
    ["s", 1000],
  ];
  const parts = [];
  for (const [suffix, size] of units) {
    const amount = Math.floor(remaining / size);
    if (amount > 0) {
      parts.push(`${amount}${suffix}`);
      remaining -= amount * size;
    }
  }
  return parts.join(" ") || "0s";
}

function parseDuration(input) {
  const normalized = String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
  if (!normalized || !/^(?:\d+[smhdw])+$/.test(normalized)) return null;

  const multipliers = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
  let total = 0;
  for (const match of normalized.matchAll(/(\d+)([smhdw])/g)) {
    total += Number(match[1]) * multipliers[match[2]];
  }

  if (total < 10_000) return null;
  if (total > 90 * 86_400_000) return null;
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

function watermarkSuffix() {
  if (!isEnabled("watermark_enabled", false)) return "";
  const text = (getSetting("watermark_text", "") || "").trim();
  return text ? `\n\n-# ${text}` : "";
}

function withWatermark(text, max = 4096) {
  return truncate(`${text ?? ""}${watermarkSuffix()}`, max);
}

function getBannerUrl() {
  const url = (getSetting("banner_url", "") || "").trim();
  return isValidHttpUrl(url) ? url : null;
}

/* ------------------------------------------------------------------- embeds */

function brandEmbed({
  title,
  description,
  color = COLORS.deepGreen,
  fields = [],
  image,
  thumbnail,
  timestamp = true,
} = {}) {
  const embed = new EmbedBuilder()
    .setColor(color)
    .setFooter({ text: brandFooter() });

  if (title) embed.setTitle(truncate(title, 256));
  if (description !== undefined && description !== null && String(description).length) {
    embed.setDescription(truncate(description, 4096));
  }
  const safeFields = fields
    .filter(field => field && field.name && field.value !== undefined && field.value !== null)
    .slice(0, 25)
    .map(field => ({
      name: truncate(field.name, 256),
      value: truncate(field.value || "—", 1024),
      inline: Boolean(field.inline),
    }));
  if (safeFields.length) embed.addFields(safeFields);
  if (isValidHttpUrl(image)) embed.setImage(image);
  if (isValidHttpUrl(thumbnail)) embed.setThumbnail(thumbnail);
  if (timestamp) embed.setTimestamp(new Date());
  return embed;
}

function successEmbed(description, title) {
  return brandEmbed({ title, description: `✅ ${description}`, color: COLORS.brightGreen });
}

function errorEmbed(description, title) {
  return brandEmbed({ title, description: `❌ ${description}`, color: COLORS.deepGreen });
}

function infoEmbed(description, title) {
  return brandEmbed({ title, description, color: COLORS.deepGreen });
}

async function respond(interaction, embed, { ephemeral = true } = {}) {
  const isPayload = embed && typeof embed === "object" && (embed.embeds || embed.components || embed.content);
  const payload = isPayload ? { ...embed } : { embeds: [embed] };
  if (ephemeral) payload.flags = (payload.flags || 0) | MessageFlags.Ephemeral;
  if (!payload.allowedMentions) payload.allowedMentions = { parse: [] };

  if (interaction.deferred && !interaction.replied) return interaction.editReply(payload);
  if (interaction.replied) return interaction.followUp(payload);
  return interaction.reply(payload);
}

async function respondError(interaction, message) {
  return respond(interaction, errorEmbed(message), { ephemeral: true });
}

async function respondSuccess(interaction, message) {
  return respond(interaction, successEmbed(message), { ephemeral: true });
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

function linkButton(label, url) {
  return new ButtonBuilder()
    .setLabel(truncate(label, 80))
    .setStyle(ButtonStyle.Link)
    .setURL(url);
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

/* ------------------------------------------------------------------ panels */
/* ------------------------------------------------------------------ panels */

function ticketPanel() {
  const embed = brandEmbed({
    title: "Support Desk",
    description: [
      "Need a hand with an order, a quote, or anything else? Open a private ticket and a member of the **Verdant Customs** team will be with you shortly.",
      "",
      "**Before you open a ticket**",
      "• One open ticket per member",
      "• Include your order reference if you have one",
      "• Keep all order discussion inside the ticket",
    ].join("\n"),
    image: getBannerUrl(),
    color: COLORS.deepGreen,
  });
  return { embeds: [embed], components: [row(button("ticket:open", "Open a Ticket", ButtonStyle.Success, { emoji: "🎫" }))] };
}

function ticketWelcomeEmbed(ticket, claimedById) {
  return brandEmbed({
    title: `Ticket #${ticket.id}`,
    description: `Thanks for opening a ticket, <@${ticket.user_id}>. Please describe what you need in as much detail as you can and a member of the team will take it from there.`,
    fields: [
      { name: "Opened by", value: `<@${ticket.user_id}>`, inline: true },
      { name: "Claimed by", value: claimedById ? `<@${claimedById}>` : "Unclaimed", inline: true },
      { name: "Created", value: `<t:${Math.floor(ticket.created_at / 1000)}:F>`, inline: true },
    ],
    color: COLORS.deepGreen,
  });
}

function ticketControls(claimedById, disabled = false) {
  return row(
    button("ticket:claim", claimedById ? "Unclaim" : "Claim", claimedById ? ButtonStyle.Secondary : ButtonStyle.Success, {
      disabled,
    }),
    button("ticket:close", "Close Ticket", ButtonStyle.Danger, { disabled })
  );
}

function verifyPanel() {
  return {
    embeds: [
      brandEmbed({
        title: "Verification",
        description: [
          "Click the button below to verify and unlock the rest of the server.",
          "",
          "Verification confirms you have read the rules and keeps the community free of bots and spam accounts.",
        ].join("\n"),
        color: COLORS.deepGreen,
      }),
    ],
    components: [row(button("verify:grant", "Verify", ButtonStyle.Success, { emoji: "✅" }))],
  };
}

function orderPanel() {
  return {
    embeds: [
      brandEmbed({
        title: "Custom Orders",
        description: [
          "Ready to bring a design to life? Place an order and our team will open a private workspace for you.",
          "",
          "**How it works**",
          "1. Place an order with the service, a description and your budget.",
          "2. A private order channel is created and staff can claim it.",
          "3. Keep an eye on the status as your project moves along.",
        ].join("\n"),
        image: getBannerUrl(),
        color: COLORS.deepGreen,
      }),
    ],
    components: [row(button("order:open", "Place an Order", ButtonStyle.Success, { emoji: "🛒" }))],
  };
}

function orderEmbed(order) {
  const closed = Boolean(order.closed_at);
  return brandEmbed({
    title: `Order ${order.ref}`,
    description: order.description,
    fields: [
      { name: "Customer", value: `<@${order.user_id}>`, inline: true },
      { name: "Service", value: order.service, inline: true },
      { name: "Budget", value: order.budget, inline: true },
      {
        name: "Status",
        value: `${statusEmoji(order.status, closed)} ${statusLabel(order.status, closed)}`,
        inline: true,
      },
      {
        name: "Claimed by",
        value: order.claimed_by ? `<@${order.claimed_by}>` : "Unclaimed",
        inline: true,
      },
      { name: "Created", value: `<t:${Math.floor(order.created_at / 1000)}:F>`, inline: true },
    ],
    color: !closed && order.status === "completed" ? COLORS.brightGreen : COLORS.deepGreen,
  });
}

function orderControls(order) {
  const closed = Boolean(order.closed_at);
  const claimed = Boolean(order.claimed_by);

  const buttons = row(
    button(`order:claim:${order.ref}`, "Claim", ButtonStyle.Success, {
      disabled: closed || claimed,
    }),
    button(`order:unclaim:${order.ref}`, "Unclaim", ButtonStyle.Secondary, {
      disabled: closed || !claimed,
    }),
    button(`order:close:${order.ref}`, "Close", ButtonStyle.Danger, { disabled: closed })
  );

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`order:status:${order.ref}`)
    .setPlaceholder("Update order status")
    .setDisabled(closed)
    .addOptions(
      STATUS_CHOICES.map(choice =>
        new StringSelectMenuOptionBuilder()
          .setLabel(choice.label)
          .setValue(choice.value)
          .setDefault(choice.value === order.status)
      )
    );

  return [buttons, row(menu)];
}

function orderPublicEmbed(order) {
  const closed = Boolean(order.closed_at);
  return brandEmbed({
    title: `Order ${order.ref}`,
    description: "Here is the public status for this order.",
    fields: [
      { name: "Service", value: order.service, inline: true },
      {
        name: "Status",
        value: `${statusEmoji(order.status, closed)} ${statusLabel(order.status, closed)}`,
        inline: true,
      },
      {
        name: "Claimed by",
        value: order.claimed_by ? `<@${order.claimed_by}>` : "Not claimed yet",
        inline: true,
      },
      { name: "Placed", value: `<t:${Math.floor(order.created_at / 1000)}:R>`, inline: true },
      { name: "Updated", value: `<t:${Math.floor(order.updated_at / 1000)}:R>`, inline: true },
    ],
    color: !closed && order.status === "completed" ? COLORS.brightGreen : COLORS.deepGreen,
  });
}

function paymentPanel() {
  const methods = getPaymentMethods();
  const fields = methods.map(method => ({
    name: method.name,
    value: method.details,
    inline: false,
  }));

  return {
    embeds: [
      brandEmbed({
        title: "Payment Methods",
        description: methods.length
          ? "Only use the methods listed below. If anyone contacts you asking for payment somewhere else, stop and open a ticket."
          : "No payment methods have been configured yet. Please open a ticket and a staff member will help you.",
        fields,
        color: COLORS.deepGreen,
      }),
    ],
  };
}

function packagesEmbed(list) {
  return brandEmbed({
    title: "Packages",
    description: list.length
      ? "Pick the package that fits your project, or open an order for something custom."
      : "No packages are available right now. Open an order and we will put together a custom quote.",
    fields: list.slice(0, 25).map(item => ({
      name: `${item.name} — ${item.price}`,
      value: item.contents,
      inline: false,
    })),
    color: COLORS.deepGreen,
  });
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


/* ------------------------------------------------------- discount spin panel */

function discountSpinPanel(roleName = "Community Member") {
  const container = new ContainerBuilder().setAccentColor(COLORS.deepGreen);
  const divider = () => new SeparatorBuilder().setSpacing(2).setDivider(true);

  const e = {
    tree: "<:xmas_tree:1582337674079899698>",
    gift: "<:xmas_gift:1582337134113587280>",
    giftBullet: "<:xmas_gift_bullet:1577935375911882893>",
    starBullet: "<:xmas_star_bullet:1577935447307591803>",
    snowflake: "<:xmas_snowflake:1582337566777155705>",
    snowflakeBullet: "<:xmas_snowflake_bullet:1577935438331510934>",
    sparkle: "<:xmas_sparkle:1582337609823289425>",
    member: "<:member:1582322298180997190>",
    calendar: "<:xmas_calendar:1582336988273446912>",
    wreath: "<:xmas_wreath:1582352035125395477>",
  };

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      [
        `# ${e.tree} Discount Spin`,
        `${e.sparkle} **Spin the wheel for your order discount.**`,
        `-# ${e.wreath} Verdant Customs`,
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      [
        `### ${e.gift} Prize pool`,
        `${e.starBullet} **5% off** · common`,
        `${e.starBullet} **10% off** · rare`,
        `${e.starBullet} **50% off** · legendary`,
        "",
        `${e.giftBullet} Every order also gets a **Christmas-themed freebie** at the end of the order, picked by your designer.`,
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      [
        `### ${e.calendar} How it works`,
        `**01** Make sure you have the **${roleName}** role.`,
        "**02** Tap **Spin the Wheel** — one try per member.",
        "**03** Your discount is applied to your **current order**.",
        "**04** You will also be given a **freebie at the end of the order**.",
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      [
        `### ${e.member} Eligibility`,
        `${e.snowflakeBullet} ${roleName} members only`,
        `${e.snowflakeBullet} One spin per member`,
        `${e.snowflakeBullet} Staff post this panel with \`/spin panel\``,
        "",
        `-# ${e.snowflake} Good luck · Verdant Customs`,
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(
      button("spin:start", "Spin the Wheel", ButtonStyle.Success, {
        emoji: e.tree,
      }),
      button("spin:status", "My Spin", ButtonStyle.Secondary, {
        emoji: e.gift,
      })
    )
  );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
  };
}

/* --------------------------------------------------------------- portfolio */

function portfolioEmbed(item, { page, totalPages, category }) {
  return brandEmbed({
    title: item.title,
    description: withWatermark(item.description || "No description provided."),
    image: item.image_url,
    fields: [
      { name: "Category", value: item.category || "Uncategorised", inline: true },
      { name: "Added by", value: `<@${item.created_by}>`, inline: true },
      { name: "Page", value: `${page} / ${totalPages}`, inline: true },
      { name: "Viewing", value: category || "All categories", inline: false },
    ],
    color: COLORS.deepGreen,
  });
}

function portfolioControls(page, totalPages) {
  return row(
    button("portfolio:page:" + (page - 1), "Previous", ButtonStyle.Secondary, {
      disabled: page <= 1,
      emoji: "◀️",
    }),
    button("portfolio:page:" + (page + 1), "Next", ButtonStyle.Secondary, {
      disabled: page >= totalPages,
      emoji: "▶️",
    })
  );
}

/* -------------------------------------------------------- QC and showcase */

function qcReviewEmbed(submission) {
  return brandEmbed({
    title: `QC · ${submission.title}`,
    description: submission.notes || "No additional notes were provided.",
    image: submission.image_url,
    fields: [
      { name: "Submitted by", value: `<@${submission.user_id}>`, inline: true },
      { name: "Status", value: reviewLabel(submission.status), inline: true },
      {
        name: "Reviewed by",
        value: submission.reviewer_id ? `<@${submission.reviewer_id}>` : "Not reviewed",
        inline: true,
      },
    ],
    color: submission.status === "approved" ? COLORS.brightGreen : COLORS.deepGreen,
  });
}

function qcControls(id, disabled) {
  return row(
    button(`qc:approve:${id}`, "Approve", ButtonStyle.Success, { disabled, emoji: "✅" }),
    button(`qc:reject:${id}`, "Reject", ButtonStyle.Danger, { disabled, emoji: "✖️" })
  );
}

function showcaseReviewEmbed(submission) {
  return brandEmbed({
    title: "Showcase Review",
    description: submission.description,
    image: submission.image_url,
    fields: [
      { name: "Submitted by", value: `<@${submission.user_id}>`, inline: true },
      { name: "Status", value: reviewLabel(submission.status), inline: true },
      {
        name: "Reviewed by",
        value: submission.reviewer_id ? `<@${submission.reviewer_id}>` : "Not reviewed",
        inline: true,
      },
    ],
    color: submission.status === "approved" ? COLORS.brightGreen : COLORS.deepGreen,
  });
}

function showcaseControls(id, disabled) {
  return row(
    button(`showcase:approve:${id}`, "Approve", ButtonStyle.Success, { disabled, emoji: "✅" }),
    button(`showcase:reject:${id}`, "Reject", ButtonStyle.Danger, { disabled, emoji: "✖️" })
  );
}

function showcasePublicEmbed(submission) {
  return brandEmbed({
    title: "Showcase",
    description: withWatermark(submission.description),
    image: submission.image_url,
    fields: [{ name: "Created by", value: `<@${submission.user_id}>`, inline: true }],
    color: COLORS.brightGreen,
  });
}

/* -------------------------------------------------------------- suggestions */

function suggestionEmbed(suggestion, counts) {
  return brandEmbed({
    title: "Suggestion",
    description: suggestion.content,
    fields: [
      { name: "Submitted by", value: `<@${suggestion.user_id}>`, inline: true },
      { name: "👍 Upvotes", value: String(counts.up), inline: true },
      { name: "👎 Downvotes", value: String(counts.down), inline: true },
    ],
    color: COLORS.deepGreen,
  });
}

function suggestionControls(id, counts, disabled = false) {
  return row(
    button(`suggest:up:${id}`, `👍 ${counts.up}`, ButtonStyle.Success, { disabled }),
    button(`suggest:down:${id}`, `👎 ${counts.down}`, ButtonStyle.Secondary, { disabled })
  );
}

/* ---------------------------------------------------- feedback and assets */

function feedbackEmbed(entry) {
  return brandEmbed({
    title: "New Feedback",
    description: entry.content,
    fields: [
      { name: "Rating", value: "⭐".repeat(entry.rating), inline: true },
      { name: "Submitted by", value: `<@${entry.user_id}>`, inline: true },
      { name: "Received", value: `<t:${Math.floor(entry.created_at / 1000)}:F>`, inline: true },
    ],
    color: entry.rating >= 4 ? COLORS.brightGreen : COLORS.deepGreen,
  });
}

function freeReleaseEmbed({ title, description, imageUrl, link, userId }) {
  const embed = brandEmbed({
    title,
    description: description || "A free asset from Verdant Customs. Download it from the button below.",
    image: imageUrl,
    fields: [{ name: "Released by", value: `<@${userId}>`, inline: true }],
    color: COLORS.brightGreen,
  });
  return { embeds: [embed], components: [row(linkButton("Download", link))] };
}

function joinEmbed({ user, guild, message, memberCount }) {
  return brandEmbed({
    title: `Welcome to ${guild.name}`,
    description: message,
    thumbnail: user.displayAvatarURL({ size: 256 }),
    fields: [
      { name: "Member", value: `${user}`, inline: true },
      { name: "Member count", value: `#${memberCount}`, inline: true },
      { name: "Account created", value: `<t:${Math.floor(user.createdTimestamp / 1000)}:R>`, inline: true },
    ],
    color: COLORS.brightGreen,
  });
}

/* --------------------------------------------------------------- log embeds */

function infractionLogEmbed({ type, user, moderator, reason, createdAt }) {
  return brandEmbed({
    title: `Infraction · ${type}`,
    fields: [
      { name: "User", value: `${user} (${user.id})`, inline: true },
      { name: "Moderator", value: `${moderator} (${moderator.id})`, inline: true },
      { name: "Type", value: type, inline: true },
      { name: "Reason", value: reason, inline: false },
      { name: "Logged", value: `<t:${Math.floor(createdAt / 1000)}:F>`, inline: true },
    ],
    color: COLORS.deepGreen,
  });
}

function promotionLogEmbed({ member, role, moderator, reason }) {
  return brandEmbed({
    title: "Promotion",
    fields: [
      { name: "Member", value: `${member} (${member.id})`, inline: true },
      { name: "Role", value: `<@&${role.id}>`, inline: true },
      { name: "Promoted by", value: `${moderator} (${moderator.id})`, inline: true },
      { name: "Reason", value: reason, inline: false },
    ],
    color: COLORS.brightGreen,
  });
}

function blacklistLogEmbed({ action, user, moderator, reason }) {
  return brandEmbed({
    title: `Blacklist · ${action === "add" ? "Added" : "Removed"}`,
    fields: [
      { name: "User", value: `${user} (${user.id})`, inline: true },
      { name: "Moderator", value: `${moderator} (${moderator.id})`, inline: true },
      { name: "Reason", value: reason, inline: false },
    ],
    color: action === "add" ? COLORS.deepGreen : COLORS.brightGreen,
  });
}

module.exports = {
  blacklistLogEmbed,
  brandEmbed,
  button,
  COLORS,
  EMOJI,
  discountSpinPanel,
  divider,
  errorEmbed,
  feedbackEmbed,
  formatDuration,
  freeReleaseEmbed,
  getBannerUrl,
  giveawayAnnouncement,
  giveawayBannerUrl,
  giveawayEmbed,
  giveawayPanel,
  giveawayRequirementLines,
  giveawayRequirementsEmbed,
  infoEmbed,
  infractionLogEmbed,
  isValidHttpUrl,
  joinEmbed,
  linkButton,
  noticePayload,
  orderControls,
  orderEmbed,
  orderPanel,
  orderPublicEmbed,
  packagesEmbed,
  parseDuration,
  paymentPanel,
  portfolioControls,
  portfolioEmbed,
  promotionLogEmbed,
  qcControls,
  qcReviewEmbed,
  respond,
  respondError,
  respondSuccess,
  reviewLabel,
  row,
  showcaseControls,
  showcasePublicEmbed,
  showcaseReviewEmbed,
  STATUS_CHOICES,
  STATUS_EMOJI,
  STATUS_LABELS,
  statusEmoji,
  statusLabel,
  successEmbed,
  suggestionControls,
  suggestionEmbed,
  text,
  ticketControls,
  ticketPanel,
  ticketWelcomeEmbed,
  truncate,
  v2,
  v2Ephemeral,
  verifyPanel,
  withWatermark,
};
