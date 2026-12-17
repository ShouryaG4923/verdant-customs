"use strict";

/*
 * Executive-only capabilities for Verdant AI.
 *
 * The AI model never touches Discord directly: it can only ask for these named
 * tools, and every call is executed here after re-checking that the person who
 * made the request is an Executive+ member (or the server owner). Read tools
 * and action tools use the same gate.
 */

const {
  ChannelType,
  ContainerBuilder,
  PermissionFlagsBits,
} = require("discord.js");
const { brandFooter } = require("../config");
const db = require("../db");
const {
  COLORS,
  brandEmbed,
  divider,
  infractionLogEmbed,
  parseDuration,
  text,
  truncate,
  v2,
} = require("../ui");
const {
  isAdmin,
  isStaff,
  isExecutive,
  botCanManageRole,
  memberCanManageRole,
} = require("../permissions");
const { infractionLog, purgeLog, logError } = require("../logging");

const FOURTEEN_DAYS = 14 * 86_400_000;
const MAX_TIMEOUT = 28 * 86_400_000;
const MAX_PURGE = 500;

/* ------------------------------------------------------------ tool schemas */

const TOOL_DECLARATIONS = Object.freeze([
  {
    name: "get_server_overview",
    description:
      "Get an overview of the Discord server: name, owner, created date, member count, channel/role/emoji counts, boost level and verification level.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "list_channels",
    description:
      "List channels on the server with their ID, name, type, category, slowmode and position. Optionally filter by type or search text.",
    parameters: {
      type: "OBJECT",
      properties: {
        type: {
          type: "STRING",
          description: "Optional channel type filter: text, voice, category, forum, announcement, stage.",
        },
        query: { type: "STRING", description: "Optional text to match in channel names." },
      },
    },
  },
  {
    name: "get_channel_info",
    description:
      "Get detailed information about one channel: topic, category, slowmode, permissions and overwrites. Accepts channel name, mention or ID.",
    parameters: {
      type: "OBJECT",
      properties: {
        channel: { type: "STRING", description: "Channel name, #name, mention or ID." },
      },
      required: ["channel"],
    },
  },
  {
    name: "read_messages",
    description:
      "Read recent messages in a text channel to inspect what was said. Returns author, content and timestamps.",
    parameters: {
      type: "OBJECT",
      properties: {
        channel: { type: "STRING", description: "Channel name, mention or ID. Defaults to the current channel." },
        limit: { type: "INTEGER", description: "How many recent messages to read (1-50, default 20)." },
      },
    },
  },
  {
    name: "list_roles",
    description:
      "List the server roles with ID, name, position, member count and key permissions.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "list_members",
    description:
      "List server members, optionally filtered by role name/ID or a name search. Returns ID, username, display name, join date and roles.",
    parameters: {
      type: "OBJECT",
      properties: {
        role: { type: "STRING", description: "Optional role name, mention or ID to filter members." },
        query: { type: "STRING", description: "Optional username/nickname search text." },
        limit: { type: "INTEGER", description: "Maximum members to return (default 25, max 100)." },
      },
    },
  },
  {
    name: "get_member",
    description:
      "Look up one member by username, nickname, mention or user ID. Returns roles, join date, account age, timeout status, staff/executive flags, warnings/infractions and blacklist status.",
    parameters: {
      type: "OBJECT",
      properties: {
        user: { type: "STRING", description: "Username, display name, mention or user ID." },
      },
      required: ["user"],
    },
  },
  {
    name: "list_blacklist",
    description: "List blacklisted users recorded in the server database.",
    parameters: {
      type: "OBJECT",
      properties: {
        limit: { type: "INTEGER", description: "Maximum entries (default 50, max 100)." },
      },
    },
  },
  {
    name: "purge_messages",
    description:
      "Bulk-delete recent messages in a text channel (like /purge). Use this when an executive asks to purge/clear chat. Defaults to the current channel and 100 messages.",
    parameters: {
      type: "OBJECT",
      properties: {
        channel: { type: "STRING", description: "Channel name, mention or ID. Defaults to the current channel." },
        amount: { type: "INTEGER", description: "How many messages to delete (1-500, default 100)." },
        user: { type: "STRING", description: "Optional: only delete messages from this member (name, mention or ID)." },
        reason: { type: "STRING", description: "Optional reason for the purge log." },
      },
    },
  },
  {
    name: "send_message",
    description: "Send a message to a text channel on the server (no pings).",
    parameters: {
      type: "OBJECT",
      properties: {
        channel: { type: "STRING", description: "Channel name, mention or ID. Defaults to the current channel." },
        content: { type: "STRING", description: "Message text (1-2000 characters)." },
      },
      required: ["content"],
    },
  },
  {
    name: "delete_message",
    description: "Delete a single message by its message ID in a channel.",
    parameters: {
      type: "OBJECT",
      properties: {
        message_id: { type: "STRING", description: "ID of the message to delete." },
        channel: { type: "STRING", description: "Channel name, mention or ID. Defaults to the current channel." },
      },
      required: ["message_id"],
    },
  },
  {
    name: "warn_member",
    description: "Warn a member: records a warning, DMs them and writes the infraction log.",
    parameters: {
      type: "OBJECT",
      properties: {
        user: { type: "STRING", description: "Member name, mention or user ID." },
        reason: { type: "STRING", description: "Reason for the warning (3-500 characters)." },
      },
      required: ["user", "reason"],
    },
  },
  {
    name: "timeout_member",
    description: "Time out (mute) a member for a duration such as \"10m\", \"1h\" or \"1d\" (10 seconds to 28 days).",
    parameters: {
      type: "OBJECT",
      properties: {
        user: { type: "STRING", description: "Member name, mention or user ID." },
        duration: { type: "STRING", description: "Duration like 10m, 1h, 12h, 1d (max 28d)." },
        reason: { type: "STRING", description: "Reason for the timeout." },
      },
      required: ["user", "duration", "reason"],
    },
  },
  {
    name: "remove_timeout",
    description: "Remove an active timeout from a member.",
    parameters: {
      type: "OBJECT",
      properties: {
        user: { type: "STRING", description: "Member name, mention or user ID." },
        reason: { type: "STRING", description: "Optional reason." },
      },
      required: ["user"],
    },
  },
  {
    name: "kick_member",
    description: "Kick a member from the server.",
    parameters: {
      type: "OBJECT",
      properties: {
        user: { type: "STRING", description: "Member name, mention or user ID." },
        reason: { type: "STRING", description: "Reason for the kick." },
      },
      required: ["user", "reason"],
    },
  },
  {
    name: "ban_member",
    description: "Ban a user from the server.",
    parameters: {
      type: "OBJECT",
      properties: {
        user: { type: "STRING", description: "Member name, mention or user ID." },
        reason: { type: "STRING", description: "Reason for the ban." },
        delete_message_seconds: {
          type: "INTEGER",
          description: "Optionally delete their recent messages: seconds from 0 to 604800 (max 7 days). Default 0.",
        },
      },
      required: ["user", "reason"],
    },
  },
  {
    name: "add_role",
    description: "Give a role to a member.",
    parameters: {
      type: "OBJECT",
      properties: {
        user: { type: "STRING", description: "Member name, mention or user ID." },
        role: { type: "STRING", description: "Role name, mention or ID." },
        reason: { type: "STRING", description: "Optional reason." },
      },
      required: ["user", "role"],
    },
  },
  {
    name: "remove_role",
    description: "Remove a role from a member.",
    parameters: {
      type: "OBJECT",
      properties: {
        user: { type: "STRING", description: "Member name, mention or user ID." },
        role: { type: "STRING", description: "Role name, mention or ID." },
        reason: { type: "STRING", description: "Optional reason." },
      },
      required: ["user", "role"],
    },
  },
  {
    name: "create_channel",
    description: "Create a new channel (text, voice, category, forum, announcement or stage).",
    parameters: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING", description: "Name of the new channel." },
        type: { type: "STRING", description: "Channel type: text (default), voice, category, forum, announcement or stage." },
        category: { type: "STRING", description: "Optional category name or ID to put the channel under." },
        topic: { type: "STRING", description: "Optional topic for text/forum channels." },
      },
      required: ["name"],
    },
  },
  {
    name: "delete_channel",
    description: "Delete a channel by name, mention or ID. Cannot delete the channel the conversation is happening in.",
    parameters: {
      type: "OBJECT",
      properties: {
        channel: { type: "STRING", description: "Channel name, mention or ID." },
        reason: { type: "STRING", description: "Optional reason." },
      },
      required: ["channel"],
    },
  },
  {
    name: "lock_channel",
    description: "Lock or unlock a channel for @everyone (deny/restore Send Messages; voice channels deny/restore Connect).",
    parameters: {
      type: "OBJECT",
      properties: {
        channel: { type: "STRING", description: "Channel name, mention or ID. Defaults to the current channel." },
        locked: { type: "BOOLEAN", description: "true to lock, false to unlock." },
      },
      required: ["locked"],
    },
  },
  {
    name: "rename_channel",
    description: "Rename a channel.",
    parameters: {
      type: "OBJECT",
      properties: {
        channel: { type: "STRING", description: "Channel name, mention or ID." },
        name: { type: "STRING", description: "New channel name." },
      },
      required: ["channel", "name"],
    },
  },
  {
    name: "set_slowmode",
    description: "Set slowmode on a text channel (0 to 21600 seconds).",
    parameters: {
      type: "OBJECT",
      properties: {
        channel: { type: "STRING", description: "Channel name, mention or ID. Defaults to the current channel." },
        seconds: { type: "INTEGER", description: "Slowmode in seconds (0 disables slowmode)." },
      },
      required: ["seconds"],
    },
  },
  {
    name: "set_nickname",
    description: "Change or reset a member's server nickname.",
    parameters: {
      type: "OBJECT",
      properties: {
        user: { type: "STRING", description: "Member name, mention or user ID." },
        nickname: { type: "STRING", description: "New nickname, or an empty string to reset it." },
      },
      required: ["user", "nickname"],
    },
  },
]);

