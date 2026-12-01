"use strict";

const {
  AttachmentBuilder,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
} = require("discord.js");
const { getSetting } = require("../config");
const db = require("../db");
const {
  COLORS,
  brandEmbed,
  respond,
  respondError,
  respondSuccess,
  ticketControls,
  ticketWelcomeEmbed,
} = require("../ui");
const { isStaff } = require("../permissions");
const { ticketLog, resolveLogChannel, logError } = require("../logging");

const TRANSCRIPT_MESSAGE_LIMIT = 1000;

function channelName(user) {
  const safe = user.username
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
  return `ticket-${safe || "member"}-${user.id.slice(-4)}`;
}

function buildOverwrites(guild, ownerId, staffRole) {
  const overwrites = [
    {
      id: guild.roles.everyone.id,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    {
      id: ownerId,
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

async function handleOpen(interaction) {
  if (!interaction.inGuild() || !interaction.guild) {
    return respondError(interaction, "Tickets can only be opened inside a server.");
  }

  const blacklisted = db.blacklist.get(interaction.guildId, interaction.user.id);
  if (blacklisted) {
    return respondError(
      interaction,
      "You are blacklisted from opening tickets. If you believe this is a mistake, contact a server administrator."
    );
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  let existing = db.tickets.openFor(interaction.guildId, interaction.user.id);
  if (existing) {
    const existingChannel = await interaction.guild.channels
      .fetch(existing.channel_id)
      .catch(() => null);
    if (existingChannel) {
      return respond(
        interaction,
        brandEmbed({
          title: "Ticket Already Open",
          description: `You already have an open ticket: <#${existing.channel_id}>. Please continue there.`,
          color: COLORS.deepGreen,
        })
      );
    }
    db.tickets.close(existing.id);
    existing = null;
  }

  const categoryId = getSetting("ticket_category", "");
  let parent = null;
  if (categoryId) {
    parent = await interaction.guild.channels.fetch(categoryId).catch(() => null);
    if (!parent || parent.type !== ChannelType.GuildCategory) {
      return respondError(
        interaction,
        "The configured ticket category no longer exists. Ask an administrator to run `/setup category`."
      );
    }
  }

  const staffRoleId = getSetting("staff_role", "");
  const staffRole = staffRoleId
    ? interaction.guild.roles.cache.get(staffRoleId) ||
      (await interaction.guild.roles.fetch(staffRoleId).catch(() => null))
    : null;

  let channel;
  try {
    channel = await interaction.guild.channels.create({
      name: channelName(interaction.user),
      type: ChannelType.GuildText,
      parent: parent ? parent.id : undefined,
      topic: `Verdant Customs ticket · ${interaction.user.id}`,
      permissionOverwrites: buildOverwrites(interaction.guild, interaction.user.id, staffRole),
      reason: `Ticket opened by ${interaction.user.tag}`,
    });
  } catch (error) {
    logError("tickets/create-channel", error);
    return respondError(
      interaction,
      "I could not create the ticket channel. Please make sure I have **Manage Channels** and that the ticket category is available."
    );
  }

  let ticket;
  try {
    ticket = db.tickets.create(interaction.guildId, channel.id, interaction.user.id);
  } catch (error) {
    await channel.delete("Could not record ticket").catch(() => null);
    logError("tickets/create-record", error);
    return respondError(interaction, "A ticket could not be recorded. Please try again in a moment.");
  }

  try {
    const mentions = [`<@${interaction.user.id}>`];
    if (staffRole) mentions.push(`<@&${staffRole.id}>`);
    await channel.send({
      content: mentions.join(" "),
      embeds: [ticketWelcomeEmbed(ticket, null)],
      components: [ticketControls(null)],
      allowedMentions: {
        users: [interaction.user.id],
        roles: staffRole ? [staffRole.id] : [],
      },
    });
  } catch (error) {
    logError("tickets/welcome-message", error);
    db.tickets.close(ticket.id);
    await channel.delete("Ticket welcome message failed").catch(() => null);
    return respondError(interaction, "The ticket channel could not be prepared. Please try again.");
  }

  await ticketLog(
    interaction.guild,
    brandEmbed({
      title: "Ticket Opened",
      description: `${interaction.user} opened ticket #${ticket.id}.`,
      fields: [
        { name: "Member", value: `${interaction.user.tag} (${interaction.user.id})`, inline: true },
        { name: "Channel", value: `<#${channel.id}>`, inline: true },
        { name: "Ticket", value: `#${ticket.id}`, inline: true },
      ],
      color: COLORS.brightGreen,
    })
  );

  await respondSuccess(interaction, `Your ticket is ready: <#${channel.id}>`);
}

async function handleClaim(interaction) {
  const ticket = db.tickets.byChannel(interaction.channelId);
  if (!ticket) return respondError(interaction, "This channel is not a tracked ticket.");
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "Only staff can claim or unclaim tickets.");
  }
  if (ticket.status !== "open") return respondError(interaction, "This ticket is already closed.");

  if (ticket.claimed_by && ticket.claimed_by !== interaction.user.id) {
    return respondError(interaction, `This ticket is already claimed by <@${ticket.claimed_by}>.`);
  }

  const claimedBy = ticket.claimed_by === interaction.user.id ? null : interaction.user.id;
  db.tickets.setClaimed(ticket.id, claimedBy);
  ticket.claimed_by = claimedBy;

  await interaction.update({
    embeds: [ticketWelcomeEmbed(ticket, claimedBy)],
    components: [ticketControls(claimedBy)],
  });

  await ticketLog(
    interaction.guild,
    brandEmbed({
      title: claimedBy ? "Ticket Claimed" : "Ticket Unclaimed",
      description: claimedBy
        ? `${interaction.user} claimed ticket #${ticket.id}.`
        : `${interaction.user} released ticket #${ticket.id}.`,
      fields: [
        { name: "Member", value: `${interaction.user.tag} (${interaction.user.id})`, inline: true },
        { name: "Channel", value: `<#${interaction.channelId}>`, inline: true },
        { name: "Ticket", value: `#${ticket.id}`, inline: true },
      ],
      color: COLORS.deepGreen,
    })
  );
}

function formatTranscript(ticket, channel, messages, closedBy) {
  const lines = [
    "Verdant Customs · Ticket Transcript",
    "======================================",
    `Ticket:      #${ticket.id}`,
    `Channel:     #${channel.name} (${channel.id})`,
    `Owner:       ${ticket.user_id}`,
    `Claimed by:  ${ticket.claimed_by || "Unclaimed"}`,
    `Opened:      ${new Date(ticket.created_at).toISOString()}`,
    `Closed by:   ${closedBy.tag} (${closedBy.id})`,
    `Closed at:   ${new Date().toISOString()}`,
    `Messages:    ${messages.length}`,
    "======================================",
    "",
  ];

  for (const message of messages) {
    const time = new Date(message.createdTimestamp).toISOString();
    const content = message.content ? message.content.slice(0, 1500) : "[no text content]";
    lines.push(`[${time}] ${message.author.tag} (${message.author.id})`);
    lines.push(content);
    if (message.attachments.size) {
      lines.push(`Attachments: ${[...message.attachments.values()].map(a => a.url).join(", ")}`);
    }
    if (message.embeds.length) {
      const embed = message.embeds[0];
      const summary = [embed.title, embed.description].filter(Boolean).join(" — ").slice(0, 300);
      if (summary) lines.push(`Embed: ${summary}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

async function fetchTranscriptMessages(channel) {
  const collected = [];
  let before;

  while (collected.length < TRANSCRIPT_MESSAGE_LIMIT) {
    const limit = Math.min(100, TRANSCRIPT_MESSAGE_LIMIT - collected.length);
    const batch = await channel.messages.fetch({
      limit,
      ...(before ? { before } : {}),
    });
    if (!batch.size) break;
    collected.push(...batch.values());
    before = batch.last().id;
    if (batch.size < limit) break;
  }

  return collected.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
}

async function handleClose(interaction) {
  const ticket = db.tickets.byChannel(interaction.channelId);
  if (!ticket) return respondError(interaction, "This channel is not a tracked ticket.");
  if (ticket.status !== "open") return respondError(interaction, "This ticket is already closed.");

  const allowed = isStaff(interaction.member) || ticket.user_id === interaction.user.id;
  if (!allowed) return respondError(interaction, "Only the ticket owner or staff can close this ticket.");

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const logChannel = await resolveLogChannel(
    interaction.guild,
    "ticket_log_channel",
    "log_channel"
  );
  if (!logChannel) {
    return respondError(
      interaction,
      "No ticket log channel is configured, so the ticket cannot be closed safely. Ask an administrator to run `/setup channel`."
    );
  }

  let messages;
  try {
    messages = await fetchTranscriptMessages(interaction.channel);
  } catch (error) {
    logError("tickets/fetch-transcript", error);
    return respondError(
      interaction,
      "I could not read the ticket history, so the ticket was not closed. Please check my channel permissions."
    );
  }

  const transcript = formatTranscript(ticket, interaction.channel, messages, interaction.user);
  const attachment = new AttachmentBuilder(Buffer.from(transcript, "utf8"), {
    name: `ticket-${ticket.id}-${interaction.channel.name}.txt`,
    description: `Transcript for ticket #${ticket.id}`,
  });

  try {
    await logChannel.send({
      embeds: [
        brandEmbed({
          title: "Ticket Closed",
          description: `Ticket #${ticket.id} was closed by ${interaction.user}.`,
          fields: [
            { name: "Owner", value: `<@${ticket.user_id}>`, inline: true },
            {
              name: "Claimed by",
              value: ticket.claimed_by ? `<@${ticket.claimed_by}>` : "Unclaimed",
              inline: true,
            },
            { name: "Messages", value: String(messages.length), inline: true },
          ],
          color: COLORS.deepGreen,
        }),
      ],
      files: [attachment],
    });
  } catch (error) {
    logError("tickets/send-transcript", error);
    return respondError(
      interaction,
      "The transcript could not be saved to the ticket log, so the ticket was not closed. Please try again or contact an administrator."
    );
  }

  db.tickets.close(ticket.id);
  await respondSuccess(
    interaction,
    "Ticket closed and transcript saved. This channel will be deleted in 5 seconds."
  );

  setTimeout(() => {
    interaction.channel
      .delete(`Ticket #${ticket.id} closed by ${interaction.user.tag}`)
      .catch(error => logError("tickets/delete-channel", error));
  }, 5000);
}

async function handleButton(interaction) {
  const action = interaction.customId.split(":")[1];
  if (action === "open") return handleOpen(interaction);
  if (action === "claim") return handleClaim(interaction);
  if (action === "close") return handleClose(interaction);
  return null;
}

module.exports = { handleButton };
