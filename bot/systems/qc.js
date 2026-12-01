"use strict";

const { MessageFlags } = require("discord.js");
const { getSetting } = require("../config");
const db = require("../db");
const {
  COLORS,
  brandEmbed,
  isValidHttpUrl,
  qcControls,
  qcReviewEmbed,
  respondError,
  respondSuccess,
} = require("../ui");
const { isStaff } = require("../permissions");
const { sendTo, logError } = require("../logging");

async function submitFromCommand(interaction, { title, imageUrl, attachment, notes }) {
  if (!interaction.inGuild()) {
    return respondError(interaction, "Quality check submissions are only available inside the server.");
  }

  const channelId = getSetting("qc_channel", "");
  if (!channelId) {
    return respondError(interaction, "The QC queue is not configured. Ask an administrator to run `/setup channel`.");
  }

  const cleanTitle = String(title || "").trim();
  const cleanNotes = String(notes || "").trim();
  const cleanImage = String(attachment?.url || imageUrl || "").trim();

  if (!cleanTitle || cleanTitle.length > 100) {
    return respondError(interaction, "The title must be between 1 and 100 characters.");
  }
  if (!cleanImage) {
    return respondError(interaction, "Provide an image URL or attach an image to submit.");
  }
  if (!isValidHttpUrl(cleanImage)) {
    return respondError(interaction, "The image must be a valid **http://** or **https://** link.");
  }
  if (cleanNotes.length > 500) {
    return respondError(interaction, "Notes must be 500 characters or fewer.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    return respondError(interaction, "The configured QC channel could not be found.");
  }

  let submission;
  try {
    submission = db.qc.create({
      guildId: interaction.guildId,
      channelId: channel.id,
      userId: interaction.user.id,
      title: cleanTitle,
      imageUrl: cleanImage,
      notes: cleanNotes,
    });
  } catch (error) {
    logError("qc/create-record", error);
    return respondError(interaction, "The QC item could not be recorded. Please try again.");
  }

  try {
    const message = await channel.send({
      embeds: [qcReviewEmbed(submission)],
      components: [qcControls(submission.id, false)],
    });
    db.qc.setMessage(submission.id, message.id);
  } catch (error) {
    logError("qc/post", error);
    db.qc.remove(submission.id);
    return respondError(interaction, "The QC item could not be posted. Check my channel permissions.");
  }

  await respondSuccess(interaction, "Your item has been submitted to the QC queue.");
}

async function handleButton(interaction) {
  const [, action, rawId] = interaction.customId.split(":");
  const id = Number.parseInt(rawId, 10);
  if (!Number.isFinite(id) || (action !== "approve" && action !== "reject")) return null;
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "Only staff can review QC submissions.");
  }

  const submission = db.qc.byId(id);
  if (!submission || submission.guild_id !== interaction.guildId) {
    return respondError(interaction, "That QC submission no longer exists.");
  }
  if (submission.status !== "pending") {
    return respondError(interaction, "This QC submission has already been reviewed.");
  }

  const status = action === "approve" ? "approved" : "rejected";
  db.qc.decide(id, status, interaction.user.id);
  const updated = db.qc.byId(id);

  await interaction.update({
    embeds: [qcReviewEmbed(updated)],
    components: [qcControls(updated.id, true)],
  });

  const user = await interaction.client.users.fetch(updated.user_id).catch(() => null);
  if (user) {
    await user
      .send({
        embeds: [
          brandEmbed({
            title: status === "approved" ? "Quality Check Approved" : "Quality Check Rejected",
            description:
              status === "approved"
                ? `Your submission **${updated.title}** was approved by ${interaction.user}.`
                : `Your submission **${updated.title}** was not approved this time. Contact a staff member if you would like more feedback.`,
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
      title: status === "approved" ? "QC Approved" : "QC Rejected",
      description: `${interaction.user} reviewed **${updated.title}**.`,
      fields: [
        { name: "Submission", value: `#${updated.id}`, inline: true },
        { name: "Submitter", value: `<@${updated.user_id}>`, inline: true },
        { name: "Reviewer", value: `${interaction.user} (${interaction.user.id})`, inline: true },
      ],
      color: status === "approved" ? COLORS.brightGreen : COLORS.deepGreen,
    })
  );
}

module.exports = { submitFromCommand, handleButton };