/* ----------------------------------------------------------------- helpers */

const CHANNEL_TYPE_LABELS = {
  [ChannelType.GuildText]: "text",
  [ChannelType.GuildVoice]: "voice",
  [ChannelType.GuildCategory]: "category",
  [ChannelType.GuildAnnouncement]: "announcement",
  [ChannelType.GuildStageVoice]: "stage",
  [ChannelType.GuildForum]: "forum",
  [ChannelType.GuildMedia]: "media",
};

function channelTypeLabel(type) {
  return CHANNEL_TYPE_LABELS[type] || String(type);
}

function iso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function resolveMember(guild, input) {
  const raw = String(input ?? "").trim();
  if (!raw) return { error: "No member specified." };

  const mention = raw.match(/^<@!?(\d+)>$/);
  const id = mention ? mention[1] : /^\d{17,20}$/.test(raw) ? raw : null;
  if (id) {
    const cached = guild.members.cache.get(id);
    if (cached) return { member: cached };
    const fetched = await guild.members.fetch(id).catch(() => null);
    return fetched ? { member: fetched } : { error: `No member found with ID ${id}.` };
  }

  const target = guild.memberCount || 0;
  let members = [...guild.members.cache.values()];
  if (target === 0 || members.length < target) {
    try {
      const fetched = await guild.members.fetch({ time: 15_000 });
      members = [...fetched.values()];
    } catch {
      // Fall back to whatever is cached.
    }
  }

  const lower = raw.toLowerCase().replace(/^@/, "");
  const namesOf = member =>
    [member.user.username, member.user.globalName, member.user.tag, member.nickname, member.displayName]
      .filter(Boolean)
      .map(name => name.toLowerCase());

  const exact = members.filter(member => namesOf(member).includes(lower));
  const matches = exact.length ? exact : members.filter(member => namesOf(member).some(name => name.includes(lower)));
  if (matches.length === 1) return { member: matches[0] };
  if (matches.length > 1) {
    return {
      error: `Multiple members matched "${raw}": ${matches
        .slice(0, 8)
        .map(member => `${member.user.username} (${member.id})`)
        .join(", ")}. Use their user ID.`,
    };
  }
  return { error: `No member matched "${raw}".` };
}

