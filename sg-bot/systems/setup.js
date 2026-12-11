"use strict";

const { ChannelType, PermissionFlagsBits } = require("discord.js");
const { LAYOUT, ROLE_NAMES } = require("../config");
const store = require("../data");
const ui = require("../ui");
const { dockVerifyUrl } = require("../roblox");

const ROLE_STYLES = Object.freeze({
  [ROLE_NAMES.founder]: { colors: { primaryColor: 0xe81d1e }, hoist: true, mentionable: false },
  [ROLE_NAMES.management]: { colors: { primaryColor: 0x3b82f6 }, hoist: true, mentionable: false },
  [ROLE_NAMES.designer]: { colors: { primaryColor: 0xa855f7 }, hoist: true, mentionable: false },
  [ROLE_NAMES.support]: { colors: { primaryColor: 0x38bdf8 }, hoist: true, mentionable: false },
  [ROLE_NAMES.packer]: { colors: { primaryColor: 0xf59e0b }, hoist: true, mentionable: false },
  [ROLE_NAMES.premium]: { colors: { primaryColor: 0xe81d1e }, hoist: true, mentionable: false },
  [ROLE_NAMES.verified]: { colors: { primaryColor: 0x22c55e }, hoist: true, mentionable: false },
  [ROLE_NAMES.customer]: { colors: { primaryColor: 0x6b7280 }, hoist: false, mentionable: false },
});

const P = PermissionFlagsBits;

const READ_ALLOW = [P.ViewChannel, P.ReadMessageHistory];
const OPEN_ALLOW = [
  P.ViewChannel,
  P.ReadMessageHistory,
  P.SendMessages,
  P.AttachFiles,
  P.AddReactions,
  P.UseExternalEmojis,
];
const STAFF_ALLOW = [
  P.ViewChannel,
  P.ReadMessageHistory,
  P.SendMessages,
  P.AttachFiles,
  P.AddReactions,
  P.UseExternalEmojis,
  P.ManageMessages,
  P.EmbedLinks,
];

function overwrite(id, allow = [], deny = []) {
  return { id, allow, deny };
}

function publicOverwrites(guild, staffRoles, { readOnly = false } = {}) {
  const overwrites = [
    overwrite(guild.roles.everyone.id, readOnly ? READ_ALLOW : OPEN_ALLOW),
  ];
  for (const role of staffRoles) overwrites.push(overwrite(role.id, STAFF_ALLOW));
  return overwrites;
}

function staffOverwrites(guild, staffRoles) {
  return [
    overwrite(guild.roles.everyone.id, [], [P.ViewChannel]),
    ...staffRoles.map(role => overwrite(role.id, STAFF_ALLOW)),
  ];
}

/** Read for everyone, posting only once the member holds Verified. */
function communityOverwrites(guild, staffRoles, verifiedRole) {
  const overwrites = [
    overwrite(guild.roles.everyone.id, READ_ALLOW, [
      P.SendMessages,
      P.SendMessagesInThreads,
      P.CreatePublicThreads,
      P.CreatePrivateThreads,
    ]),
  ];
  if (verifiedRole) overwrites.push(overwrite(verifiedRole.id, OPEN_ALLOW));
  for (const role of staffRoles) overwrites.push(overwrite(role.id, STAFF_ALLOW));
  return overwrites;
}

async function ensureRole(guild, name) {
  const style = ROLE_STYLES[name] || {};
  let role = guild.roles.cache.find(item => item.name.toLowerCase() === name.toLowerCase());
  if (role) {
    const patch = {};
    const current = role.colors?.primaryColor ?? role.color;
    if (style.colors && current !== style.colors.primaryColor) patch.colors = style.colors;
    if (style.hoist !== undefined && role.hoist !== style.hoist) patch.hoist = style.hoist;
    if (style.mentionable !== undefined && role.mentionable !== style.mentionable) {
      patch.mentionable = style.mentionable;
    }
    if (Object.keys(patch).length) await role.edit(patch).catch(() => null);
    return role;
  }
  return guild.roles.create({ name, ...style, reason: "SG's Studios setup" });
}

async function ensureCategory(guild, name, overwrites, renameFrom) {
  let category = guild.channels.cache.find(
    channel => channel.type === ChannelType.GuildCategory && channel.name === name
  );
  if (!category && renameFrom) {
    category = guild.channels.cache.find(
      channel => channel.type === ChannelType.GuildCategory && channel.name === renameFrom
    );
    if (category) await category.setName(name).catch(() => null);
  }
  if (category) {
    await category.permissionOverwrites.set(overwrites).catch(() => null);
    return category;
  }
  return guild.channels.create({
    name,
    type: ChannelType.GuildCategory,
    permissionOverwrites: overwrites,
    reason: "SG's Studios setup",
  });
}

