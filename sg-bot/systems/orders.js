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
const { BRAND, ROLE_NAMES, SERVICES } = require("../config");
const store = require("../data");
const ui = require("../ui");
const { isStaff } = require("../permissions");
const { logError, sendLog } = require("../logging");
const ai = require("./ai");

const P = PermissionFlagsBits;

function serviceByKey(key) {
  return SERVICES.find(service => service.key === key) || null;
}

function resolveRoles(teams) {
  const layout = store.layout();
  const roles = layout?.roles || {};
  return ai.teamIds(teams, layout).map(id => ({
    id,
    name: ai.TEAMS[Object.keys(roles).find(name => roles[name] === id)] || "Staff",
  }));
}

async function transcript(channel, limit = 40) {
  const messages = await channel.messages.fetch({ limit }).catch(() => null);
  if (!messages) return "";
  return [...messages.values()]
    .reverse()
    .filter(message => !message.author?.bot && message.content?.trim())
    .map(message => `${message.author.username}: ${message.content.trim()}`)
    .join("\n")
    .slice(-3500);
}

/** Orders and support tickets share the triage shape. */
function orderBrief(order) {
  return [
    order.description,
    order.references ? `Reference: ${order.references}` : "",
    order.budget ? `Budget: ${order.budget}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

class OrderError extends Error {
  constructor(message) {
    super(message);
    this.name = "OrderError";
    this.userMessage = message;
  }
}

function staffRoles(guild) {
  const layout = store.layout();
  const ids = [layout?.roles?.founder, layout?.roles?.management, layout?.roles?.designer].filter(Boolean);
  const roles = ids.map(id => guild.roles.cache.get(id)).filter(Boolean);
  if (roles.length) return roles;
  return guild.roles.cache.filter(role =>
    [ROLE_NAMES.founder, ROLE_NAMES.management, ROLE_NAMES.designer].includes(role.name)
  );
}

function buildOverwrites(guild, customerId, roles) {
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [P.ViewChannel] },
    {
      id: customerId,
      allow: [
        P.ViewChannel,
        P.SendMessages,
        P.ReadMessageHistory,
        P.AttachFiles,
        P.AddReactions,
      ],
    },
    {
      id: guild.client.user.id,
      allow: [
        P.ViewChannel,
        P.SendMessages,
        P.ReadMessageHistory,
        P.AttachFiles,
        P.EmbedLinks,
        P.ManageChannels,
        P.ManageMessages,
      ],
    },
  ];

  for (const role of roles) {
    overwrites.push({
      id: role.id,
      allow: [
        P.ViewChannel,
        P.SendMessages,
        P.ReadMessageHistory,
        P.AttachFiles,
        P.AddReactions,
        P.ManageMessages,
      ],
    });
  }

  return overwrites;
}

async function ensureVerified(interaction) {
  if (!store.requireVerified()) return true;
  const roleId = store.layout()?.roles?.verified;
  if (roleId && interaction.member?.roles?.cache?.has(roleId)) return true;

  await interaction.reply(
    ui.errorPanel(
      "You need the **Verified** role before ordering. Open the **#verify** channel and press **Verify with Dock**, then **Check Verification**."
    )
  );
  return false;
}

async function showOrderModal(interaction, serviceKey) {
  const service = serviceByKey(serviceKey);
  if (!service) {
    return interaction.reply(ui.errorPanel("That service is no longer available."));
  }

  const verification = store.verification(interaction.user.id);
  const modal = new ModalBuilder()
    .setCustomId(`sg:order:create:${service.key}`)
    .setTitle(`Order · ${service.label}`.slice(0, 45));

  const roblox = new TextInputBuilder()
    .setCustomId("roblox")
    .setLabel("Roblox username")
    .setPlaceholder("The username that will wear the design")
    .setStyle(TextInputStyle.Short)
    .setMinLength(3)
    .setMaxLength(50)
    .setRequired(true);
  if (verification?.username) roblox.setValue(verification.username);

  const description = new TextInputBuilder()
    .setCustomId("description")
    .setLabel("What do you need?")
    .setPlaceholder("Describe the design, colors, style and anything useful.")
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(10)
    .setMaxLength(1000)
    .setRequired(true);

  const references = new TextInputBuilder()
    .setCustomId("references")
    .setLabel("Reference image link")
    .setPlaceholder("Paste an Imgur, Discord or Drive link to your reference")
    .setStyle(TextInputStyle.Short)
    .setMinLength(5)
    .setMaxLength(300)
    .setRequired(true);

  const budget = new TextInputBuilder()
    .setCustomId("budget")
    .setLabel("Budget")
    .setPlaceholder("e.g. 110 R$ + tax")
    .setStyle(TextInputStyle.Short)
    .setMinLength(1)
    .setMaxLength(80)
    .setRequired(true);

  const quantity = new TextInputBuilder()
    .setCustomId("quantity")
    .setLabel("Quantity")
    .setPlaceholder("How many outfits? e.g. 1")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(10)
    .setRequired(true);

  modal.addComponents(
    new ActionRowBuilder().addComponents(roblox),
    new ActionRowBuilder().addComponents(description),
    new ActionRowBuilder().addComponents(references),
    new ActionRowBuilder().addComponents(budget),
    new ActionRowBuilder().addComponents(quantity)
  );

  return interaction.showModal(modal);
}

async function handleServiceSelect(interaction) {
  if (!(await ensureVerified(interaction))) return;
  return showOrderModal(interaction, interaction.values[0]);
}

async function handleStoreSelect(interaction) {
  if (!(await ensureVerified(interaction))) return;
  return showOrderModal(interaction, interaction.values[0]);
}

async function createOrderForUser({
  guild,
  user,
  serviceKey,
  roblox,
  description,
  budget,
  priority = "No",
  quantity = "1",
  references = "",
  source = "discord",
  avatar = "",
}) {
  if (!guild) throw new OrderError("Orders can only be placed inside the server.");
  if (!user?.id) throw new OrderError("I could not identify your account. Please sign in again.");

  const service = serviceByKey(serviceKey);
  if (!service) throw new OrderError("That service is no longer available.");

  const cleanRoblox = String(roblox || "").trim();
  const cleanDescription = String(description || "").trim();
  const cleanBudget = String(budget || "").trim();
  const cleanQuantity = String(quantity || "").trim();
  const cleanPriority = /^y(es)?$/i.test(String(priority || "")) ? "Yes" : "No";
  const cleanReferences = String(references || "").trim();

  if (
    cleanRoblox.length < 3 ||
    cleanDescription.length < 10 ||
    cleanReferences.length < 5 ||
    !cleanBudget ||
    !cleanQuantity
  ) {
    throw new OrderError(
      "Some order details are missing. Add a description, a reference image link, your budget and quantity."
    );
  }

  const existing = store
    .ordersForUser(user.id)
    .find(order => ["pending", "claimed", "in_progress"].includes(order.status));

  if (existing) {
    const channel = await guild.channels.fetch(existing.channelId).catch(() => null);
    if (channel) {
      throw new OrderError(
        `You already have an open order: <#${existing.channelId}>. Please continue there.`
      );
    }
    await store.updateOrder(existing.id, {
      status: "cancelled",
      cancelReason: "Ticket channel was missing",
      updatedAt: Date.now(),
    });
  }

  const layout = store.layout();
  const parent = layout?.categories?.orders
    ? await guild.channels.fetch(layout.categories.orders).catch(() => null)
    : null;
  const roles = staffRoles(guild);
  const number = store.nextOrderNumber();
  const tag = user.tag || user.username || user.id;

  let channel;
  try {
    channel = await guild.channels.create({
      name: `order-${ui.pad(number)}`,
      type: ChannelType.GuildText,
      parent: parent?.id,
      topic: `SG's Studios order #${ui.pad(number)} · ${tag} · ${service.label}`,
      permissionOverwrites: buildOverwrites(guild, user.id, roles),
      reason: `Order #${ui.pad(number)} placed by ${tag} (${source})`,
    });
  } catch (error) {
    logError("orders/create-channel", error);
    throw new OrderError(
      "I could not create the order channel. Make sure I have **Manage Channels** and that the orders category exists. Run `/setup` if needed."
    );
  }

  const order = {
    id: store.newId(),
    number,
    guildId: guild.id,
    userId: user.id,
    channelId: channel.id,
    serviceKey: service.key,
    serviceLabel: service.label,
    roblox: cleanRoblox,
    description: cleanDescription,
    budget: cleanBudget,
    priority: cleanPriority,
    quantity: cleanQuantity,
    deadline: "Flexible",
    references: cleanReferences,
    status: "pending",
    designerId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    reviewed: false,
    finalPrice: "",
    note: "",
    cancelReason: "",
    source,
    avatar: avatar || (typeof user.displayAvatarURL === "function" ? user.displayAvatarURL({ size: 256 }) : ""),
  };

  store.addOrder(order);

  try {
    await channel.send(ui.orderCard(order));
  } catch (error) {
    logError("orders/welcome-message", error);
    await store.updateOrder(order.id, { status: "cancelled", cancelReason: "Welcome message failed" });
    await channel.delete("Order welcome message failed").catch(() => null);
    throw new OrderError("The order channel could not be prepared. Please try again.");
  }

  // One routing note. It never repeats after this point.
  try {
    const triage = await ai.triage({
      category: "order",
      categoryLabel: service.label,
      subject: `${service.label} · #${ui.pad(order.number)}`,
      details: orderBrief(order),
    });
    await channel.send(
      ui.orderAutoReply({ order, triage, roles: resolveRoles(triage.teams) })
    );
    await store.updateOrder(order.id, { triage });
  } catch (error) {
    logError("orders/triage", error);
  }

  await sendLog(
    guild,
    "Order Created",
    `**#${ui.pad(order.number)}** · ${service.label}\nCustomer: <@${order.userId}>\nChannel: <#${channel.id}>\nSource: ${source}`
  );

  return { order, channel };
}

