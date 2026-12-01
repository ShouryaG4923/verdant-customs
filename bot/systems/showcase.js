"use strict";

const {
  ActionRowBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require("discord.js");
const { getSetting } = require("../config");
const db = require("../db");
const {
  COLORS,
  brandEmbed,
  errorEmbed,
  isValidHttpUrl,
  respondError,
  respondSuccess,
  showcaseControls,
  showcasePublicEmbed,
  showcaseReviewEmbed,
} = require("../ui");
const { isStaff } = require("../permissions");
const { sendTo, logError } = require("../logging");

async function showModal(interaction) {
  if (!getSetting("showcase_review_channel", "")) {
    return respondError(
      interaction,
      "The showcase review channel is not configured. Ask an administrator to run `/setup channel`."
    );
  }

  const modal = new ModalBuilder().setCustomId("showcase:submit").setTitle("Submit to Showcase");

  const imageUrl = new TextInputBuilder()
    .setCustomId("image_url")
    .setLabel("Image URL")
    .setPlaceholder("https://example.com/my-design.png")
    .setStyle(TextInputStyle.Short)
    .setMinLength(8)
    .setMaxLength(500)
    .setRequired(true);

  const description = new TextInputBuilder()
    .setCustomId("description")
    .setLabel("Description")
    .setPlaceholder("Tell us about the design and what you are proud of.")
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(10)
    .setMaxLength(1500)
    .setRequired(true);

  modal.addComponents(
    new ActionRowBuilder().addComponents(imageUrl),
    new ActionRowBuilder().addComponents(description)
  );

  await interaction.showModal(modal);
}

async function handleModal(interaction) {
  if (!interaction.inGuild() || !interaction.guild) {
    return respondError(interaction, "Showcase submissions are only available inside the server.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const imageUrl = interaction.fields.getTextInputValue("image_url").trim();
  const description = interaction.fields.getTextInputValue("description").trim();

  if (!isValidHttpUrl(imageUrl)) {
    return respondError(interaction, "The image URL must be a valid **http://** or **https://** link.");
  }
  if (description.length < 10 || description.length > 1500) {
    return respondError(interaction, "The description must be between 10 and 1,500 characters.");
  }

  const channelId = getSetting("showcase_review_channel", "");
  if (!channelId) {
    return respondError(interaction, "The showcase review channel is not configured.");
  }

  const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    return respondError(interaction, "The configured showcase review channel could not be found.");
  }

  let submission;
  try {
    submission = db.showcase.create({
      guildId: interaction.guildId,
      channelId: channel.id,
      userId: interaction.user.id,
      imageUrl,
      description,
    });
  } catch (error) {
    logError("showcase/create-record", error);
    return respondError(interaction, "The showcase submission could not be recorded. Please try again.");
  }

  try {
    const message = await channel.send({
      embeds: [showcaseReviewEmbed(submission)],
      components: [showcaseControls(submission.id, false)],
    });
    db.showcase.setMessage(submission.id, message.id);
  } catch (error) {
    logError("showcase/post", error);
    db.showcase.remove(submission.id);
    return respondError(interaction, "The showcase submission could not be posted. Check my channel permissions.");
  }

  await respondSuccess(interaction, "Your showcase submission is now waiting for staff review.");
}

async function handleButton(interaction) {
  const [, action, rawId] = interaction.customId.split(":");
  const id = Number.parseInt(rawId, 10);
  if (!Number.isFinite(id) || (action !== "approve" && action !== "reject")) return null;
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "Only staff can review showcase submissions.");
  }

  const submission = db.showcase.byId(id);
  if (!submission || submission.guild_id !== interaction.guildId) {
    return respondError(interaction, "That showcase submission no longer exists.");
  }
  if (submission.status !== "pending") {
    return respondError(interaction, "This showcase submission has already been reviewed.");
  }

  let publicMessage = null;
  let publicChannel = null;
  if (action === "approve") {
    if (!isValidHttpUrl(submission.image_url)) {
      return respondError(interaction, "This submission does not have a valid image URL.");
    }
    const publicChannelId = getSetting("showcase_public_channel", "");
    if (!publicChannelId) {
      return respondError(
        interaction,
        "The public showcase channel is not configured. Ask an administrator to run `/setup channel`."
      );
    }
    publicChannel = await interaction.guild.channels.fetch(publicChannelId).catch(() => null);
    if (!publicChannel || !publicChannel.isTextBased()) {
      return respondError(interaction, "The configured public showcase channel could not be found.");
    }
  }

  await interaction.deferUpdate();

  if (action === "approve") {
    try {
      publicMessage = await publicChannel.send({
        embeds: [showcasePublicEmbed(submission)],
      });
    } catch (error) {
      logError("showcase/post-public", error);
      return interaction.followUp({
        embeds: [
          errorEmbed("The public showcase post could not be sent. Check my channel permissions."),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }
  }

  const status = action === "approve" ? "approved" : "rejected";
  db.showcase.decide(id, status, interaction.user.id, publicMessage?.id || null);
  const updated = db.showcase.byId(id);

  await interaction.editReply({
    embeds: [showcaseReviewEmbed(updated)],
    components: [showcaseControls(updated.id, true)],
  });

  const user = await interaction.client.users.fetch(updated.user_id).catch(() => null);
  if (user) {
    await user
      .send({
        embeds: [
          brandEmbed({
            title: status === "approved" ? "Showcase Approved" : "Showcase Not Approved",
            description:
              status === "approved"
                ? `Your showcase submission was approved by ${interaction.user} and is now public.${publicMessage ? `\n\n[Jump to your post](${publicMessage.url})` : ""}`
                : `Your showcase submission was not approved this time. Contact a staff member if you would like more feedback.`,
            image: status === "approved" ? updated.image_url : undefined,
            color: status === "approved" ? COLORS.brightGreen : COLORS.deepGreen,
          }),
        ],
      })
      .catch(() => null);
  }

  await sendTo(
    interaction.guild,
    "log_channel",
    brandEmbed({
      title: status === "approved" ? "Showcase Approved" : "Showcase Rejected",
      description: `${interaction.user} reviewed a showcase submission.`,
      fields: [
        { name: "Submission", value: `#${updated.id}`, inline: true },
        { name: "Submitter", value: `<@${updated.user_id}>`, inline: true },
        { name: "Reviewer", value: `${interaction.user} (${interaction.user.id})`, inline: true },
      ],
      thumbnail: updated.image_url,
      color: status === "approved" ? COLORS.brightGreen : COLORS.deepGreen,
    })
  );
}

module.exports = { showModal, handleModal, handleButton };