async function resolveChannel(guild, input, fallback) {
  const raw = String(input ?? "").trim();
  if (!raw) return fallback ? { channel: fallback } : { error: "No channel specified." };

  const mention = raw.match(/^<#(\d+)>$/);
  const id = mention ? mention[1] : /^\d{17,20}$/.test(raw) ? raw : null;
  if (id) {
    const channel = guild.channels.cache.get(id) || (await guild.channels.fetch(id).catch(() => null));
    return channel ? { channel } : { error: `No channel found with ID ${id}.` };
  }

  const name = raw.replace(/^#/, "").toLowerCase();
  let channels = [...guild.channels.cache.values()];
  if (!channels.length) {
    try {
      const fetched = await guild.channels.fetch();
      channels = [...fetched.values()];
    } catch {
      // Fall back to cache.
    }
  }
  const exact = channels.filter(channel => channel.name?.toLowerCase() === name);
  const matches = exact.length ? exact : channels.filter(channel => channel.name?.toLowerCase().includes(name));
  if (matches.length === 1) return { channel: matches[0] };
  if (matches.length > 1) {
    return {
      error: `Multiple channels matched "${raw}": ${matches
        .slice(0, 8)
        .map(channel => `#${channel.name} (${channel.id})`)
        .join(", ")}. Use a channel ID.`,
    };
  }
  return { error: `No channel matched "${raw}".` };
}

function resolveRole(guild, input) {
  const raw = String(input ?? "").trim();
  if (!raw) return { error: "No role specified." };
  const mention = raw.match(/^<@&(\d+)>$/);
  const id = mention ? mention[1] : /^\d{17,20}$/.test(raw) ? raw : null;
  if (id) {
    const role = guild.roles.cache.get(id);
    return role ? { role } : { error: `No role found with ID ${id}.` };
  }
  const lower = raw.toLowerCase().replace(/^@/, "");
  const exact = guild.roles.cache.find(role => role.name.toLowerCase() === lower);
  if (exact) return { role: exact };
  const matches = guild.roles.cache.filter(role => role.name.toLowerCase().includes(lower));
  if (matches.size === 1) return { role: [...matches.values()][0] };
  if (matches.size > 1) {
    return {
      error: `Multiple roles matched "${raw}": ${[...matches.values()]
        .slice(0, 8)
        .map(role => `${role.name} (${role.id})`)
        .join(", ")}. Use a role ID.`,
    };
  }
  return { error: `No role matched "${raw}".` };
}

function normalizeDuration(input) {
  let raw = String(input ?? "").trim().toLowerCase();
  raw = raw
    .replace(/(\d+)\s*(seconds?|secs?|s)\b/g, "$1s")
    .replace(/(\d+)\s*(minutes?|mins?|m)\b/g, "$1m")
    .replace(/(\d+)\s*(hours?|hrs?|h)\b/g, "$1h")
    .replace(/(\d+)\s*(days?|d)\b/g, "$1d")
    .replace(/(\d+)\s*(weeks?|w)\b/g, "$1w")
    .replace(/\s+/g, "");
  if (/^\d+$/.test(raw)) raw = `${raw}m`;
  return parseDuration(raw);
}

function cleanReason(reason, fallback = "No reason provided.") {
  const cleaned = String(reason ?? "").trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, 500);
}

function canBotActInChannel(guild, channel, permission) {
  const me = guild.members.me;
  if (!me) return "I could not resolve my own server member.";
  if (!me.permissionsIn(channel).has(permission)) {
    return `I need the **${permission}** permission in <#${channel.id}>.`;
  }
  return null;
}

function canTargetMember(ctx, member) {
  const { guild, member: actor } = ctx;
  if (!member) return "Member not found.";
  if (member.id === guild.ownerId) return "The server owner cannot be targeted.";
  if (member.id === actor.id) return "You cannot target the person giving the instruction.";
  const me = guild.members.me;
  if (!me) return "I could not resolve my own server member.";
  if (member.roles.highest.position >= me.roles.highest.position) {
    return "My role is not above that member's highest role.";
  }
  if (!isAdmin(actor) && member.roles.highest.position >= actor.roles.highest.position) {
    return "That member's role is equal to or higher than the requester's highest role.";
  }
  return null;
}

function rolePermissionsSummary(role) {
  const checks = [
    ["Administrator", PermissionFlagsBits.Administrator],
    ["ManageGuild", PermissionFlagsBits.ManageGuild],
    ["ManageChannels", PermissionFlagsBits.ManageChannels],
    ["ManageRoles", PermissionFlagsBits.ManageRoles],
    ["ManageMessages", PermissionFlagsBits.ManageMessages],
    ["KickMembers", PermissionFlagsBits.KickMembers],
    ["BanMembers", PermissionFlagsBits.BanMembers],
    ["ModerateMembers", PermissionFlagsBits.ModerateMembers],
  ];
  return checks.filter(([, flag]) => role.permissions.has(flag)).map(([name]) => name);
}

function memberRoles(member) {
  return [...member.roles.cache.values()]
    .filter(role => role.id !== member.guild.id)
    .sort((a, b) => b.position - a.position)
    .map(role => role.name);
}

async function dmMember(member, embed) {
  return member
    .send({ embeds: [embed] })
    .then(() => true)
    .catch(() => false);
}

/* -------------------------------------------------------------- read tools */

async function getServerOverview(ctx) {
  const { guild } = ctx;
  const owner = await guild.fetchOwner().catch(() => null);
  const channels = [...guild.channels.cache.values()];
  const types = {};
  for (const channel of channels) {
    const label = channelTypeLabel(channel.type);
    types[label] = (types[label] || 0) + 1;
  }
  const roles = [...guild.roles.cache.values()].filter(role => role.id !== guild.id);
  return {
    ok: true,
    server: {
      id: guild.id,
      name: guild.name,
      description: guild.description || null,
      owner: owner ? `${owner.user.tag} (${owner.id})` : guild.ownerId,
      createdAt: iso(guild.createdAt),
      memberCount: guild.memberCount ?? guild.members.cache.size,
      channels: { total: channels.length, byType: types },
      roles: roles.length,
      emojis: guild.emojis?.cache?.size ?? 0,
      stickers: guild.stickers?.cache?.size ?? 0,
      boostLevel: guild.premiumTier ?? 0,
      boosts: guild.premiumSubscriptionCount ?? 0,
      verificationLevel: guild.verificationLevel,
      preferredLocale: guild.preferredLocale || null,
    },
  };
}

async function listChannels(ctx, args = {}) {
  const { guild } = ctx;
  let channels = [...guild.channels.cache.values()];
  if (!channels.length) {
    try {
      const fetched = await guild.channels.fetch();
      channels = [...fetched.values()];
    } catch {
      // Cache only.
    }
  }
  const typeFilter = String(args.type ?? "").trim().toLowerCase();
  const query = String(args.query ?? "").trim().toLowerCase();
  channels = channels.filter(channel => {
    if (typeFilter && channelTypeLabel(channel.type) !== typeFilter) return false;
    if (query && !channel.name?.toLowerCase().includes(query)) return false;
    return true;
  });
  channels.sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0));
  return {
    ok: true,
    total: channels.length,
    channels: channels.slice(0, 150).map(channel => ({
      id: channel.id,
      name: channel.name,
      type: channelTypeLabel(channel.type),
      category: channel.parent?.name || null,
      position: channel.rawPosition ?? channel.position ?? null,
      slowmode: channel.rateLimitPerUser ?? null,
      nsfw: channel.nsfw ?? null,
      userLimit: channel.userLimit ?? null,
    })),
    truncated: channels.length > 150,
  };
}