async function handleCreate(interaction) {
  if (!interaction.inGuild() || !interaction.guild) {
    return interaction.reply(ui.errorPanel("Orders can only be placed inside the server."));
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });

  const serviceKey = interaction.customId.split(":")[3];
  const service = serviceByKey(serviceKey);
  if (!service) {
    return interaction.editReply(ui.errorPanel("That service is no longer available."));
  }

  if (store.requireVerified()) {
    const roleId = store.layout()?.roles?.verified;
    if (!roleId || !interaction.member.roles.cache.has(roleId)) {
      return interaction.editReply(
        ui.errorPanel("You need the **Verified** role before ordering. Verify first, then try again.")
      );
    }
  }

  try {
    const { order, channel } = await createOrderForUser({
      guild: interaction.guild,
      user: interaction.user,
      serviceKey,
      roblox: interaction.fields.getTextInputValue("roblox"),
      description: interaction.fields.getTextInputValue("description"),
      references: interaction.fields.getTextInputValue("references"),
      budget: interaction.fields.getTextInputValue("budget"),
      quantity: interaction.fields.getTextInputValue("quantity"),
      source: "discord",
      avatar: interaction.user.displayAvatarURL({ size: 256 }),
    });
    await interaction.editReply(ui.orderCreated(order, channel.id));
  } catch (error) {
    if (error instanceof OrderError) return interaction.editReply(ui.errorPanel(error.userMessage));
    logError("orders/create", error);
    await interaction.editReply(
      ui.errorPanel("Something went wrong while creating the order. Please try again.")
    );
  }
}

