"use strict";

const {
  ActionRowBuilder,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require("discord.js");
const store = require("../data");
const ui = require("../ui");
const ai = require("./ai");
const { isStaff } = require("../permissions");
const { logError, sendLog } = require("../logging");
const { buildOverwrites, staffRoles } = require("./orders");

/** Turn AI team keys into the role mentions we can actually ping. */
function resolveRoles(teams, layout) {
  const ids = ai.teamIds(teams, layout);
  const guildRoles = layout?.roles || {};
  return ids.map(id => {
    const key = Object.keys(guildRoles).find(name => guildRoles[name] === id);
    const label = ai.TEAMS[key] || key || "Staff";
    return { id, name: label };
  });
}

/** Read a ticket back so the AI can summarise the real conversation. */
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

function buildSupportModal(categoryKey) {
  const category = ui.supportCategory(categoryKey);
  const modal = new ModalBuilder()
    .setCustomId(`sg:support:modal${category ? `:${category.key}` : ""}`)
    .setTitle(category ? `Support · ${category.label}`.slice(0, 45) : "Open a support ticket");

  const subject = new TextInputBuilder()
    .setCustomId("subject")
    .setLabel("Subject")
    .setPlaceholder("What do you need help with?")
    .setStyle(TextInputStyle.Short)
    .setMinLength(3)
    .setMaxLength(100)
    .setRequired(true);

  const details = new TextInputBuilder()
    .setCustomId("details")
    .setLabel("Details")
    .setPlaceholder("Explain the issue, question or request.")
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(10)
    .setMaxLength(1500)
    .setRequired(true);

  modal.addComponents(
    new ActionRowBuilder().addComponents(subject),
    new ActionRowBuilder().addComponents(details)
  );

  return modal;
}

async function start(interaction, categoryKey = null) {
  if (!interaction.inGuild() || !interaction.guild) {
    return interaction.reply(ui.errorPanel("Support tickets can only be opened inside the server."));
  }

  const existing = store.openSupportForUser(interaction.user.id);
  if (existing) {
    const channel = await interaction.guild.channels
      .fetch(existing.channelId)
      .catch(() => null);
    if (channel) {
      return interaction.reply(
        ui.errorPanel(`You already have an open support ticket: <#${existing.channelId}>.`)
      );
    }
    await store.updateSupport(existing.id, {
      status: "closed",
      closedAt: Date.now(),
      closedBy: "System",
      reason: "Channel was missing",
    });
  }

  return interaction.showModal(buildSupportModal(categoryKey));
}

/** The topic select under the support panels: pick a category, then the form. */
async function handleSelect(interaction) {
  if (interaction.customId !== "sg:support:menu") return null;
  const value = interaction.values[0];
  const category = ui.supportCategory(value);
  if (!category) {
    return interaction.reply(ui.errorPanel("That topic is not available. Pick another one."));
  }
  return start(interaction, category.key);
}

async function handleModal(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });

  if (!interaction.guild) {
    return interaction.editReply(ui.errorPanel("Support tickets can only be opened inside the server."));
  }

  const subject = interaction.fields.getTextInputValue("subject").trim();
  const details = interaction.fields.getTextInputValue("details").trim();
  const category = ui.supportCategory(interaction.customId.split(":")[3]);
  if (subject.length < 3 || details.length < 10) {
    return interaction.editReply(ui.errorPanel("Add a subject and a few details before opening a ticket."));
  }

  const layout = store.layout();
  const parent = layout?.categories?.orders
    ? await interaction.guild.channels.fetch(layout.categories.orders).catch(() => null)
    : null;
  const roles = staffRoles(interaction.guild);
  const number = store.nextSupportNumber();

  let channel;
  try {
    channel = await interaction.guild.channels.create({
      name: `support-${ui.pad(number)}`,
      type: ChannelType.GuildText,
      parent: parent?.id,
      topic: `SG's Studios support #${ui.pad(number)} · ${interaction.user.tag} · ${
        category ? category.label : "General question"
      } · ${subject}`,
      permissionOverwrites: buildOverwrites(interaction.guild, interaction.user.id, roles),
      reason: `Support ticket #${ui.pad(number)} opened by ${interaction.user.tag}`,
    });
  } catch (error) {
    logError("support/create-channel", error);
    return interaction.editReply(
      ui.errorPanel(
        "I could not create the support channel. Make sure I have **Manage Channels** and that the Order Tickets category exists."
      )
    );
  }

  const ticket = {
    id: store.newId(),
    number,
    guildId: interaction.guild.id,
    userId: interaction.user.id,
    channelId: channel.id,
    category: category ? category.key : "general",
    categoryLabel: category ? category.label : "General question",
    subject,
    details,
    status: "open",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    closedAt: null,
    avatar: interaction.user.displayAvatarURL({ size: 256 }),
  };

  store.addSupport(ticket);

  try {
    await channel.send(ui.supportCard(ticket));
  } catch (error) {
    logError("support/welcome-message", error);
    await store.updateSupport(ticket.id, {
      status: "closed",
      closedAt: Date.now(),
      closedBy: "System",
      reason: "Welcome message failed",
    });
    await channel.delete("Support welcome message failed").catch(() => null);
    return interaction.editReply(ui.errorPanel("The support channel could not be prepared. Please try again."));
  }

  await interaction.editReply(ui.supportThanks(ticket, channel.id));
  await sendLog(
    interaction.guild,
    "Support Ticket",
    `**#${ui.pad(ticket.number)}** · ${ticket.categoryLabel}\n${subject}\nCustomer: <@${ticket.userId}>\nChannel: <#${channel.id}>`
  );

  // One concise routing note. It never repeats itself after this point.
  try {
    const layout = store.layout();
    const triage = await ai.triage({
      category: ticket.category,
      categoryLabel: ticket.categoryLabel,
      subject,
      details,
    });
    await channel.send(
      ui.supportAutoReply({
        ticket,
        triage,
        roles: resolveRoles(triage.teams, layout),
      })
    );
    await store.updateSupport(ticket.id, { triage });
  } catch (error) {
    logError("support/triage", error);
  }
}

