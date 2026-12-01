"use strict";

const {
  ActionRowBuilder,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} = require("discord.js");
const { getSetting } = require("../config");
const db = require("../db");
const {
  COLORS,
  STATUS_CHOICES,
  brandEmbed,
  orderControls,
  orderEmbed,
  orderPublicEmbed,
  respond,
  respondError,
  respondSuccess,
  statusLabel,
} = require("../ui");
const { isStaff } = require("../permissions");
const { orderLog, logError } = require("../logging");

function normalizeRef(input) {
  const value = String(input || "").trim().toUpperCase();
  if (!value) return "";
  return value.startsWith("VC-") ? value : `VC-${value}`;
}

function orderChannelName(ref) {
  return `order-${ref.toLowerCase()}`;
}

function buildOverwrites(guild, customerId, staffRole) {
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: customerId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
      ],
    },
    {
      id: guild.client.user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.ManageMessages,
      ],
    },
  ];

  if (staffRole) {
    overwrites.push({
      id: staffRole.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ManageMessages,
      ],
    });
  }

  return overwrites;
}

async function logOrderEvent(guild, title, order, description, extraFields = []) {
  await orderLog(
    guild,
    brandEmbed({
      title,
      description,
      fields: [
        { name: "Order", value: order.ref, inline: true },
        { name: "Customer", value: `<@${order.user_id}>`, inline: true },
        {
          name: "Status",
          value: statusLabel(order.status, Boolean(order.closed_at)),
          inline: true,
        },
        { name: "Channel", value: order.channel_id ? `<#${order.channel_id}>` : "Unavailable", inline: true },
        ...extraFields,
      ],
      color: COLORS.deepGreen,
    })
  );
}

async function showOrderModal(interaction) {
  const modal = new ModalBuilder().setCustomId("order:create").setTitle("Place an Order");

  const service = new TextInputBuilder()
    .setCustomId("service")
    .setLabel("Service")
    .setPlaceholder("e.g. Vehicle livery, Discord graphics, Roblox clothing")
    .setStyle(TextInputStyle.Short)
    .setMinLength(2)
    .setMaxLength(100)
    .setRequired(true);

  const description = new TextInputBuilder()
    .setCustomId("description")
    .setLabel("What do you need?")
    .setPlaceholder("Describe the design, references, deadline and anything else useful.")
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(10)
    .setMaxLength(1000)
    .setRequired(true);

  const budget = new TextInputBuilder()
    .setCustomId("budget")
    .setLabel("Budget")
    .setPlaceholder("e.g. $25, £40 or 2,500 Robux")
    .setStyle(TextInputStyle.Short)
    .setMinLength(1)
    .setMaxLength(100)
    .setRequired(true);

  modal.addComponents(
    new ActionRowBuilder().addComponents(service),
    new ActionRowBuilder().addComponents(description),
    new ActionRowBuilder().addComponents(budget)
  );

  await interaction.showModal(modal);
}

