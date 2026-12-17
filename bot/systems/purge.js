"use strict";

const { ContainerBuilder, MessageFlags, PermissionFlagsBits } = require("discord.js");
const { brandFooter } = require("../config");
const {
  COLORS,
  divider,
  respondError,
  text,
  truncate,
  v2,
} = require("../ui");
const { isAdmin, isStaff } = require("../permissions");
const { logError, purgeLog } = require("../logging");

const FOURTEEN_DAYS = 14 * 86_400_000;

async function purgeMessages(interaction, { amount, user, reason }) {
  const guild = interaction.guild;
  if (!guild) return respondError(interaction, "Purge can only be used inside a server.");
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "You need the configured staff role to purge messages.");
  }
  if (
    !isAdmin(interaction.member) &&
    !interaction.member.permissions.has(PermissionFlagsBits.ManageMessages)
  ) {
    return respondError(interaction, "You need the **Manage Messages** permission to purge messages.");
  }

  const channel = interaction.channel;
  if (
    !channel ||
    !channel.isTextBased() ||
    typeof channel.bulkDelete !== "function" ||
    !channel.messages
  ) {
    return respondError(interaction, "Purge can only be used in a text channel.");
  }

  const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  if (!me || !me.permissionsIn(channel).has(PermissionFlagsBits.ManageMessages)) {
    return respondError(interaction, "I need the **Manage Messages** permission in this channel.");
  }

  const count = Number(amount);
  if (!Number.isInteger(count) || count < 1 || count > 100) {
    return respondError(interaction, "The amount must be a whole number between 1 and 100.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  let messages;
  try {
    const fetched = await channel.messages.fetch({
      limit: user ? 100 : count,
    });
    messages = [...fetched.values()];
    if (user) {
      messages = messages.filter(message => message.author.id === user.id).slice(0, count);
    }
  } catch (error) {
    logError("purge/fetch", error);
    return respondError(interaction, "I could not read this channel's messages. Check my permissions.");
  }

  if (!messages.length) {
    return respondError(interaction, "No messages matched that purge request.");
  }

  let deletedCount = 0;
  try {
    if (messages.length === 1) {
      await messages[0].delete();
      deletedCount = 1;
    } else {
      const deleted = await channel.bulkDelete(messages, true);
      deletedCount = deleted.size;

      const leftovers = messages.filter(message => !deleted.has(message.id));
      for (const message of leftovers) {
        if (Date.now() - message.createdTimestamp < FOURTEEN_DAYS) continue;
        const removed = await message
          .delete()
          .then(() => true)
          .catch(() => false);
        if (removed) deletedCount += 1;
      }
    }
  } catch (error) {
    logError("purge/delete", error);
    return respondError(
      interaction,
      "I could not delete those messages. Check my **Manage Messages** permission and try again."
    );
  }

  const logContainer = new ContainerBuilder().setAccentColor(COLORS.deepGreen);
  logContainer.addTextDisplayComponents(text("## Messages Purged"));
  logContainer.addTextDisplayComponents(
    text(
      [
        `**Moderator:** ${interaction.user} (${interaction.user.id})`,
        `**Channel:** <#${channel.id}>`,
        `**Deleted:** ${deletedCount} message${deletedCount === 1 ? "" : "s"}`,
        user ? `**Filtered user:** ${user} (${user.id})` : null,
        `**Reason:** ${truncate(reason || "No reason provided.", 500)}`,
      ]
        .filter(Boolean)
        .join("\n")
    )
  );
  logContainer.addSeparatorComponents(divider());
  logContainer.addTextDisplayComponents(text(`-# ${brandFooter()}`));
  await purgeLog(guild, v2(logContainer));

  const confirm = new ContainerBuilder().setAccentColor(COLORS.brightGreen);
  confirm.addTextDisplayComponents(text("## Purge Complete"));
  confirm.addTextDisplayComponents(
    text(`Deleted **${deletedCount}** message${deletedCount === 1 ? "" : "s"} in <#${channel.id}>.`)
  );
  confirm.addSeparatorComponents(divider());
  confirm.addTextDisplayComponents(text(`-# ${brandFooter()}`));
  return interaction.editReply(v2(confirm));
}

module.exports = { purgeMessages };