/** Staff (or the owner) asks the assistant to read the ticket and escalate it. */
async function assist(interaction) {
  const id = interaction.customId.split(":")[3];
  const ticket = store.supportById(id);
  if (!ticket || ticket.channelId !== interaction.channelId) {
    return interaction.reply(ui.errorPanel("That ticket no longer exists in this channel."));
  }
  if (ticket.userId !== interaction.user.id && !isStaff(interaction.member)) {
    return interaction.reply(ui.errorPanel("Only the ticket owner or staff can use AI Assist."));
  }
  if (ticket.status !== "open") {
    return interaction.reply(ui.errorPanel("This ticket is already closed."));
  }

  await interaction.deferReply({ flags: MessageFlags.IsComponentsV2 });
  const layout = store.layout();
  const notes = await transcript(interaction.channel);
  const triage = ai.escalation({
    ticket,
    requestedBy: interaction.user.id,
    details: notes || ticket.details,
  });

  await interaction.editReply(
    ui.supportEscalation({
      ticket,
      triage,
      roles: resolveRoles(triage.teams, layout),
      requestedBy: interaction.user.id,
    })
  );

  await sendLog(
    interaction.guild,
    "Ticket Escalated",
    `**#${ui.pad(ticket.number)}** · ${ticket.categoryLabel}\nRequested by <@${interaction.user.id}>`
  ).catch(() => null);
}

async function close(interaction) {
  const id = interaction.customId.split(":")[3];
  const ticket = store.supportById(id);
  if (!ticket) {
    return interaction.reply(ui.errorPanel("That support ticket no longer exists."));
  }
  if (ticket.channelId !== interaction.channelId) {
    return interaction.reply(ui.errorPanel("This control belongs to another ticket."));
  }
  if (ticket.userId !== interaction.user.id && !isStaff(interaction.member)) {
    return interaction.reply(ui.errorPanel("Only the ticket owner or staff can close this ticket."));
  }
  if (ticket.status !== "open") {
    return interaction.reply(ui.errorPanel("This ticket is already closed."));
  }

  const updated = await store.updateSupport(ticket.id, {
    status: "closed",
    closedAt: Date.now(),
    closedBy: interaction.user.id,
    updatedAt: Date.now(),
  });

  await interaction.reply(ui.supportClosed(updated));
  await sendLog(
    interaction.guild,
    "Support Closed",
    `**#${ui.pad(updated.number)}** closed by <@${interaction.user.id}>.`
  );

  const channel = interaction.channel;
  setTimeout(() => {
    channel.delete(`Support ticket #${ui.pad(updated.number)} closed`).catch(() => null);
  }, 5000).unref?.();
}

async function handleButton(interaction) {
  const parts = interaction.customId.split(":");
  if (parts[2] === "start") return start(interaction);
  if (parts[2] === "help") return interaction.reply(ui.supportAssistPanel());
  if (parts[2] === "ai") return assist(interaction);
  if (parts[2] === "close") return close(interaction);
  return null;
}

module.exports = {
  start,
  assist,
  handleButton,
  handleSelect,
  handleModal,
};