async function getOrder(interaction, id) {
  const order = store.orderById(id);
  if (!order) {
    await interaction.reply(ui.errorPanel("That order no longer exists."));
    return null;
  }
  if (order.channelId !== interaction.channelId) {
    await interaction.reply(ui.errorPanel("This control belongs to another order."));
    return null;
  }
  return order;
}

async function refreshOrder(interaction, order) {
  if (interaction.isButton() && !interaction.deferred && !interaction.replied) {
    return interaction.update(ui.orderCard(order));
  }
  if (interaction.message) {
    return interaction.message.edit(ui.orderCard(order)).catch(() => null);
  }
  return null;
}

async function handleClaim(interaction) {
  if (!isStaff(interaction.member)) {
    return interaction.reply(ui.errorPanel("Only staff can claim orders."));
  }
  const order = await getOrder(interaction, interaction.customId.split(":")[3]);
  if (!order) return;
  if (order.status !== "pending") {
    return interaction.reply(ui.errorPanel("This order has already been claimed or closed."));
  }

  const updated = await store.updateOrder(order.id, {
    status: "claimed",
    designerId: interaction.user.id,
    updatedAt: Date.now(),
  });
  await refreshOrder(interaction, updated);
  await sendLog(
    interaction.guild,
    "Order Claimed",
    `**#${ui.pad(updated.number)}** claimed by <@${interaction.user.id}>.`
  );
}

async function handleStartWork(interaction) {
  if (!isStaff(interaction.member)) {
    return interaction.reply(ui.errorPanel("Only staff can start work on orders."));
  }
  const order = await getOrder(interaction, interaction.customId.split(":")[3]);
  if (!order) return;
  if (order.status !== "claimed") {
    return interaction.reply(ui.errorPanel("This order is not in the claimed stage."));
  }

  const updated = await store.updateOrder(order.id, {
    status: "in_progress",
    updatedAt: Date.now(),
  });
  await refreshOrder(interaction, updated);
  await sendLog(
    interaction.guild,
    "Order In Progress",
    `**#${ui.pad(updated.number)}** started by <@${interaction.user.id}>.`
  );
}