async function ensureTextChannel(guild, name, parent, overwrites, topic, renameFrom) {
  let channel = guild.channels.cache.find(
    item => item.type === ChannelType.GuildText && item.name.toLowerCase() === name.toLowerCase()
  );

  if (!channel && renameFrom) {
    channel = guild.channels.cache.find(
      item => item.type === ChannelType.GuildText && item.name.toLowerCase() === renameFrom.toLowerCase()
    );
    if (channel) await channel.setName(name).catch(() => null);
  }

  if (channel) {
    if (parent && channel.parentId !== parent.id) {
      await channel.setParent(parent.id, { lockPermissions: false }).catch(() => null);
    }
    await channel.permissionOverwrites.set(overwrites).catch(() => null);
    if (topic && channel.topic !== topic) await channel.setTopic(topic).catch(() => null);
    return channel;
  }

  return guild.channels.create({
    name,
    type: ChannelType.GuildText,
    parent: parent?.id,
    topic,
    permissionOverwrites: overwrites,
    reason: "SG's Studios setup",
  });
}

async function cleanupExtras(guild, previous, layout) {
  const keepChannels = new Set(Object.values(layout.channels));
  const keepCategories = new Set(Object.values(layout.categories));
  const deleteChannels = new Set();
  const deleteCategories = new Set();

  if (previous?.channels) {
    for (const id of Object.values(previous.channels)) {
      if (!keepChannels.has(id)) deleteChannels.add(id);
    }
  }
  if (previous?.categories) {
    for (const id of Object.values(previous.categories)) {
      if (!keepCategories.has(id)) deleteCategories.add(id);
    }
  }

  for (const channel of guild.channels.cache.values()) {
    if (
      channel.type === ChannelType.GuildCategory &&
      ["Text Channels", "Voice Channels"].includes(channel.name)
    ) {
      for (const child of channel.children.cache.values()) deleteChannels.add(child.id);
      deleteCategories.add(channel.id);
    }
  }

  for (const id of deleteChannels) {
    const channel = guild.channels.cache.get(id);
    if (!channel || channel.type === ChannelType.GuildCategory) continue;
    await channel.delete("SG's Studios layout update").catch(() => null);
  }

  for (const id of deleteCategories) {
    const category = guild.channels.cache.get(id);
    if (category) await category.delete("SG's Studios layout update").catch(() => null);
  }
}

/** Look up which panel key (if any) already owns a message. */
function panelOwner(messageId, exceptKey) {
  const panels = store.data?.settings?.panels || {};
  return Object.keys(panels).find(
    name =>
      name !== exceptKey &&
      panels[name]?.messageId === messageId &&
      panels[name]?.channelId
  );
}

async function upsertPanel(channel, key, payload) {
  const existing = store.panel(key);
  if (
    existing?.channelId &&
    existing.channelId !== channel.id &&
    !panelOwner(existing.messageId, key)
  ) {
    // The panel moved to another channel in a later layout version. Remove the
    // old copy so the same panel is never posted twice. A message that another
    // panel still points at is left alone.
    const previous = await channel.guild.channels
      .fetch(existing.channelId)
      .catch(() => null);
    const stale = previous?.isTextBased()
      ? await previous.messages.fetch(existing.messageId).catch(() => null)
      : null;
    if (stale) await stale.delete().catch(() => null);
  }
  if (existing?.messageId && existing.channelId === channel.id) {
    const message = await channel.messages.fetch(existing.messageId).catch(() => null);
    if (message) {
      await message.edit({
        components: payload.components,
        allowedMentions: payload.allowedMentions,
      });
      return message;
    }
  }

  // Data files are ephemeral on the web host, so the stored message id can be
  // lost on a deploy. Reuse the newest matching panel instead of stacking a
  // duplicate under the old one — but never steal a message another panel owns.
  const recent = await channel.messages.fetch({ limit: 25 }).catch(() => null);
  const reusable = recent
    ?.filter(message => message.author?.id === channel.client?.user?.id)
    .filter(message => message.components?.length > 0)
    .find(message => !panelOwner(message.id, key));
  if (reusable) {
    await reusable
      .edit({ components: payload.components, allowedMentions: payload.allowedMentions })
      .catch(() => null);
    store.setPanel(key, { channelId: channel.id, messageId: reusable.id });
    return reusable;
  }

  const message = await channel.send(payload);
  store.setPanel(key, { channelId: channel.id, messageId: message.id });
  return message;
}