async function getChannelInfo(ctx, args = {}) {
  const resolved = await resolveChannel(ctx.guild, args.channel, ctx.channel);
  if (resolved.error) return { ok: false, error: resolved.error };
  const channel = resolved.channel;
  const overwrites = channel.permissionOverwrites?.cache
    ? [...channel.permissionOverwrites.cache.values()].slice(0, 25).map(overwrite => {
        const target =
          overwrite.type === 1
            ? `member:${ctx.guild.members.cache.get(overwrite.id)?.user?.username || overwrite.id}`
            : `role:${ctx.guild.roles.cache.get(overwrite.id)?.name || overwrite.id}`;
        return {
          target,
          allow: overwrite.allow.toArray().slice(0, 12),
          deny: overwrite.deny.toArray().slice(0, 12),
        };
      })
    : [];
  return {
    ok: true,
    channel: {
      id: channel.id,
      name: channel.name,
      type: channelTypeLabel(channel.type),
      category: channel.parent?.name || null,
      topic: channel.topic || null,
      position: channel.rawPosition ?? channel.position ?? null,
      createdAt: iso(channel.createdAt),
      slowmode: channel.rateLimitPerUser ?? null,
      nsfw: channel.nsfw ?? null,
      bitrate: channel.bitrate ?? null,
      userLimit: channel.userLimit ?? null,
      overwrites,
      overwritesTruncated: (channel.permissionOverwrites?.cache?.size ?? 0) > overwrites.length,
    },
  };
}

async function readMessages(ctx, args = {}) {
  const resolved = await resolveChannel(ctx.guild, args.channel, ctx.channel);
  if (resolved.error) return { ok: false, error: resolved.error };
  const channel = resolved.channel;
  if (!channel?.isTextBased?.() || !channel.messages) {
    return { ok: false, error: `<#${channel.id}> is not a text channel I can read.` };
  }
  const perms = canBotActInChannel(ctx.guild, channel, PermissionFlagsBits.ViewChannel);
  if (perms) return { ok: false, error: perms };
  const limit = Math.max(1, Math.min(50, Number(args.limit) || 20));
  let fetched;
  try {
    fetched = await channel.messages.fetch({ limit });
  } catch (error) {
    logError("ai-admin/read-messages", error);
    return { ok: false, error: "I could not read messages in that channel." };
  }
  const messages = [...fetched.values()]
    .reverse()
    .map(message => ({
      id: message.id,
      author: message.author ? `${message.author.tag} (${message.author.id})` : "unknown",
      bot: Boolean(message.author?.bot),
      content: truncate(message.content || "", 400),
      createdAt: iso(message.createdAt),
      attachments: message.attachments?.size ?? 0,
    }));
  return { ok: true, channel: { id: channel.id, name: channel.name }, count: messages.length, messages };
}

async function listRoles(ctx) {
  const { guild } = ctx;
  const roles = [...guild.roles.cache.values()]
    .filter(role => role.id !== guild.id)
    .sort((a, b) => b.position - a.position);
  const named = roles.filter(role => /[\p{L}\p{N}]/u.test(role.name));
  return {
    ok: true,
    total: roles.length,
    omittedSeparatorRoles: roles.length - named.length,
    roles: named.map(role => ({
      id: role.id,
      name: role.name,
      position: role.position,
      color: role.hexColor,
      hoist: role.hoist,
      managed: role.managed,
      mentionable: role.mentionable,
      members: guild.members.cache.filter(member => member.roles.cache.has(role.id)).size,
      keyPermissions: rolePermissionsSummary(role),
    })),
  };
}

async function getMember(ctx, args = {}) {
  const { guild } = ctx;
  const resolved = await resolveMember(guild, args.user);
  if (resolved.error) return { ok: false, error: resolved.error };
  const member = resolved.member;
  const infractions = db.infractions.forUser(guild.id, member.id, 10).map(row => ({
    id: row.id,
    type: row.type,
    reason: truncate(row.reason, 300),
    moderatorId: row.moderator_id,
    createdAt: iso(row.created_at),
  }));
  const blacklist = db.blacklist.get(guild.id, member.id);
  const timedOutUntil = member.communicationDisabledUntilTimestamp || null;
  return {
    ok: true,
    member: {
      id: member.id,
      username: member.user.username,
      displayName: member.displayName,
      tag: member.user.tag,
      bot: member.user.bot,
      accountCreatedAt: iso(member.user.createdAt),
      joinedAt: iso(member.joinedAt),
      roles: memberRoles(member),
      highestRole: member.roles.highest?.id === guild.id ? null : member.roles.highest?.name || null,
      isAdmin: isAdmin(member),
      isStaff: isStaff(member),
      isExecutive: isExecutive(member),
      timedOutUntil: timedOutUntil ? iso(timedOutUntil) : null,
      warningsAndInfractions: infractions,
      blacklisted: blacklist
        ? { reason: blacklist.reason, createdAt: iso(blacklist.created_at), by: blacklist.moderator_id }
        : null,
    },
  };
}

async function listMembers(ctx, args = {}) {
  const { guild } = ctx;
  const target = guild.memberCount || 0;
  let members = [...guild.members.cache.values()];
  if (target === 0 || members.length < target) {
    try {
      const fetched = await guild.members.fetch({ time: 15_000 });
      members = [...fetched.values()];
    } catch {
      // Cache only.
    }
  }
  let filterRole = null;
  if (args.role) {
    const resolved = resolveRole(guild, args.role);
    if (resolved.error) return { ok: false, error: resolved.error };
    filterRole = resolved.role;
  }
  const query = String(args.query ?? "").trim().toLowerCase();
  const limit = Math.max(1, Math.min(100, Number(args.limit) || 25));
  const filtered = members.filter(member => {
    if (filterRole && !member.roles.cache.has(filterRole.id)) return false;
    if (!query) return true;
    return [member.user.username, member.user.globalName, member.nickname, member.displayName]
      .filter(Boolean)
      .some(name => name.toLowerCase().includes(query));
  });
  return {
    ok: true,
    total: filtered.length,
    listed: Math.min(limit, filtered.length),
    members: filtered.slice(0, limit).map(member => ({
      id: member.id,
      username: member.user.username,
      displayName: member.displayName,
      bot: member.user.bot,
      joinedAt: iso(member.joinedAt),
      roles: memberRoles(member).slice(0, 8),
    })),
  };
}

async function listBlacklist(ctx, args = {}) {
  const limit = Math.max(1, Math.min(100, Number(args.limit) || 50));
  const rows = db.blacklist.list(ctx.guild.id, limit).map(row => ({
    userId: row.user_id,
    reason: truncate(row.reason, 300),
    moderatorId: row.moderator_id,
    createdAt: iso(row.created_at),
  }));
  return { ok: true, count: rows.length, entries: rows };
}