async function handleCompleteButton(interaction) {
  if (!isStaff(interaction.member)) {
    return interaction.reply(ui.errorPanel("Only staff can complete orders."));
  }
  const order = await getOrder(interaction, interaction.customId.split(":")[3]);
  if (!order) return;
  if (!["claimed", "in_progress"].includes(order.status)) {
    return interaction.reply(ui.errorPanel("This order cannot be completed from its current status."));
  }

  const modal = new ModalBuilder()
    .setCustomId(`sg:order:complete:${order.id}`)
    .setTitle(`Complete order #${ui.pad(order.number)}`.slice(0, 45));

  const finalPrice = new TextInputBuilder()
    .setCustomId("finalPrice")
    .setLabel("Final price / remaining 50%")
    .setPlaceholder("e.g. 55 R$ + tax")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(80)
    .setRequired(true);

  const note = new TextInputBuilder()
    .setCustomId("note")
    .setLabel("Delivery note")
    .setPlaceholder("Links, files or anything the customer should know")
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(800)
    .setRequired(false);

  modal.addComponents(
    new ActionRowBuilder().addComponents(finalPrice),
    new ActionRowBuilder().addComponents(note)
  );

  return interaction.showModal(modal);
}

async function handleCompleteModal(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
  const order = store.orderById(interaction.customId.split(":")[3]);
  if (!order || order.channelId !== interaction.channelId) {
    return interaction.editReply(ui.errorPanel("That order could not be found."));
  }

  const finalPrice = interaction.fields.getTextInputValue("finalPrice").trim();
  const note = interaction.fields.getTextInputValue("note").trim();

  const updated = await store.updateOrder(order.id, {
    status: "completed",
    finalPrice,
    note,
    completedAt: Date.now(),
    updatedAt: Date.now(),
  });

  await interaction.message?.edit(ui.orderCard(updated)).catch(() => null);
  await interaction.editReply(
    ui.successPanel(
      "Order completed",
      `**#${ui.pad(updated.number)}** is marked as completed. The customer can now leave a review.`
    )
  );

  const supportersId = store.layout()?.channels?.supporters;
  if (supportersId) {
    const supporters = await interaction.guild.channels.fetch(supportersId).catch(() => null);
    if (supporters?.isTextBased()) {
      await supporters
        .send(ui.purchaseThanks(updated))
        .catch(error => logError("orders/purchase-thanks", error));
    }
  }

  await sendLog(
    interaction.guild,
    "Order Completed",
    `**#${ui.pad(updated.number)}** completed by <@${interaction.user.id}>.\nFinal price: ${finalPrice}`
  );
}

async function handleCancelButton(interaction) {
  if (!isStaff(interaction.member)) {
    return interaction.reply(ui.errorPanel("Only staff can cancel orders."));
  }
  const order = await getOrder(interaction, interaction.customId.split(":")[3]);
  if (!order) return;
  if (["completed", "cancelled", "closed"].includes(order.status)) {
    return interaction.reply(ui.errorPanel("This order cannot be cancelled from its current status."));
  }

  const modal = new ModalBuilder()
    .setCustomId(`sg:order:cancel:${order.id}`)
    .setTitle(`Cancel order #${ui.pad(order.number)}`.slice(0, 45));

  const reason = new TextInputBuilder()
    .setCustomId("reason")
    .setLabel("Cancellation reason")
    .setPlaceholder("Tell the customer why this order is being cancelled")
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(800)
    .setRequired(true);

  modal.addComponents(new ActionRowBuilder().addComponents(reason));
  return interaction.showModal(modal);
}

async function handleCancelModal(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
  const order = store.orderById(interaction.customId.split(":")[3]);
  if (!order || order.channelId !== interaction.channelId) {
    return interaction.editReply(ui.errorPanel("That order could not be found."));
  }

  const reason = interaction.fields.getTextInputValue("reason").trim();
  const updated = await store.updateOrder(order.id, {
    status: "cancelled",
    cancelReason: reason,
    updatedAt: Date.now(),
  });

  await interaction.message?.edit(ui.orderCard(updated)).catch(() => null);
  await interaction.editReply(ui.successPanel("Order cancelled", `**#${ui.pad(updated.number)}** was cancelled.`));
  await sendLog(
    interaction.guild,
    "Order Cancelled",
    `**#${ui.pad(updated.number)}** cancelled by <@${interaction.user.id}>.\nReason: ${reason}`
  );
}

