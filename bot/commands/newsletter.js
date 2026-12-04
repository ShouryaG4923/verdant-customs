"use strict";

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
} = require("discord.js");
const { newsletterContent } = require("../newsletter");
const { getSetting } = require("../config");
const { isExecutive } = require("../permissions");
const { brandEmbed, COLORS, respondError, respondSuccess } = require("../ui");
const { logError } = require("../logging");

const HR_CHANNEL_ID = "1566878348620341399"; // HR team channel ID
const PUBLIC_CHANNEL_ID = "1575975164829634680"; // Public announcement channel

const data = new SlashCommandBuilder()
  .setName("newsletter")
  .setDescription("Post the official announcement to HR chat for approval, then publish it publicly.")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub
      .setName("preview")
      .setDescription("Send the newsletter to HR chat for approval.")
  );

async function sendToHr(interaction) {
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can send the newsletter.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const hrChannel =
    interaction.guild.channels.cache.get(HR_CHANNEL_ID) ||
    (await interaction.guild.channels.fetch(HR_CHANNEL_ID).catch(() => null));
  if (!hrChannel || !hrChannel.isTextBased()) {
    return respondError(interaction, "The HR channel could not be found. Check the channel ID.");
  }

  try {
    await hrChannel.send({
      content: `<@&${getSetting("executive_role", "0")}> **Newsletter awaiting approval.** Review below, then Approve & Publish or Reject.`.replace(
        "<@&0> ",
        ""
      ),
      embeds: newsletterContent().embeds,
      components: [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId("newsletter:approve")
            .setLabel("Approve & Publish")
            .setStyle(ButtonStyle.Success)
            .setEmoji("✅"),
          new ButtonBuilder()
            .setCustomId("newsletter:reject")
            .setLabel("Reject")
            .setStyle(ButtonStyle.Danger)
            .setEmoji("❌")
        ),
      ],
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    logError("newsletter/hr-post", error);
    return respondError(interaction, "The newsletter could not be posted to HR chat. Check my permissions there.");
  }

  return respondSuccess(interaction, "Newsletter sent to HR chat for approval.");
}

async function handleButton(interaction) {
  const action = interaction.customId.split(":")[1];

  if (action === "reject") {
    if (!isExecutive(interaction.member)) {
      return respondError(interaction, "Only **Executive+** can reject the newsletter.");
    }
    await interaction.update({
      embeds: [
        brandEmbed({
          title: "Newsletter Rejected",
          description: `Rejected by <@${interaction.user.id}>. Not published.`,
          color: COLORS.deepGreen,
        }),
      ],
      components: [],
    });
    return;
  }

  if (action === "approve") {
    if (!isExecutive(interaction.member)) {
      return respondError(interaction, "Only **Executive+** can approve the newsletter.");
    }

    await interaction.deferUpdate();

    const publicChannel =
      interaction.guild.channels.cache.get(PUBLIC_CHANNEL_ID) ||
      (await interaction.guild.channels.fetch(PUBLIC_CHANNEL_ID).catch(() => null));
    if (!publicChannel || !publicChannel.isTextBased()) {
      return respondError(interaction, "The public newsletter channel could not be found.");
    }

    try {
      const content = newsletterContent();
      await publicChannel.send({
        embeds: content.embeds,
        components: content.components,
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      logError("newsletter/public-post", error);
      return respondError(interaction, "The newsletter could not be published. Check my permissions there.");
    }

    await interaction.editReply({
      embeds: [
        brandEmbed({
          title: "Newsletter Published",
          description: `Approved by <@${interaction.user.id}> and published to <#${PUBLIC_CHANNEL_ID}>.`,
          color: COLORS.brightGreen,
        }),
      ],
      components: [],
    });
    return;
  }
  return undefined;
}

async function execute(interaction) {
  return sendToHr(interaction);
}

module.exports = { data, execute, handleButton };