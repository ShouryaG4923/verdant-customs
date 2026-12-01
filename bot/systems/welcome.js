"use strict";

const { getSetting, isEnabled } = require("../config");
const { COLORS, brandEmbed, joinEmbed } = require("../ui");
const { generalLog, logError } = require("../logging");

function fillTemplate(template, member) {
  return String(template || "")
    .replaceAll("{user}", `<@${member.id}>`)
    .replaceAll("{server}", member.guild.name)
    .replaceAll("{membercount}", String(member.guild.memberCount));
}

async function fetchWelcomeChannel(guild) {
  const id = getSetting("welcome_channel", "");
  if (!id) return null;
  const channel =
    guild.channels.cache.get(id) || (await guild.channels.fetch(id).catch(() => null));
  return channel && channel.isTextBased() ? channel : null;
}

async function handleMemberAdd(member) {
  if (!member || member.user.bot) return;

  const channel = await fetchWelcomeChannel(member.guild);
  const message = fillTemplate(
    getSetting("welcome_message", "Welcome {user} to **{server}**!"),
    member
  );

  if (channel) {
    await channel
      .send({
        embeds: [
          joinEmbed({
            user: member.user,
            guild: member.guild,
            message,
            memberCount: member.guild.memberCount,
          }),
        ],
        allowedMentions: { users: [member.id], parse: [] },
      })
      .catch(error => logError("welcome/channel", error));
  }

  if (isEnabled("welcome_dm_enabled", true)) {
    const dmMessage = fillTemplate(
      getSetting("welcome_dm_message", "Thanks for joining **{server}**, {user}!"),
      member
    );
    await member
      .send({
        embeds: [
          brandEmbed({
            title: `Welcome to ${member.guild.name}`,
            description: dmMessage,
            color: COLORS.brightGreen,
            thumbnail: member.user.displayAvatarURL({ size: 256 }),
          }),
        ],
      })
      .catch(() => null);
  }

  await generalLog(
    member.guild,
    brandEmbed({
      title: "Member Joined",
      description: `${member} joined the server.`,
      thumbnail: member.user.displayAvatarURL({ size: 256 }),
      fields: [
        { name: "Member", value: `${member.user.tag} (${member.id})`, inline: true },
        { name: "Members", value: String(member.guild.memberCount), inline: true },
        {
          name: "Account created",
          value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`,
          inline: true,
        },
      ],
      color: COLORS.brightGreen,
    })
  );
}

async function handleMemberRemove(member) {
  if (!member || member.user.bot) return;
  await generalLog(
    member.guild,
    brandEmbed({
      title: "Member Left",
      description: `${member.user.tag} left the server.`,
      thumbnail: member.user.displayAvatarURL({ size: 256 }),
      fields: [
        { name: "Member", value: `${member.user.tag} (${member.id})`, inline: true },
        { name: "Members", value: String(member.guild.memberCount), inline: true },
        {
          name: "Joined",
          value: member.joinedTimestamp
            ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>`
            : "Unknown",
          inline: true,
        },
      ],
      color: COLORS.deepGreen,
    })
  );
}

module.exports = { handleMemberAdd, handleMemberRemove };
