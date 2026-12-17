"use strict";

const { ContainerBuilder } = require("discord.js");
const { env, getSetting, isEnabled, brandFooter } = require("../config");
const { COLORS, brandEmbed, divider, text, v2 } = require("../ui");
const { generalLog, logError } = require("../logging");

function fillTemplate(template, member, { rulesMention = "" } = {}) {
  return String(template || "")
    .replaceAll("{user}", `<@${member.id}>`)
    .replaceAll("{server}", member.guild.name)
    .replaceAll("{membercount}", String(member.guild.memberCount))
    .replaceAll("{rules}", rulesMention || "the rules channel");
}

async function fetchTextChannel(guild, settingKey, envChannelId) {
  const id = getSetting(settingKey, "") || envChannelId || "";
  if (!id) return null;
  const channel =
    guild.channels.cache.get(id) || (await guild.channels.fetch(id).catch(() => null));
  return channel && channel.isTextBased() ? channel : null;
}

async function fetchWelcomeChannel(guild) {
  return fetchTextChannel(guild, "welcome_channel", env.welcomeChannelId);
}

async function fetchRulesChannel(guild) {
  return fetchTextChannel(guild, "rules_channel", env.rulesChannelId);
}

function welcomePayload(member, message, rulesMention) {
  const container = new ContainerBuilder().setAccentColor(COLORS.brightGreen);
  const lines = [
    `**Member:** ${member} (${member.user.tag})`,
    `**Member count:** #${member.guild.memberCount}`,
    `**Account created:** <t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`,
  ];
  if (rulesMention) lines.push(`**Rules:** ${rulesMention}`);

  container.addTextDisplayComponents(text(`## Welcome to ${member.guild.name}`));
  container.addTextDisplayComponents(text(message));
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(text(lines.join("\n")));
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));

  return v2(container, {
    allowedMentions: { users: [member.id], parse: [] },
  });
}

async function handleMemberAdd(member) {
  if (!member || member.user.bot) return;

  const [channel, rulesChannel] = await Promise.all([
    fetchWelcomeChannel(member.guild),
    fetchRulesChannel(member.guild),
  ]);
  const rulesMention = rulesChannel ? `<#${rulesChannel.id}>` : "";
  const template = getSetting("welcome_message", "Welcome {user} to **{server}**!");
  let message = fillTemplate(template, member, { rulesMention });

  if (rulesMention && !message.includes(rulesMention)) {
    message += `\n\nPlease take a moment to read the rules in ${rulesMention}.`;
  }

  if (channel) {
    await channel
      .send(welcomePayload(member, message, rulesMention))
      .catch(error => logError("welcome/channel", error));
  }

  if (isEnabled("welcome_dm_enabled", true)) {
    const dmMessage = fillTemplate(
      getSetting("welcome_dm_message", "Thanks for joining **{server}**, {user}!"),
      member,
      { rulesMention }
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