/* ------------------------------------------------------------ action tools */

async function purgeMessages(ctx, args = {}) {
  const { guild, channel: currentChannel, member: actor } = ctx;
  const resolved = await resolveChannel(guild, args.channel, currentChannel);
  if (resolved.error) return { ok: false, error: resolved.error };
  const channel = resolved.channel;
  if (!channel.isTextBased() || typeof channel.bulkDelete !== "function" || !channel.messages) {
    return { ok: false, error: `<#${channel.id}> is not a text channel I can purge.` };
  }
  const perms = canBotActInChannel(guild, channel, PermissionFlagsBits.ManageMessages);
  if (perms) return { ok: false, error: perms };

  const amount = args.amount === undefined || args.amount === null ? 100 : Number(args.amount);
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_PURGE) {
    return { ok: false, error: `Amount must be a whole number between 1 and ${MAX_PURGE}.` };
  }

  let targetUser = null;
  if (args.user) {
    const resolvedMember = await resolveMember(guild, args.user);
    if (resolvedMember.error) return { ok: false, error: resolvedMember.error };
    targetUser = resolvedMember.member.user;
  }

  let deletedCount = 0;
  let remaining = amount;
  let scanned = 0;
  let before = null;

  for (let pass = 0; pass < 12 && remaining > 0; pass += 1) {
    let fetched;
    try {
      fetched = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    } catch (error) {
      logError("ai-admin/purge-fetch", error);
      if (deletedCount === 0) return { ok: false, error: "I could not read that channel's messages. Check my permissions." };
      break;
    }
    if (!fetched.size) break;
    const all = [...fetched.values()];
    before = all[all.length - 1].id;
    scanned += all.length;

    let messages = all;
    if (targetUser) messages = messages.filter(message => message.author.id === targetUser.id);
    messages = messages.slice(0, remaining);
    if (!messages.length) {
      if (!targetUser || fetched.size < 100) break;
      continue;
    }

    const fresh = messages.filter(message => Date.now() - message.createdTimestamp < FOURTEEN_DAYS);
    const old = messages.filter(message => Date.now() - message.createdTimestamp >= FOURTEEN_DAYS);
    let removedThisPass = 0;

    try {
      if (fresh.length === 1) {
        await fresh[0].delete().catch(() => null);
        removedThisPass += 1;
      } else if (fresh.length > 1) {
        const deleted = await channel.bulkDelete(fresh, true);
        removedThisPass += deleted.size;
      }
    } catch (error) {
      logError("ai-admin/purge-delete", error);
      if (deletedCount === 0) {
        return { ok: false, error: "I could not delete those messages. Check my Manage Messages permission." };
      }
    }
    for (const message of old) {
      const removed = await message
        .delete()
        .then(() => true)
        .catch(() => false);
      if (removed) removedThisPass += 1;
    }

    if (removedThisPass === 0) break;
    deletedCount += removedThisPass;
    remaining -= removedThisPass;
    if (!targetUser && removedThisPass < messages.length) break;
    if (fetched.size < 100 && !targetUser) break;
  }

  const reason = cleanReason(args.reason, "Requested via Verdant AI.");
  if (deletedCount > 0) {
    try {
      const logContainer = new ContainerBuilder().setAccentColor(COLORS.deepGreen);
      logContainer.addTextDisplayComponents(text("## Messages Purged"));
      logContainer.addTextDisplayComponents(
        text(
          [
            `**Moderator:** ${actor.user} (${actor.user.id})`,
            `**Channel:** <#${channel.id}>`,
            `**Deleted:** ${deletedCount} message${deletedCount === 1 ? "" : "s"}`,
            targetUser ? `**Filtered user:** ${targetUser} (${targetUser.id})` : null,
            `**Reason:** ${truncate(reason, 500)}`,
            "**Source:** Verdant AI",
          ]
            .filter(Boolean)
            .join("\n")
        )
      );
      logContainer.addSeparatorComponents(divider());
      logContainer.addTextDisplayComponents(text(`-# ${brandFooter()}`));
      await purgeLog(guild, v2(logContainer));
    } catch (error) {
      logError("ai-admin/purge-log", error);
    }
  }

  return {
    ok: true,
    deleted: deletedCount,
    requested: amount,
    channel: { id: channel.id, name: channel.name },
    filteredUser: targetUser ? `${targetUser.tag} (${targetUser.id})` : null,
    scanned,
    note: deletedCount === 0 ? "No matching messages were found to delete." : undefined,
  };
}

async function sendMessage(ctx, args = {}) {
  const resolved = await resolveChannel(ctx.guild, args.channel, ctx.channel);
  if (resolved.error) return { ok: false, error: resolved.error };
  const channel = resolved.channel;
  const content = String(args.content ?? "").trim();
  if (!content) return { ok: false, error: "Message content is empty." };
  if (content.length > 2000) return { ok: false, error: "Message content must be 2000 characters or fewer." };
  const perms = canBotActInChannel(ctx.guild, channel, PermissionFlagsBits.SendMessages);
  if (perms) return { ok: false, error: perms };
  const sent = await channel
    .send({ content, allowedMentions: { parse: [] } })
    .catch(error => ({ error }));
  if (sent?.error) {
    logError("ai-admin/send-message", sent.error);
    return { ok: false, error: "I could not send that message. Check my permissions in the channel." };
  }
  return { ok: true, channel: { id: channel.id, name: channel.name }, messageId: sent.id };
}

async function deleteMessage(ctx, args = {}) {
  const resolved = await resolveChannel(ctx.guild, args.channel, ctx.channel);
  if (resolved.error) return { ok: false, error: resolved.error };
  const channel = resolved.channel;
  const messageId = String(args.message_id ?? "").trim();
  if (!/^\d{17,20}$/.test(messageId)) return { ok: false, error: "Invalid message ID." };
  const perms = canBotActInChannel(ctx.guild, channel, PermissionFlagsBits.ManageMessages);
  if (perms) return { ok: false, error: perms };
  const message = await channel.messages.fetch(messageId).catch(() => null);
  if (!message) return { ok: false, error: `Message ${messageId} was not found in <#${channel.id}>.` };
  const deleted = await message
    .delete()
    .then(() => true)
    .catch(() => false);
  if (!deleted) return { ok: false, error: "I could not delete that message." };
  return { ok: true, messageId, channel: { id: channel.id, name: channel.name } };
}