async function handleCreate(interaction) {
  if (!interaction.inGuild() || !interaction.guild) {
    return respondError(interaction, "Orders can only be placed inside a server.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const guild = interaction.guild;
  const blacklisted = db.blacklist.get(guild.id, interaction.user.id);
  if (blacklisted) {
    return respondError(
      interaction,
      "You are blacklisted from placing orders. If you believe this is a mistake, contact a server administrator."
    );
  }

  const service = interaction.fields.getTextInputValue("service").trim();
  const description = interaction.fields.getTextInputValue("description").trim();
  const budget = interaction.fields.getTextInputValue("budget").trim();

  if (service.length < 2 || description.length < 10 || !budget) {
    return respondError(interaction, "Some of the order details are missing or too short. Please try again.");
  }

  let existing = db.orders.openFor(guild.id, interaction.user.id);
  if (existing) {
    const existingChannel = await guild.channels.fetch(existing.channel_id).catch(() => null);
    if (existingChannel) {
      return respond(
        interaction,
        brandEmbed({
          title: "Order Already Open",
          description: `You already have an open order: <#${existing.channel_id}> (**${existing.ref}**). Please continue there.`,
          color: COLORS.deepGreen,
        })
      );
    }
    db.orders.close(existing.id);
    existing = null;
  }

  const categoryId = getSetting("order_category", "");
  let parent = null;
  if (categoryId) {
    parent = await guild.channels.fetch(categoryId).catch(() => null);
    if (!parent || parent.type !== ChannelType.GuildCategory) {
      return respondError(
        interaction,
        "The configured order category no longer exists. Ask an administrator to run `/setup category`."
      );
    }
  }

  const staffRoleId = getSetting("staff_role", "");
  const staffRole = staffRoleId
    ? guild.roles.cache.get(staffRoleId) || (await guild.roles.fetch(staffRoleId).catch(() => null))
    : null;

  let order;
  try {
    order = db.orders.create({
      guildId: guild.id,
      userId: interaction.user.id,
      service: service.slice(0, 100),
      description: description.slice(0, 1000),
      budget: budget.slice(0, 100),
    });
  } catch (error) {
    logError("orders/create-record", error);
    return respondError(interaction, "The order could not be recorded. Please try again in a moment.");
  }

  let channel;
  try {
    channel = await guild.channels.create({
      name: orderChannelName(order.ref),
      type: ChannelType.GuildText,
      parent: parent ? parent.id : undefined,
      topic: `Verdant Customs order · ${order.ref} · ${interaction.user.id}`,
      permissionOverwrites: buildOverwrites(guild, interaction.user.id, staffRole),
      reason: `Order ${order.ref} placed by ${interaction.user.tag}`,
    });
  } catch (error) {
    logError("orders/create-channel", error);
    db.orders.remove(order.id);
    return respondError(
      interaction,
      "I could not create the order channel. Please make sure I have **Manage Channels** and try again."
    );
  }

  db.orders.setChannel(order.id, channel.id);
  order = db.orders.byId(order.id);

  try {
    const mentions = [`<@${interaction.user.id}>`];
    if (staffRole) mentions.push(`<@&${staffRole.id}>`);
    await channel.send({
      content: mentions.join(" "),
      embeds: [orderEmbed(order)],
      components: orderControls(order),
      allowedMentions: {
        users: [interaction.user.id],
        roles: staffRole ? [staffRole.id] : [],
      },
    });
  } catch (error) {
    logError("orders/welcome-message", error);
    db.orders.remove(order.id);
    await channel.delete("Order welcome message failed").catch(() => null);
    return respondError(interaction, "The order channel could not be prepared. Please try again.");
  }

  await logOrderEvent(
    guild,
    "Order Created",
    order,
    `${interaction.user} placed order **${order.ref}**.`,
    [
      { name: "Service", value: order.service, inline: true },
      { name: "Budget", value: order.budget, inline: true },
    ]
  );

  await respondSuccess(
    interaction,
    `Order **${order.ref}** created: <#${channel.id}>\nKeep all project discussion inside the order channel.`
  );
}

async function getOrderForInteraction(interaction, ref) {
  const order = db.orders.byRef(interaction.guildId, ref);
  if (!order) {
    await respondError(interaction, `No order with reference **${ref}** was found.`);
    return null;
  }
  if (order.channel_id !== interaction.channelId) {
    await respondError(interaction, "This order control does not belong to this channel.");
    return null;
  }
  return order;
}

async function refreshOrderMessage(interaction, order) {
  await interaction.update({
    embeds: [orderEmbed(order)],
    components: orderControls(order),
  });
}

async function handleClaim(interaction) {
  const ref = interaction.customId.split(":")[2];
  const order = await getOrderForInteraction(interaction, ref);
  if (!order) return;
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "Only staff can claim orders.");
  }
  if (order.closed_at) return respondError(interaction, "This order is already closed.");
  if (order.claimed_by) {
    return respondError(interaction, `This order is already claimed by <@${order.claimed_by}>.`);
  }

  db.orders.setClaimed(order.id, interaction.user.id);
  const updated = db.orders.byId(order.id);
  await refreshOrderMessage(interaction, updated);
  await logOrderEvent(
    interaction.guild,
    "Order Claimed",
    updated,
    `${interaction.user} claimed order **${updated.ref}**.`
  );
}

