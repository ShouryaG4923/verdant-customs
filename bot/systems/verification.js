"use strict";

const { MessageFlags } = require("discord.js");
const { getSetting } = require("../config");
const { COLORS, brandEmbed, respond, respondError, respondSuccess, row, linkButton } = require("../ui");
const { botCanManageRole } = require("../permissions");
const { verificationLog, logError } = require("../logging");
const dock = require("./dock");

async function handleButton(interaction) {
  if (!interaction.inGuild() || !interaction.guild) {
    return respondError(interaction, "Verification is only available inside the server.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const roleId = getSetting("verified_role", "");
  if (!roleId) {
    return respond(interaction, {
      embeds: [
        brandEmbed({
          title: "Verification Unavailable",
          description: "The verified role has not been configured yet. Please contact a staff member.",
          color: COLORS.deepGreen,
        }),
      ],
    });
  }

  const role =
    interaction.guild.roles.cache.get(roleId) ||
    (await interaction.guild.roles.fetch(roleId).catch(() => null));
  if (!role) {
    return respond(interaction, {
      embeds: [
        brandEmbed({
          title: "Verification Unavailable",
          description: "The configured verified role no longer exists. Please contact a staff member.",
          color: COLORS.deepGreen,
        }),
      ],
    });
  }

  if (!botCanManageRole(interaction.guild, role)) {
    return respond(interaction, {
      embeds: [
        brandEmbed({
          title: "Verification Unavailable",
          description:
            "I cannot assign the verified role. Please check that my role is above it and that it is not managed by an integration.",
          color: COLORS.deepGreen,
        }),
      ],
    });
  }

  const member = interaction.member;

  /*
   * Dock, when configured, is the source of truth for verification. If Dock
   * says the member is not verified we send them the link and stop. If Dock is
   * unreachable we fall back to the local one-click flow so nobody is stuck.
   */
  if (!member.roles.cache.has(role.id) && dock.configured()) {
    const result = await dock.status(member.id, member.user.username);
    if (result.available && !result.verified) {
      const url = result.url || `https://dock.gg/verify?pid=${encodeURIComponent(dock.PID || "")}`;
      return respond(interaction, {
        embeds: [
          brandEmbed({
            title: "Verify with Dock",
            description:
              "Finish verification through Dock, then press the button again.\n\nDock links your Roblox account to Discord and confirms you are a real customer.",
            color: COLORS.deepGreen,
          }),
        ],
        components: [row(linkButton("Open Dock", url))],
      });
    }
  }

  if (!member.roles.cache.has(role.id)) {
    await member.roles.add(role, "Member verified through the verification panel").catch(error => {
      logError("verification/add-role", error);
      throw error;
    });
  }

  const removedRoles = [];
  const unverifiedId = getSetting("unverified_role", "");
  if (unverifiedId && member.roles.cache.has(unverifiedId)) {
    const unverified =
      interaction.guild.roles.cache.get(unverifiedId) ||
      (await interaction.guild.roles.fetch(unverifiedId).catch(() => null));
    if (unverified && botCanManageRole(interaction.guild, unverified)) {
      await member.roles
        .remove(unverified, "Member verified")
        .then(() => removedRoles.push(unverified.name))
        .catch(error => logError("verification/remove-role", error));
    }
  }

  await verificationLog(
    interaction.guild,
    brandEmbed({
      title: "Member Verified",
      description: `${member} verified.`,
      thumbnail: member.user.displayAvatarURL({ size: 256 }),
      fields: [
        { name: "Member", value: `${member.user.tag} (${member.id})`, inline: true },
        { name: "Granted", value: `<@&${role.id}>`, inline: true },
        {
          name: "Removed",
          value: removedRoles.length ? removedRoles.join(", ") : "No roles removed",
          inline: true,
        },
      ],
      color: COLORS.brightGreen,
    })
  );

  await member
    .send({
      embeds: [
        brandEmbed({
          title: "You Are Verified",
          description: `You have been verified in **${interaction.guild.name}**. Welcome aboard!`,
          color: COLORS.brightGreen,
        }),
      ],
    })
    .catch(() => null);

  await respondSuccess(interaction, "You are verified. Welcome to Verdant Customs!");
}

module.exports = { handleButton };