async function warnMember(ctx, args = {}) {
  const { guild, member: actor } = ctx;
  const resolved = await resolveMember(guild, args.user);
  if (resolved.error) return { ok: false, error: resolved.error };
  const member = resolved.member;
  const reason = String(args.reason ?? "").trim();
  if (reason.length < 3 || reason.length > 500) {
    return { ok: false, error: "Reason must be between 3 and 500 characters." };
  }
  if (member.user.bot) return { ok: false, error: "Bots cannot be warned." };
  const targetError = canTargetMember(ctx, member);
  if (targetError) return { ok: false, error: targetError };

  try {
    db.infractions.add({
      guildId: guild.id,
      userId: member.id,
      moderatorId: actor.id,
      type: "warn",
      reason,
    });
  } catch (error) {
    logError("ai-admin/warn-record", error);
  }
  await dmMember(
    member,
    brandEmbed({
      title: "Infraction · warn",
      description: `You received a warning in **${guild.name}**.\n\n**Reason:** ${reason}`,
      color: COLORS.deepGreen,
    })
  );
  try {
    await infractionLog(
      guild,
      infractionLogEmbed({
        type: "warn",
        user: member.user,
        moderator: actor.user,
        reason,
        createdAt: Date.now(),
      })
    );
  } catch (error) {
    logError("ai-admin/warn-log", error);
  }
  return { ok: true, warned: `${member.user.tag} (${member.id})`, reason };
}

async function timeoutMember(ctx, args = {}) {
  const { guild, member: actor } = ctx;
  const resolved = await resolveMember(guild, args.user);
  if (resolved.error) return { ok: false, error: resolved.error };
  const member = resolved.member;
  const reason = String(args.reason ?? "").trim();
  if (reason.length < 3 || reason.length > 500) {
    return { ok: false, error: "Reason must be between 3 and 500 characters." };
  }
  if (member.user.bot) return { ok: false, error: "Bots cannot be timed out." };
  const targetError = canTargetMember(ctx, member);
  if (targetError) return { ok: false, error: targetError };
  const timeoutMs = normalizeDuration(args.duration);
  if (!timeoutMs || timeoutMs < 10_000 || timeoutMs > MAX_TIMEOUT) {
    return { ok: false, error: "Duration must be between 10 seconds and 28 days (for example 10m, 1h, 1d)." };
  }
  const me = guild.members.me;
  if (!me?.permissions.has(PermissionFlagsBits.ModerateMembers)) {
    return { ok: false, error: "I need the **Moderate Members** permission to time out members." };
  }
  const reasonForDiscord = `timeout: ${reason} (by ${actor.user.tag} via Verdant AI)`;
  try {
    await member.timeout(timeoutMs, reasonForDiscord);
  } catch (error) {
    logError("ai-admin/timeout", error);
    return { ok: false, error: "I could not time out that member. Check my role position and permissions." };
  }
  try {
    db.infractions.add({
      guildId: guild.id,
      userId: member.id,
      moderatorId: actor.id,
      type: "timeout",
      reason,
    });
  } catch (error) {
    logError("ai-admin/timeout-record", error);
  }
  await dmMember(
    member,
    brandEmbed({
      title: "Infraction · timeout",
      description: `You were timed out in **${guild.name}**.\n\n**Reason:** ${reason}`,
      fields: [{ name: "Duration", value: `${Math.round(timeoutMs / 60000)} minute(s)`, inline: true }],
      color: COLORS.deepGreen,
    })
  );
  try {
    await infractionLog(
      guild,
      infractionLogEmbed({
        type: "timeout",
        user: member.user,
        moderator: actor.user,
        reason,
        createdAt: Date.now(),
      })
    );
  } catch (error) {
    logError("ai-admin/timeout-log", error);
  }
  return {
    ok: true,
    timedOut: `${member.user.tag} (${member.id})`,
    durationMinutes: Math.round(timeoutMs / 60000),
    reason,
  };
}

async function removeTimeout(ctx, args = {}) {
  const { guild, member: actor } = ctx;
  const resolved = await resolveMember(guild, args.user);
  if (resolved.error) return { ok: false, error: resolved.error };
  const member = resolved.member;
  const me = guild.members.me;
  if (!me?.permissions.has(PermissionFlagsBits.ModerateMembers)) {
    return { ok: false, error: "I need the **Moderate Members** permission to remove timeouts." };
  }
  const reason = cleanReason(args.reason, `Timeout removed by ${actor.user.tag} via Verdant AI.`);
  try {
    await member.timeout(null, reason);
  } catch (error) {
    logError("ai-admin/remove-timeout", error);
    return { ok: false, error: "I could not remove that member's timeout." };
  }
  return { ok: true, timeoutRemovedFor: `${member.user.tag} (${member.id})` };
}

async function kickMember(ctx, args = {}) {
  const { guild, member: actor } = ctx;
  const resolved = await resolveMember(guild, args.user);
  if (resolved.error) return { ok: false, error: resolved.error };
  const member = resolved.member;
  const reason = String(args.reason ?? "").trim();
  if (reason.length < 3 || reason.length > 500) {
    return { ok: false, error: "Reason must be between 3 and 500 characters." };
  }
  if (member.user.bot) return { ok: false, error: "Bots cannot be kicked with this tool." };
  const targetError = canTargetMember(ctx, member);
  if (targetError) return { ok: false, error: targetError };
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.KickMembers)) {
    return { ok: false, error: "I need the **Kick Members** permission to kick members." };
  }
  await dmMember(
    member,
    brandEmbed({
      title: "Infraction · kick",
      description: `You were kicked from **${guild.name}**.\n\n**Reason:** ${reason}`,
      color: COLORS.deepGreen,
    })
  );
  try {
    await member.kick(`kicked: ${reason} (by ${actor.user.tag} via Verdant AI)`);
  } catch (error) {
    logError("ai-admin/kick", error);
    return { ok: false, error: "I could not kick that member. Check my role position and permissions." };
  }
  try {
    db.infractions.add({
      guildId: guild.id,
      userId: member.id,
      moderatorId: actor.id,
      type: "kick",
      reason,
    });
  } catch (error) {
    logError("ai-admin/kick-record", error);
  }
  try {
    await infractionLog(
      guild,
      infractionLogEmbed({
        type: "kick",
        user: member.user,
        moderator: actor.user,
        reason,
        createdAt: Date.now(),
      })
    );
  } catch (error) {
    logError("ai-admin/kick-log", error);
  }
  return { ok: true, kicked: `${member.user.tag} (${member.id})`, reason };
}

