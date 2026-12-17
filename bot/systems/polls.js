"use strict";

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
} = require("discord.js");
const db = require("../db");
const { brandFooter } = require("../config");
const {
  COLORS,
  divider,
  respondError,
  text,
  truncate,
  v2,
} = require("../ui");
const { logError } = require("../logging");

const MAX_OPTIONS = 5;

function pollContainer(poll, results) {
  const { counts, total, userChoice } = results;
  const container = new ContainerBuilder().setAccentColor(COLORS.deepGreen);
  container.addTextDisplayComponents(text(`## ${truncate(poll.question, 250)}`));
  container.addTextDisplayComponents(
    text(
      `Poll by <@${poll.authorId}> • Click an option to vote, click it again to remove your vote.`
    )
  );
  container.addSeparatorComponents(divider());

  const lines = poll.options.map((option, index) => {
    const votes = counts[index] || 0;
    const percentage = total ? Math.round((votes / total) * 100) : 0;
    const filled = total ? Math.round((votes / total) * 10) : 0;
    const bar = "█".repeat(filled) + "░".repeat(10 - filled);
    return [
      `**${index + 1}. ${truncate(option, 80)}**`,
      `${bar} ${votes} vote${votes === 1 ? "" : "s"} (${percentage}%)`,
    ].join("\n");
  });
  container.addTextDisplayComponents(text(lines.join("\n\n")));
  container.addTextDisplayComponents(text(`**Total votes:** ${total}`));

  const row = new ActionRowBuilder();
  poll.options.forEach((option, index) => {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`poll:vote:${poll.id}:${index}`)
        .setLabel(truncate(option, 80))
        .setStyle(userChoice === index ? ButtonStyle.Primary : ButtonStyle.Secondary)
    );
  });
  container.addActionRowComponents(row);
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
  return v2(container);
}

async function createPoll(interaction, { question, options }) {
  if (!interaction.guildId) {
    return respondError(interaction, "Polls can only be created inside a server.");
  }
  if (!interaction.channel || !interaction.channel.isTextBased()) {
    return respondError(interaction, "Polls can only be created in a text channel.");
  }

  const cleanQuestion = String(question || "").trim();
  if (cleanQuestion.length < 3 || cleanQuestion.length > 250) {
    return respondError(interaction, "The poll question must be between 3 and 250 characters.");
  }

  const choices = (Array.isArray(options) ? options : [])
    .map(option => String(option || "").trim())
    .filter(Boolean);
  if (choices.length < 2) {
    return respondError(
      interaction,
      "Provide at least two choices using `options` (comma or newline separated) or `option1`–`option5`."
    );
  }
  if (choices.length > MAX_OPTIONS) {
    return respondError(interaction, `Polls can have at most ${MAX_OPTIONS} choices.`);
  }
  if (choices.some(choice => choice.length > 80)) {
    return respondError(interaction, "Each poll choice must be 80 characters or fewer.");
  }

  let poll;
  try {
    poll = db.polls.create({
      guildId: interaction.guildId,
      channelId: interaction.channelId,
      authorId: interaction.user.id,
      question: cleanQuestion,
      options: choices,
    });
  } catch (error) {
    logError("polls/create", error);
    return respondError(interaction, "The poll could not be saved. Please try again.");
  }

  const payload = pollContainer(poll, db.polls.results(poll.id, interaction.user.id));
  await interaction.reply(payload);

  try {
    const message = await interaction.fetchReply();
    db.polls.setMessage(poll.id, message.id);
  } catch (error) {
    logError("polls/message-id", error);
  }
}

async function handleButton(interaction) {
  if (!interaction.customId.startsWith("poll:vote:")) return;
  const [, , pollIdRaw, optionIndexRaw] = interaction.customId.split(":");
  const pollId = Number(pollIdRaw);
  const optionIndex = Number(optionIndexRaw);
  if (!Number.isInteger(pollId) || !Number.isInteger(optionIndex)) {
    return respondError(interaction, "That poll button is invalid.");
  }

  const poll = db.polls.get(pollId);
  if (!poll) return respondError(interaction, "This poll is no longer available.");
  if (poll.guildId !== interaction.guildId) {
    return respondError(interaction, "This poll belongs to a different server.");
  }
  if (optionIndex < 0 || optionIndex >= poll.options.length) {
    return respondError(interaction, "That poll choice no longer exists.");
  }

  db.polls.vote(poll.id, interaction.user.id, optionIndex);
  const results = db.polls.results(poll.id, interaction.user.id);
  return interaction.update(pollContainer(poll, results));
}

module.exports = { createPoll, handleButton };