function staffSummary() {
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const ledger = require("./ledger");
  const week = ledger.stats({ since: weekAgo });
  const unpaid = ledger.rows({ paid: false });
  return {
    openOrders: store.data.orders.filter(order => ["pending", "claimed", "in_progress"].includes(order.status)).length,
    pendingPayments: store.data.payments.filter(payment => payment.status === "pending").length,
    openTickets: store.data.support.filter(ticket => ticket.status === "open").length,
    completedWeek: store.data.orders.filter(
      order => order.status === "completed" && (order.updatedAt || order.createdAt) >= weekAgo
    ).length,
    revenueWeek: week.gross,
    unpaidPayouts: unpaid.reduce((sum, row) => sum + row.amount, 0),
  };
}

async function postPanels(guild) {
  const layout = store.layout();
  if (!layout?.channels) {
    throw new Error("Run `/setup` before posting panels.");
  }

  const statusMap = store.serviceStatus();
  const channels = layout.channels;
  const posted = [];

  const definitions = [
    ["dashboard", channels.home, ui.dashboardPanel(layout, statusMap)],
    ["verify", channels.verify, ui.verifyPanel(dockVerifyUrl())],
    ["store", channels.store, ui.storePanel()],
    ["packages", channels.packages || channels.store, ui.packagesPanel()],
    ["supporters", channels.supporters, ui.supportersPanel(store.data.orders)],
    ["newsletter", channels.newsletter, ui.newsletterPanel()],
    ["community", channels.community, ui.communityPanel()],
    ["events", channels.events, ui.eventsPanel()],
    ["order", channels.services, ui.orderPanel(layout, statusMap)],
    ["course", channels.course, ui.coursePanel()],
    ["review", channels.feedback, ui.reviewPanel()],
    ["portfolio", channels.portfolio, ui.portfolioPanel()],
    ["commands", channels.commands, ui.commandsPanel()],
    ["support", channels.support, ui.supportPanel()],
    ["careers", channels.careers, ui.careersPanel()],
    ["staff", channels.staffChat, ui.staffPanel(staffSummary())],
  ];

  for (const [key, channelId, payload] of definitions) {
    if (!channelId) continue;
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) continue;
    await upsertPanel(channel, key, payload);
    posted.push(key);
  }

  return posted;
}