async function banMember(ctx, args = {}) {
  const { guild, member: actor } = ctx;
  const resolved = await resolveMember(guild, args.user);
  if (resolved.error) return { ok: false, error: resolved.error };
  const member = resolved.member;
  const reason = String(args.reason ?? "").trim();
  if (reason.length < 3 || reason.length > 500) {
    return { ok: false, error: "Reason must be between 3 and 500 characters." };
  }
  if (member.user.bot) return { ok: false, error: "Bots cannot be banned with this tool." };
  const targetError = canTargetMember(ctx, member);
  if (targetError) return { ok: false, error: targetError };
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.BanMembers)) {
    return { ok: false, error: "I need the **Ban Members** permission to ban members." };
  }
  const deleteSeconds = Math.max(0, Math.min(604_800, Number(args.delete_message_seconds) || 0));
  await dmMember(
    member,
    brandEmbed({
      title: "Infraction · ban",
      description: `You were banned from **${guild.name}**.\n\n**Reason:** ${reason}`,
      color: COLORS.deepGreen,
    })
  );
  try {
    await guild.members.ban(member.id, {
      reason: `banned: ${reason} (by ${actor.user.tag} via Verdant AI)`,
      deleteMessageSeconds: deleteSeconds,
    });
  } catch (error) {
    logError("ai-admin/ban", error);
    return { ok: false, error: "I could not ban that member. Check my role position and permissions." };
  }
  try {
    db.infractions.add({
      guildId: guild.id,
      userId: member.id,
      moderatorId: actor.id,
      type: "ban",
      reason,
    });
  } catch (error) {
    logError("ai-admin/ban-record", error);
  }
  try {
    await infractionLog(
      guild,
      infractionLogEmbed({
        type: "ban",
        user: member.user,
        moderator: actor.user,
        reason,
        createdAt: Date.now(),
      })
    );
  } catch (error) {
    logError("ai-admin/ban-log", error);
  }
  return { ok: true, banned: `${member.user.tag} (${member.id})`, reason, deleteMessageSeconds: deleteSeconds };
}

async function changeRole(ctx, args = {}, add) {
  const { guild, member: actor } = ctx;
  const resolvedMember = await resolveMember(guild, args.user);
  if (resolvedMember.error) return { ok: false, error: resolvedMember.error };
  const member = resolvedMember.member;
  const resolvedRole = resolveRole(guild, args.role);
  if (resolvedRole.error) return { ok: false, error: resolvedRole.error };
  const role = resolvedRole.role;
  if (role.id === guild.id) return { ok: false, error: "The @everyone role cannot be added or removed." };
  if (role.managed) return { ok: false, error: `The role "${role.name}" is managed by an integration and cannot be assigned manually.` };
  if (!botCanManageRole(guild, role)) {
    return { ok: false, error: `My role is not above "${role.name}", so I cannot manage it.` };
  }
  if (!memberCanManageRole(guild, actor, role)) {
    return { ok: false, error: `You cannot manage the role "${role.name}" because it is not below your highest role.` };
  }
  if (member.id === guild.ownerId) return { ok: false, error: "The server owner's roles cannot be changed." };
  const reason = cleanReason(args.reason, `${add ? "Added" : "Removed"} role via Verdant AI by ${actor.user.tag}.`);
  try {
    if (add) await member.roles.add(role.id, reason);
    else await member.roles.remove(role.id, reason);
  } catch (error) {
    logError("ai-admin/role", error);
    return { ok: false, error: `I could not ${add ? "add" : "remove"} that role. Check my permissions and role position.` };
  }
  return {
    ok: true,
    member: `${member.user.tag} (${member.id})`,
    role: `${role.name} (${role.id})`,
    action: add ? "added" : "removed",
  };
}

async function createChannel(ctx, args = {}) {
  const { guild, member: actor } = ctx;
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageChannels)) {
    return { ok: false, error: "I need the **Manage Channels** permission to create channels." };
  }
  const name = String(args.name ?? "").trim();
  if (!name) return { ok: false, error: "A channel name is required." };
  const typeMap = {
    text: ChannelType.GuildText,
    voice: ChannelType.GuildVoice,
    category: ChannelType.GuildCategory,
    forum: ChannelType.GuildForum,
    announcement: ChannelType.GuildAnnouncement,
    news: ChannelType.GuildAnnouncement,
    stage: ChannelType.GuildStageVoice,
  };
  const typeKey = String(args.type ?? "text").trim().toLowerCase();
  const type = typeMap[typeKey];
  if (type === undefined) {
    return { ok: false, error: "Channel type must be one of: text, voice, category, forum, announcement, stage." };
  }
  let parent = null;
  if (args.category) {
    const resolved = await resolveChannel(guild, args.category, null);
    if (resolved.error) return { ok: false, error: resolved.error };
    if (resolved.channel.type !== ChannelType.GuildCategory) {
      return { ok: false, error: `#${resolved.channel.name} is not a category.` };
    }
    parent = resolved.channel;
  }
  const options = { name: name.slice(0, 100), type, reason: `Created via Verdant AI by ${actor.user.tag}` };
  if (parent) options.parent = parent.id;
  if (args.topic && (type === ChannelType.GuildText || type === ChannelType.GuildForum || type === ChannelType.GuildAnnouncement)) {
    options.topic = String(args.topic).slice(0, 1024);
  }
  try {
    const channel = await guild.channels.create(options);
    return {
      ok: true,
      created: { id: channel.id, name: channel.name, type: channelTypeLabel(channel.type), category: channel.parent?.name || null },
    };
  } catch (error) {
    logError("ai-admin/create-channel", error);
    return { ok: false, error: "I could not create that channel. Check my permissions and category limits." };
  }
}

async function deleteChannel(ctx, args = {}) {
  const { guild, member: actor, channel: currentChannel } = ctx;
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageChannels)) {
    return { ok: false, error: "I need the **Manage Channels** permission to delete channels." };
  }
  const resolved = await resolveChannel(guild, args.channel, null);
  if (resolved.error) return { ok: false, error: resolved.error };
  const channel = resolved.channel;
  if (channel.id === currentChannel?.id) {
    return { ok: false, error: "I cannot delete the channel this conversation is happening in." };
  }
  const reason = cleanReason(args.reason, `Deleted via Verdant AI by ${actor.user.tag}`);
  const name = channel.name;
  const id = channel.id;
  try {
    await channel.delete(reason);
  } catch (error) {
    logError("ai-admin/delete-channel", error);
    return { ok: false, error: "I could not delete that channel. Check my permissions and role position." };
  }
  return { ok: true, deleted: { id, name } };
}

