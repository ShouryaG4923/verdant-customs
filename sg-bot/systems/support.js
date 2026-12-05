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
const { isStaff } = require("../permissions");
const { logError, sendLog } = require("../logging");
const { buildOverwrites, staffRoles } = require("./orders");

function buildSupportModal() {
  const modal = new ModalBuilder()
    .setCustomId("sg:support:modal")
    .setTitle("Open a support ticket");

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

async function start(interaction) {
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

  return interaction.showModal(buildSupportModal());
}

async function handleModal(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });

  if (!interaction.guild) {
    return interaction.editReply(ui.errorPanel("Support tickets can only be opened inside the server."));
  }

  const subject = interaction.fields.getTextInputValue("subject").trim();
  const details = interaction.fields.getTextInputValue("details").trim();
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
      topic: `SG's Studios support #${ui.pad(number)} · ${interaction.user.tag} · ${subject}`,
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
    `**#${ui.pad(ticket.number)}** · ${subject}\nCustomer: <@${ticket.userId}>\nChannel: <#${channel.id}>`
  );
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
  if (parts[2] === "close") return close(interaction);
  return null;
}

module.exports = {
  start,
  handleButton,
  handleModal,
};