async function handleUnclaim(interaction) {
  const ref = interaction.customId.split(":")[2];
  const order = await getOrderForInteraction(interaction, ref);
  if (!order) return;
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "Only staff can unclaim orders.");
  }
  if (order.closed_at) return respondError(interaction, "This order is already closed.");
  if (!order.claimed_by) return respondError(interaction, "This order is not currently claimed.");

  db.orders.setClaimed(order.id, null);
  const updated = db.orders.byId(order.id);
  await refreshOrderMessage(interaction, updated);
  await logOrderEvent(
    interaction.guild,
    "Order Unclaimed",
    updated,
    `${interaction.user} released order **${updated.ref}**.`
  );
}

async function handleStatus(interaction) {
  const ref = interaction.customId.split(":")[2];
  const order = await getOrderForInteraction(interaction, ref);
  if (!order) return;
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "Only staff can update order status.");
  }
  if (order.closed_at) return respondError(interaction, "This order is closed.");

  const status = interaction.values[0];
  if (!STATUS_CHOICES.some(choice => choice.value === status)) {
    return respondError(interaction, "That status is not valid.");
  }
  if (order.status === status) {
    return respondError(interaction, "The order is already in that status.");
  }

  const previous = statusLabel(order.status, false);
  db.orders.setStatus(order.id, status);
  const updated = db.orders.byId(order.id);

  await interaction.update({
    embeds: [orderEmbed(updated)],
    components: orderControls(updated),
  });

  await logOrderEvent(
    interaction.guild,
    "Order Status Changed",
    updated,
    `${interaction.user} moved order **${updated.ref}** from **${previous}** to **${statusLabel(status, false)}**.`
  );
}

async function handleClose(interaction) {
  const ref = interaction.customId.split(":")[2];
  const order = await getOrderForInteraction(interaction, ref);
  if (!order) return;
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "Only staff can close orders.");
  }
  if (order.closed_at) return respondError(interaction, "This order is already closed.");

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  db.orders.close(order.id);
  const updated = db.orders.byId(order.id);

  await interaction.message
    ?.edit({ embeds: [orderEmbed(updated)], components: orderControls(updated) })
    .catch(() => null);

  await logOrderEvent(
    interaction.guild,
    "Order Closed",
    updated,
    `${interaction.user} closed order **${updated.ref}**.`
  );

  await respondSuccess(
    interaction,
    `Order **${updated.ref}** is now closed. This channel will be deleted in 5 seconds.`
  );

  setTimeout(() => {
    interaction.channel
      .delete(`Order ${updated.ref} closed by ${interaction.user.tag}`)
      .catch(error => logError("orders/delete-channel", error));
  }, 5000);
}

async function handleSelect(interaction) {
  if (interaction.customId.split(":")[1] === "status") return handleStatus(interaction);
  return null;
}

async function handleButton(interaction) {
  const action = interaction.customId.split(":")[1];
  if (action === "open") return showOrderModal(interaction);
  if (action === "claim") return handleClaim(interaction);
  if (action === "unclaim") return handleUnclaim(interaction);
  if (action === "close") return handleClose(interaction);
  return null;
}

async function handleStatusCommand(interaction, refInput) {
  const ref = normalizeRef(refInput);
  const order = ref ? db.orders.byRef(interaction.guildId, ref) : null;
  if (!order) {
    return respondError(interaction, `No order with reference **${ref || refInput}** was found.`);
  }
  await interaction.reply({ embeds: [orderPublicEmbed(order)] });
}

module.exports = {
  handleButton,
  handleSelect,
  handleCreate,
  handleStatusCommand,
  normalizeRef,
};
