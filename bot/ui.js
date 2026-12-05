"use strict";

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
  const payload = { embeds: [embed] };
  if (ephemeral) payload.flags = MessageFlags.Ephemeral;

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

/* ------------------------------------------------------------------ buttons */

function button(customId, label, style = ButtonStyle.Secondary, options = {}) {
  const builder = new ButtonBuilder()
    .setCustomId(customId)
    .setLabel(truncate(label, 80))
    .setStyle(style);
  if (options.emoji) builder.setEmoji(options.emoji);
  if (options.disabled) builder.setDisabled(true);
  return builder;
}

function linkButton(label, url) {
  return new ButtonBuilder()
    .setLabel(truncate(label, 80))
    .setStyle(ButtonStyle.Link)
    .setURL(url);
}

function row(...components) {
  return new ActionRowBuilder().addComponents(...components);
}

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

/* --------------------------------------------------------------- giveaways */

function giveawayRequirementLines(giveaway) {
  const lines = [];
  if (giveaway.require_verified) lines.push("Be a verified member");
  if (Number(giveaway.require_messages) > 0) {
    lines.push(`Have sent **${Number(giveaway.require_messages)}+ valid messages** (not spam) in the whole server`);
  }
  if (giveaway.require_roblox_group) lines.push("Be part of the Verdant Customs Roblox group (https://www.roblox.com/communities/44727467/Verdant-Customs#!/about)");
  if (giveaway.required_role) lines.push(`Have the <@&${giveaway.required_role}> role`);
  lines.push("Have invited **3+ friends** to the server (manual verification)");
  return lines;
}

function giveawayEmbed(giveaway, entryCount) {
  const active = giveaway.status === "active";
  const awaiting = giveaway.status === "awaiting";
  let winners = [];
  try {
    winners = giveaway.winners ? JSON.parse(giveaway.winners) : [];
  } catch {
    winners = [];
  }

  const requirements = giveawayRequirementLines(giveaway);
  const winnerMode = giveaway.winner_mode === "manual"
    ? "Chosen by the host from real entries"
    : "Random draw from real entries";

  const container = new ContainerBuilder().setAccentColor(active ? COLORS.brightGreen : COLORS.deepGreen);
  const divider = () => new SeparatorBuilder().setSpacing(2).setDivider(true);

  // Banner image at top
  const bannerUrl = giveaway.banner_url || giveawayBannerUrl();
  if (bannerUrl) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(bannerUrl))
    );
  }

  // Title section
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`# 🎁 ${giveaway.prize}`)
  );

  // Status & timing
  const statusLines = active
    ? [
        `⏳ Ends <t:${Math.floor(giveaway.ends_at / 1000)}:R> · <t:${Math.floor(giveaway.ends_at / 1000)}:f>`,
        `👤 Hosted by <@${giveaway.host_id || "0"}>`,
      ]
    : awaiting
      ? [
          "⏳ Entries closed — host is choosing winner(s) from real entries",
          `👤 Hosted by <@${giveaway.host_id || "0"}>`,
        ]
      : [
          "✅ Giveaway ended",
          `👤 Hosted by <@${giveaway.host_id || "0"}>`,
        ];

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(statusLines.join("\n"))
  );

  container.addSeparatorComponents(divider());

  // Stats section
  const statsLines = [
    `🏆 **Winners:** ${giveaway.winners_count}`,
    `🎫 **Entries:** ${entryCount}`,
    `🎲 **Selection:** ${winnerMode}`,
  ];
  if (giveaway.robux_amount) {
    statsLines.push(`💰 **Robux Value:** ${giveaway.robux_amount}`);
  }

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(statsLines.join("\n"))
  );

  container.addSeparatorComponents(divider());

  // Requirements section
  const reqLines = requirements.length
    ? requirements.map(line => `• ${line}`).join("\n")
    : "Everyone can enter";
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`**Requirements:**\n${reqLines}`)
  );

  // Winners (if ended)
  if (winners.length) {
    container.addSeparatorComponents(divider());
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `🏆 **Winner(s):** ${winners.map(id => `<@${id}>`).join(", ")}`
      )
    );
  }

  // Footer
  const footerText = giveaway.footer || brandFooter();
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`-# ${footerText}`)
  );

  // Buttons
  container.addActionRowComponents(
    row(
      button(`giveaway:enter:${giveaway.id}`, active ? "Join Giveaway" : "Giveaway Ended", ButtonStyle.Success, {
        disabled: !active,
        emoji: "🎁",
      }),
      button(`giveaway:requirements:${giveaway.id}`, "Requirements", ButtonStyle.Secondary, {
        emoji: "📋",
      })
    )
  );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
  };
}