async function handleClose(interaction) {
  const order = await getOrder(interaction, interaction.customId.split(":")[3]);
  if (!order) return;
  if (order.userId !== interaction.user.id && !isStaff(interaction.member)) {
    return interaction.reply(ui.errorPanel("Only the customer or staff can close this ticket."));
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
  const updated = await store.updateOrder(order.id, {
    status: "closed",
    closedAt: Date.now(),
    updatedAt: Date.now(),
  });

  await interaction.editReply(
    ui.successPanel("Ticket closing", `**#${ui.pad(updated.number)}** will be deleted in 5 seconds.`)
  );
  await sendLog(
    interaction.guild,
    "Order Closed",
    `**#${ui.pad(updated.number)}** closed by <@${interaction.user.id}>.`
  );

  setTimeout(() => {
    interaction.channel
      ?.delete(`Order #${ui.pad(updated.number)} closed by ${interaction.user.tag}`)
      .catch(error => logError("orders/delete-channel", error));
  }, 5000);
}

async function handleEditButton(interaction) {
  const order = await getOrder(interaction, interaction.customId.split(":")[3]);
  if (!order) return;
  if (order.userId !== interaction.user.id && !isStaff(interaction.member)) {
    return interaction.reply(ui.errorPanel("Only the customer or staff can edit this order."));
  }
  if (["completed", "cancelled", "closed"].includes(order.status)) {
    return interaction.reply(ui.errorPanel("This order can no longer be edited."));
  }

  const modal = new ModalBuilder()
    .setCustomId(`sg:order:edit:${order.id}`)
    .setTitle(`Edit order #${ui.pad(order.number)}`.slice(0, 45));

  const description = new TextInputBuilder()
    .setCustomId("description")
    .setLabel("Details")
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(10)
    .setMaxLength(1000)
    .setRequired(true)
    .setValue(order.description.slice(0, 1000));

  const budget = new TextInputBuilder()
    .setCustomId("budget")
    .setLabel("Budget")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(80)
    .setRequired(true)
    .setValue(order.budget.slice(0, 80));

  const priority = new TextInputBuilder()
    .setCustomId("priority")
    .setLabel("Priority status")
    .setPlaceholder("Yes or No")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(3)
    .setRequired(true)
    .setValue((order.priority || "No").slice(0, 3));

  const quantity = new TextInputBuilder()
    .setCustomId("quantity")
    .setLabel("Quantity")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(10)
    .setRequired(true)
    .setValue(String(order.quantity || "1").slice(0, 10));

  const deadline = new TextInputBuilder()
    .setCustomId("deadline")
    .setLabel("Deadline")
    .setPlaceholder("e.g. 1 week, Friday, or flexible")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(80)
    .setRequired(false)
    .setValue((order.deadline || "Flexible").slice(0, 80));

  modal.addComponents(
    new ActionRowBuilder().addComponents(description),
    new ActionRowBuilder().addComponents(budget),
    new ActionRowBuilder().addComponents(priority),
    new ActionRowBuilder().addComponents(quantity),
    new ActionRowBuilder().addComponents(deadline)
  );

  return interaction.showModal(modal);
}

async function handleEditModal(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
  const order = store.orderById(interaction.customId.split(":")[3]);
  if (!order || order.channelId !== interaction.channelId) {
    return interaction.editReply(ui.errorPanel("That order could not be found."));
  }
  if (order.userId !== interaction.user.id && !isStaff(interaction.member)) {
    return interaction.editReply(ui.errorPanel("Only the customer or staff can edit this order."));
  }

  const description = interaction.fields.getTextInputValue("description").trim();
  const budget = interaction.fields.getTextInputValue("budget").trim();
  const priorityInput = interaction.fields.getTextInputValue("priority").trim();
  const quantity = interaction.fields.getTextInputValue("quantity").trim();
  const deadline = interaction.fields.getTextInputValue("deadline").trim();
  const priority = /^y(es)?$/i.test(priorityInput) ? "Yes" : "No";

  if (description.length < 10 || !budget || !quantity) {
    return interaction.editReply(ui.errorPanel("Please keep the details, budget and quantity filled in."));
  }

  const updated = await store.updateOrder(order.id, {
    description,
    budget,
    priority,
    quantity,
    deadline: deadline || "Flexible",
    updatedAt: Date.now(),
  });

  await interaction.message?.edit(ui.orderCard(updated)).catch(() => null);
  await interaction.editReply(
    ui.successPanel("Details updated", `Order **#${ui.pad(updated.number)}** has been updated.`)
  );
  await sendLog(
    interaction.guild,
    "Order Updated",
    `**#${ui.pad(updated.number)}** details updated by <@${interaction.user.id}>.`
  );
}

async function handleUserInfo(interaction) {
  const order = await getOrder(interaction, interaction.customId.split(":")[3]);
  if (!order) return;

  const member = await interaction.guild.members.fetch(order.userId).catch(() => null);
  const orders = store.ordersForUser(order.userId);
  const stats = {
    orders: orders.length,
    completed: orders.filter(item => item.status === "completed").length,
    reviews: store.data.reviews.filter(review => review.userId === order.userId).length,
  };
  const panel = ui.userInfoPanel(order, member, stats);
  return interaction.reply({
    components: panel.components,
    flags: panel.flags | MessageFlags.Ephemeral,
  });
}

async function handleQueue(interaction) {
  const panel = ui.queuePanel(store.openOrders());
  return interaction.reply({
    components: panel.components,
    flags: panel.flags | MessageFlags.Ephemeral,
  });
}

async function handleStart(interaction) {
  if (!(await ensureVerified(interaction))) return;
  return interaction.reply(ui.servicePickerPanel());
}

async function handleAssist(interaction) {
  const id = interaction.customId.split(":")[3];
  const order = store.orderById(id);
  if (!order || order.channelId !== interaction.channelId) {
    return interaction.reply(ui.errorPanel("That order no longer exists in this channel."));
  }
  if (order.userId !== interaction.user.id && !isStaff(interaction.member)) {
    return interaction.reply(ui.errorPanel("Only the customer or staff can use AI Assist."));
  }
  if (["cancelled", "closed"].includes(order.status)) {
    return interaction.reply(ui.errorPanel("This order is already closed."));
  }

  await interaction.deferReply({ flags: MessageFlags.IsComponentsV2 });
  const brief = {
    category: "order",
    subject: `${order.serviceLabel} · #${ui.pad(order.number)}`,
    details: orderBrief(order),
    userId: order.userId,
    number: order.number,
  };
  const triage = ai.escalation({
    ticket: brief,
    requestedBy: interaction.user.id,
    details: (await transcript(interaction.channel)) || brief.details,
  });

  await interaction.editReply(
    ui.supportEscalation({
      ticket: brief,
      triage,
      roles: resolveRoles(triage.teams),
      requestedBy: interaction.user.id,
    })
  );

  await sendLog(
    interaction.guild,
    "Order Escalated",
    `**#${ui.pad(order.number)}** · ${order.serviceLabel}\nRequested by <@${interaction.user.id}>`
  ).catch(() => null);
}

async function handleButton(interaction) {
  const action = interaction.customId.split(":")[2];
  if (action === "start") return handleStart(interaction);
  if (action === "claim") return handleClaim(interaction);
  if (action === "startwork") return handleStartWork(interaction);
  if (action === "complete") return handleCompleteButton(interaction);
  if (action === "cancel") return handleCancelButton(interaction);
  if (action === "close") return handleClose(interaction);
  if (action === "edit") return handleEditButton(interaction);
  if (action === "assist") return handleAssist(interaction);
  if (action === "info") return handleUserInfo(interaction);
  if (action === "queue") return handleQueue(interaction);
  if (action === "review") {
    const reviews = require("./reviews");
    return reviews.handleOrderButton(interaction);
  }
  return null;
}

async function handleSelect(interaction) {
  if (interaction.customId === "sg:order:service") {
    return handleServiceSelect(interaction);
  }
  if (interaction.customId === "sg:store:select") {
    return handleStoreSelect(interaction);
  }
  return null;
}

async function handleModal(interaction) {
  if (interaction.customId.startsWith("sg:order:create:")) return handleCreate(interaction);
  if (interaction.customId.startsWith("sg:order:complete:")) return handleCompleteModal(interaction);
  if (interaction.customId.startsWith("sg:order:cancel:")) return handleCancelModal(interaction);
  if (interaction.customId.startsWith("sg:order:edit:")) return handleEditModal(interaction);
  return null;
}

module.exports = {
  handleButton,
  handleSelect,
  handleModal,
  ensureVerified,
  createOrderForUser,
  OrderError,
  serviceByKey,
  showOrderModal,
  staffRoles,
  buildOverwrites,
};