async function setupGuild(guild) {
  const previous = store.layout();

  const roles = {
    founder: await ensureRole(guild, ROLE_NAMES.founder),
    management: await ensureRole(guild, ROLE_NAMES.management),
    designer: await ensureRole(guild, ROLE_NAMES.designer),
    support: await ensureRole(guild, ROLE_NAMES.support),
    packer: await ensureRole(guild, ROLE_NAMES.packer),
    premium: await ensureRole(guild, ROLE_NAMES.premium),
    verified: await ensureRole(guild, ROLE_NAMES.verified),
    customer: await ensureRole(guild, ROLE_NAMES.customer),
  };
  const staffRoles = [roles.founder, roles.management, roles.designer, roles.support];

  const readOnlyPublic = () => publicOverwrites(guild, staffRoles, { readOnly: true });
  const openPublic = () => publicOverwrites(guild, staffRoles);
  const staffOnly = () => staffOverwrites(guild, staffRoles);

  const categories = {
    home: await ensureCategory(guild, LAYOUT.categories.home, readOnlyPublic(), "🏠・HOME"),
    studio: await ensureCategory(
      guild,
      LAYOUT.categories.studio,
      readOnlyPublic(),
      "🎨・SG'S STUDIOS"
    ),
    marketplace: await ensureCategory(
      guild,
      LAYOUT.categories.marketplace,
      readOnlyPublic(),
      "🛍️・MARKETPLACE"
    ),
    community: await ensureCategory(
      guild,
      LAYOUT.categories.community,
      openPublic(),
      "💬・COMMUNITY"
    ),
    orders: await ensureCategory(
      guild,
      LAYOUT.categories.orders,
      staffOnly(),
      "🧾・ORDER TICKETS"
    ),
    support: await ensureCategory(
      guild,
      LAYOUT.categories.support,
      readOnlyPublic(),
      "🎫・SUPPORT TICKETS"
    ),
  };

  const channels = {};
  const definitions = [
    ["home", LAYOUT.channels.home, categories.home, true, "Start here — verify and order.", "dashboard"],
    ["verify", LAYOUT.channels.verify, categories.home, true, "Verify your Roblox account to unlock orders."],
    ["store", LAYOUT.channels.store, categories.home, true, "Clothing packages and prices."],
    ["packages", LAYOUT.channels.packages, categories.marketplace, true, "Bundles and add-ons."],
    ["supporters", LAYOUT.channels.supporters, categories.home, true, "Customers who support the studio.", "suggestions"],
    ["newsletter", LAYOUT.channels.newsletter, categories.studio, true, "Studio news and updates.", "announcements"],
    ["community", LAYOUT.channels.community, categories.studio, true, "Community updates and events.", "welcome"],
    ["events", LAYOUT.channels.events, categories.studio, true, "Events, giveaways and drops."],
    ["services", LAYOUT.channels.services, categories.marketplace, true, "Clothing services and prices.", "order-here"],
    ["course", LAYOUT.channels.course, categories.marketplace, true, "Learn clothing design with SG's Studios."],
    ["feedback", LAYOUT.channels.feedback, categories.marketplace, true, "Customer reviews.", "reviews"],
    ["portfolio", LAYOUT.channels.portfolio, categories.marketplace, true, "Our best work.", "vouch"],
    ["chat", LAYOUT.channels.chat, categories.community, false, "General chat.", "general"],
    ["media", LAYOUT.channels.media, categories.community, false, "Share your designs and fits."],
    ["commands", LAYOUT.channels.commands, categories.community, true, "Bot commands."],
    ["support", LAYOUT.channels.support, categories.support, true, "Open a support ticket."],
    ["careers", LAYOUT.channels.careers, categories.support, true, "Work with SG's Studios."],
    ["staffChat", LAYOUT.channels.staffChat, categories.orders, false, "Staff chat and alerts.", null, true],
    ["orderLogs", LAYOUT.channels.orderLogs, categories.orders, true, "Order activity log.", null, true],
    ["botLogs", LAYOUT.channels.botLogs, categories.orders, true, "Bot and command log.", null, true],
  ];

  for (const [key, name, parent, readOnly, topic, renameFrom, privateChannel] of definitions) {
    const perms = privateChannel
      ? staffOnly()
      : key === "chat" || key === "media"
        ? communityOverwrites(guild, staffRoles, roles.verified)
        : publicOverwrites(guild, staffRoles, { readOnly });
    channels[key] = await ensureTextChannel(guild, name, parent, perms, topic, renameFrom);
  }

  const layout = {
    version: LAYOUT.version,
    roles: {
      founder: roles.founder.id,
      management: roles.management.id,
      designer: roles.designer.id,
      support: roles.support.id,
      packer: roles.packer.id,
      premium: roles.premium.id,
      verified: roles.verified.id,
      customer: roles.customer.id,
    },
    categories: {
      home: categories.home.id,
      studio: categories.studio.id,
      marketplace: categories.marketplace.id,
      community: categories.community.id,
      orders: categories.orders.id,
      support: categories.support.id,
    },
    channels: Object.fromEntries(Object.entries(channels).map(([key, channel]) => [key, channel.id])),
  };

  store.setLayout(layout);
  // Only remove leftovers we can prove are ours: with no previous layout the
  // data file was reset and every channel in the guild is somebody's choice.
  if (previous) await cleanupExtras(guild, previous, layout);
  const panels = await postPanels(guild);

  return {
    roles: Object.values(ROLE_NAMES),
    channels: Object.values(channels),
    panels,
    categories: Object.values(categories).map(category => category.name),
  };
}

/**
 * Build or refresh the server without a slash command.
 *
 * The web host keeps its JSON store on an ephemeral disk, so after every deploy
 * the saved layout is gone. Rebuilding is idempotent: roles and channels are
 * matched by name and panels reuse their existing message.
 */
async function autoSetup(guild, { force = false } = {}) {
  const current = store.layout();
  const upToDate =
    current?.channels &&
    (current.version || 0) >= (LAYOUT.version || 0) &&
    guild.channels.cache.has(current.channels.home || "");
  if (upToDate && !force) return null;

  console.log(`[setup] Building "${guild.name}" (layout v${LAYOUT.version}).`);
  const result = await setupGuild(guild);
  console.log(`[setup] Ready: ${result.channels.length} channels, ${result.panels.length} panels.`);
  return result;
}

module.exports = {
  setupGuild,
  postPanels,
  upsertPanel,
  autoSetup,
};