function giveawayRequirementsEmbed(giveaway) {
  const requirements = giveawayRequirementLines(giveaway);
  const lines = requirements.length ? requirements.map(line => `• ${line}`).join("\n") : "Everyone can enter";

  const container = new ContainerBuilder().setAccentColor(COLORS.deepGreen);
  const divider = () => new SeparatorBuilder().setSpacing(2).setDivider(true);

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`**Requirements · ${giveaway.prize}**\n${lines}`)
  );

  container.addSeparatorComponents(divider());

  container.addActionRowComponents(
    row(
      button(`giveaway:requirements:${giveaway.id}`, "View Requirements", ButtonStyle.Secondary, {
        emoji: "📋",
      })
    )
  );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
  };
}

/* -------------------------------------------------------------- giveaways */

/*
 * Server emoji IDs are stable for this guild. If an emoji is ever re-uploaded,
 * the fallback character keeps the panel readable instead of showing a broken
 * <:name:0> tag.
 */
const GIVEAWAY_EMOJI = Object.freeze({
  snowflake: ["xmas_snowflake", "❄️", "1577577962755072102"],
  tree: ["xmas_tree", "🎄", "1577577994052968560"],
  star: ["xmas_star", "⭐", "1577577981251944508"],
  bells: ["xmas_bells", "🔔", "1577935324800229376"],
  gift: ["xmas_gift", "🎁", "1577577812989050900"],
  giftBullet: ["xmas_gift_bullet", "🎁", "1577935375911882893"],
  starBullet: ["xmas_star_bullet", "⭐", "1577935447307591803"],
  calendarBullet: ["xmas_calendar_bullet", "📅", "1577935339581079604"],
  snowflakeBullet: ["xmas_snowflake_bullet", "❄️", "1577935438331510934"],
  ornamentBullet: ["xmas_ornament_bullet", "🔮", "1577935404542337074"],
  candyCaneBullet: ["xmas_candy_cane_bullet", "🍬", "1577935352818045048"],
  holly: ["xmas_holly", "🌿", "1577577846078177321"],
  santa: ["xmas_santa", "🎅", "1577577940462342174"],
  snowman: ["xmas_snowman", "⛄", "1577577972104429718"],
  snowglobe: ["xmas_snowglobe", "🔮", "1577577967129726977"],
  party: ["xmas_party_hat", "🥳", "1577577926474338324"],
  bauble: ["xmas_bauble", "🔴", "1577935315492929606"],
  wreath: ["xmas_wreath", "🌿", "1577577998117507082"],
  reindeer: ["xmas_reindeer", "🦌", "1577577936482078871"],
  treeBullet: ["xmas_tree_bullet", "🎄", "1577935457436696618"],
});

function giveawayEmoji(key) {
  const entry = GIVEAWAY_EMOJI[key];
  if (!entry) return "";
  const [name, fallback, id] = entry;
  return id ? `<:${name}:${id}>` : fallback;
}

function giveawayStickerUrl(key) {
  const entry = GIVEAWAY_EMOJI[key];
  return entry && entry[2] ? `https://cdn.discordapp.com/emojis/${entry[2]}.png` : null;
}

function giveawayBannerUrl() {
  const configured = (getSetting("giveaway_banner_url", "") || "").trim();
  return isValidHttpUrl(configured) ? configured : "";
}