async function lockChannel(ctx, args = {}) {
  const { guild, member: actor } = ctx;
  const resolved = await resolveChannel(guild, args.channel, ctx.channel);
  if (resolved.error) return { ok: false, error: resolved.error };
  const channel = resolved.channel;
  const perms = canBotActInChannel(guild, channel, PermissionFlagsBits.ManageChannels);
  if (perms) return { ok: false, error: perms };
  const locked = Boolean(args.locked);
  const updates = {};
  if (channel.type === ChannelType.GuildVoice || channel.type === ChannelType.GuildStageVoice) {
    updates.Connect = locked ? false : null;
  } else if (channel.type === ChannelType.GuildCategory) {
    updates.SendMessages = locked ? false : null;
  } else {
    updates.SendMessages = locked ? false : null;
  }
  const reason = `${locked ? "Locked" : "Unlocked"} via Verdant AI by ${actor.user.tag}`;
  try {
    await channel.permissionOverwrites.edit(guild.id, updates, { reason });
  } catch (error) {
    logError("ai-admin/lock-channel", error);
    return { ok: false, error: "I could not update that channel's permissions." };
  }
  return { ok: true, channel: { id: channel.id, name: channel.name }, locked };
}

async function renameChannel(ctx, args = {}) {
  const { guild, member: actor } = ctx;
  const resolved = await resolveChannel(guild, args.channel, null);
  if (resolved.error) return { ok: false, error: resolved.error };
  const channel = resolved.channel;
  const perms = canBotActInChannel(guild, channel, PermissionFlagsBits.ManageChannels);
  if (perms) return { ok: false, error: perms };
  const name = String(args.name ?? "").trim();
  if (!name) return { ok: false, error: "A new name is required." };
  const previous = channel.name;
  try {
    await channel.setName(name.slice(0, 100), `Renamed via Verdant AI by ${actor.user.tag}`);
  } catch (error) {
    logError("ai-admin/rename-channel", error);
    return { ok: false, error: "I could not rename that channel. Check my permissions." };
  }
  return { ok: true, channel: { id: channel.id, previousName: previous, newName: channel.name } };
}

async function setSlowmode(ctx, args = {}) {
  const { guild, member: actor } = ctx;
  const resolved = await resolveChannel(guild, args.channel, ctx.channel);
  if (resolved.error) return { ok: false, error: resolved.error };
  const channel = resolved.channel;
  if (!channel.isTextBased() || typeof channel.setRateLimitPerUser !== "function") {
    return { ok: false, error: `<#${channel.id}> does not support slowmode.` };
  }
  const perms = canBotActInChannel(guild, channel, PermissionFlagsBits.ManageChannels);
  if (perms) return { ok: false, error: perms };
  const seconds = Number(args.seconds);
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 21_600) {
    return { ok: false, error: "Slowmode must be a whole number of seconds between 0 and 21600." };
  }
  try {
    await channel.setRateLimitPerUser(seconds, `Slowmode set via Verdant AI by ${actor.user.tag}`);
  } catch (error) {
    logError("ai-admin/slowmode", error);
    return { ok: false, error: "I could not change slowmode in that channel." };
  }
  return { ok: true, channel: { id: channel.id, name: channel.name }, slowmodeSeconds: seconds };
}

async function setNickname(ctx, args = {}) {
  const { guild, member: actor } = ctx;
  const resolved = await resolveMember(guild, args.user);
  if (resolved.error) return { ok: false, error: resolved.error };
  const member = resolved.member;
  if (member.id === guild.ownerId) return { ok: false, error: "The server owner's nickname cannot be changed." };
  const me = guild.members.me;
  if (!me) return { ok: false, error: "I could not resolve my own server member." };
  if (!me.permissions.has(PermissionFlagsBits.ManageNicknames)) {
    return { ok: false, error: "I need the **Manage Nicknames** permission." };
  }
  if (me.roles.highest.position <= member.roles.highest.position) {
    return { ok: false, error: "My role is not above that member's highest role." };
  }
  const nickname = String(args.nickname ?? "").trim() || null;
  try {
    await member.setNickname(nickname ? nickname.slice(0, 32) : null, `Nickname changed via Verdant AI by ${actor.user.tag}`);
  } catch (error) {
    logError("ai-admin/nickname", error);
    return { ok: false, error: "I could not change that member's nickname." };
  }
  return { ok: true, member: `${member.user.tag} (${member.id})`, nickname: member.nickname || null };
}

/* --------------------------------------------------------------- dispatch */

const HANDLERS = Object.freeze({
  get_server_overview: getServerOverview,
  list_channels: listChannels,
  get_channel_info: getChannelInfo,
  read_messages: readMessages,
  list_roles: listRoles,
  list_members: listMembers,
  get_member: getMember,
  list_blacklist: listBlacklist,
  purge_messages: purgeMessages,
  send_message: sendMessage,
  delete_message: deleteMessage,
  warn_member: warnMember,
  timeout_member: timeoutMember,
  remove_timeout: removeTimeout,
  kick_member: kickMember,
  ban_member: banMember,
  add_role: (ctx, args) => changeRole(ctx, args, true),
  remove_role: (ctx, args) => changeRole(ctx, args, false),
  create_channel: createChannel,
  delete_channel: deleteChannel,
  lock_channel: lockChannel,
  rename_channel: renameChannel,
  set_slowmode: setSlowmode,
  set_nickname: setNickname,
});

function isExecutiveContext(ctx) {
  if (!ctx?.guild || !ctx?.member) return false;
  if (ctx.guild.ownerId === ctx.member.id) return true;
  return isExecutive(ctx.member);
}

async function executeTool(name, args = {}, ctx = {}) {
  const declaration = TOOL_DECLARATIONS.find(tool => tool.name === name);
  if (!declaration) return { ok: false, error: `Unknown tool "${name}".` };
  if (!isExecutiveContext(ctx)) {
    return { ok: false, error: "Only Executive+ members can ask Verdant AI to inspect or manage the server." };
  }
  const handler = HANDLERS[name];
  if (!handler) return { ok: false, error: `Tool "${name}" is not available.` };
  try {
    const result = await handler(ctx, args || {});
    const summary = result?.ok
      ? JSON.stringify(result).slice(0, 300)
      : `error: ${result?.error || "unknown error"}`;
    console.log(`[ai-tool] ${name} by ${ctx.member.user?.tag || ctx.member.id} -> ${summary}`);
    return result;
  } catch (error) {
    logError(`ai-tool/${name}`, error);
    return { ok: false, error: `The ${name} tool failed: ${error.message || "unknown error"}` };
  }
}

module.exports = {
  TOOL_DECLARATIONS,
  executeTool,
  isExecutiveContext,
  // exported for unit tests
  _internals: {
    resolveMember,
    resolveChannel,
    resolveRole,
    normalizeDuration,
  },
};