function giveawayPanel() {
  const container = new ContainerBuilder().setAccentColor(COLORS.deepGreen);
  const divider = () => new SeparatorBuilder().setSpacing(2).setDivider(true);

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      [
        "# 🎁 Giveaway Control Panel",
        "✨ **Real giveaways for the community.**",
        "-# 🌿 Verdant Customs",
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      [
        "### 🎯 What you can set",
        "• **Target channel** · any channel the bot can post in",
        "• **Prize and Robux value** · what the winner gets",
        "• **Duration and winners** · minutes, hours or days",
        "• **Requirements** · verified, active in general, Roblox group",
        "• **Banner and footer** · keep every post on-brand",
        "• **Winner mode** · random draw or host pick from real entries",
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      [
        "### 📋 How it works",
        "**01** Choose the channel and fill in the prize details.",
        "**02** The bot posts a branded giveaway with **Join Giveaway** and **Requirements** buttons.",
        "**03** Entries are recorded. The winner is drawn at random — or picked by the host from the people who entered.",
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      [
        "### ✅ Real entries only",
        "Every entry is stored. Winners come from real entries — no fake entries and no hidden selection.",
        "-# General giveaways · separate from The 12 Days of Winter",
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(
      button("giveaway:panel:create", "Create Giveaway", ButtonStyle.Success, { emoji: "🎁" }),
      button("giveaway:panel:active", "Active Giveaways", ButtonStyle.Secondary, { emoji: "📋" }),
      button("giveaway:panel:help", "How It Works", ButtonStyle.Secondary, { emoji: "❓" })
    )
  );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
  };
}

/* ------------------------------------------------------- discount spin panel */

function discountSpinPanel() {
  const container = new ContainerBuilder().setAccentColor(COLORS.deepGreen);
  const divider = () => new SeparatorBuilder().setSpacing(2).setDivider(true);

  const e = {
    tree: "<:xmas_tree:1577577994052968560>",
    gift: "<:xmas_gift:1577577812989050900>",
    giftBullet: "<:xmas_gift_bullet:1577935375911882893>",
    starBullet: "<:xmas_star_bullet:1577935447307591803>",
    snowflake: "<:xmas_snowflake:1577577962755072102>",
    snowflakeBullet: "<:xmas_snowflake_bullet:1577935438331510934>",
    sparkle: "<:xmas_sparkle:1577577976474763264>",
    member: "<:member:1577592952883253270>",
    calendar: "<:xmas_calendar:1577577775144116224>",
    wreath: "<:xmas_wreath:1577577998117507082>",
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
        "**01** Make sure you have the **Community Member** role.",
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
        `${e.snowflakeBullet} Community members only`,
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
  COLORS,
  STATUS_LABELS,
  STATUS_CHOICES,
  STATUS_EMOJI,
  truncate,
  isValidHttpUrl,
  formatDuration,
  parseDuration,
  statusLabel,
  statusEmoji,
  reviewLabel,
  withWatermark,
  getBannerUrl,
  brandEmbed,
  successEmbed,
  errorEmbed,
  infoEmbed,
  respond,
  respondError,
  respondSuccess,
  button,
  linkButton,
  row,
  ticketPanel,
  ticketWelcomeEmbed,
  ticketControls,
  verifyPanel,
  orderPanel,
  orderEmbed,
  orderControls,
  orderPublicEmbed,
  paymentPanel,
  packagesEmbed,
  giveawayEmbed,
  giveawayPanel,
  giveawayRequirementsEmbed,
  discountSpinPanel,
  portfolioEmbed,
  portfolioControls,
  qcReviewEmbed,
  qcControls,
  showcaseReviewEmbed,
  showcaseControls,
  showcasePublicEmbed,
  suggestionEmbed,
  suggestionControls,
  feedbackEmbed,
  freeReleaseEmbed,
  joinEmbed,
  infractionLogEmbed,
  promotionLogEmbed,
  blacklistLogEmbed,
};
