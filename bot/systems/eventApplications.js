"use strict";

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
} = require("discord.js");
const { COLORS, brandEmbed, respondError } = require("../ui");
const { logError } = require("../logging");

const REVIEW_CHANNEL_ID = "1577953893453791346";
const APPLY_ID = "event:apply";
const APPROVE_PREFIX = "event:approve:";
const DENY_PREFIX = "event:deny:";

const REVIEWER_ROLE_IDS = new Set([
  "1518975023530901597", // Executive
  "1518975164463972465", // Co-Executive
  "1577021640468987904", // Assistant Executive
  "1455196560357982219", // Executive Board
  "1577124830518710432", // Developer
]);

const active = new Map();

const AFFIRMATIVE = /^(y|ye|yes|yeah|yep|yup|ok|okay|k|sure|confirm|confirmed|accept|accepted|agree|agreed|✅|👍)$/i;

const QUESTIONS = [
  {
    key: "server",
    label: "Server",
    question: "**1/6 — Server**\nWhat is your server's name?",
  },
  {
    key: "invite",
    label: "Permanent invite",
    question:
      "**2/6 — Permanent invite**\nWhat is your permanent invite link? It must stay active through **25 December**.",
  },
  {
    key: "day",
    label: "Preferred day",
    question:
      "**3/6 — Preferred day**\nWhich day would you like to host? Choose one from **14–25 December**.",
  },
  {
    key: "prize",
    label: "Prize",
    question:
      "**4/6 — Prize**\nWhat prize will your server contribute? Include its approximate **Robux value**.",
  },
  {
    key: "members",
    label: "Members",
    question: "**5/6 — Members**\nHow many members does your server have?",
  },
  {
    key: "confirm",
    label: "500+ Robux confirmation",
    question:
      "**6/6 — 500+ Robux check**\nPlease confirm the prize is worth **at least 500 Robux**. Reply **yes** to confirm.",
  },
];

function isReviewer(member) {
  if (!member) return false;
  if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
  if (member.guild?.ownerId === member.id) return true;
  return member.roles?.cache?.some(role => REVIEWER_ROLE_IDS.has(role.id)) || false;
}

function introEmbed(user) {
  return new EmbedBuilder()
    .setColor(COLORS.deepGreen)
    .setAuthor({
      name: "Verdant Customs",
      iconURL: user.displayAvatarURL({ size: 128 }),
    })
    .setTitle("🎄 The 12 Days of Winter — Server Application")
    .setDescription(
      "Please fill this out so our team can get back to you.\n\n" +
        "I'll ask **six quick questions** — answer each one in this DM.\n\n" +
        "**Requirements**\n" +
        "• A prize worth **at least 500 Robux**.\n" +
        "• A **permanent invite** that stays active through 25 December.\n\n" +
        "Type **cancel** at any time to stop."
    )
    .setFooter({ text: "Verdant Customs · The 12 Days of Winter 2026" });
}

function submittedEmbed(answers) {
  return new EmbedBuilder()
    .setColor(COLORS.brightGreen)
    .setTitle("✅ Application submitted")
    .setDescription(
      "Your server application is now with our team. We'll review it and get back to you in this DM.\n\n" +
        "**Keep your permanent invite active** and have your prize ready."
    )
    .addFields(
      { name: "Server", value: answers.server, inline: true },
      { name: "Preferred day", value: answers.day, inline: true },
      { name: "Members", value: answers.members, inline: true },
      { name: "Prize", value: answers.prize, inline: false },
      { name: "Permanent invite", value: answers.invite, inline: false }
    )
    .setFooter({ text: "Verdant Customs · The 12 Days of Winter 2026" })
    .setTimestamp();
}

function reviewEmbed(user, answers) {
  return new EmbedBuilder()
    .setColor(COLORS.deepGreen)
    .setAuthor({
      name: "The 12 Days of Winter · Server Application",
      iconURL: user.displayAvatarURL({ size: 128 }),
    })
    .setTitle("🎄 New server application")
    .setDescription(`Submitted by ${user} (\`${user.id}\`)`)
    .addFields(
      { name: "Server", value: answers.server, inline: true },
      { name: "Preferred day", value: answers.day, inline: true },
      { name: "Members", value: answers.members, inline: true },
      { name: "Prize", value: answers.prize, inline: false },
      { name: "Permanent invite", value: answers.invite, inline: false },
      { name: "500+ Robux confirmed", value: answers.confirm, inline: true },
      { name: "Status", value: "🟡 Pending review", inline: true }
    )
    .setFooter({ text: "Verdant Customs · The 12 Days of Winter 2026" })
    .setTimestamp();
}

function reviewRow(userId, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${APPROVE_PREFIX}${userId}`)
      .setLabel("Approve")
      .setEmoji("✅")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`${DENY_PREFIX}${userId}`)
      .setLabel("Deny")
      .setEmoji("❌")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled)
  );
}

function decisionEmbed(approved, reviewer) {
  return brandEmbed({
    title: approved ? "Application Approved" : "Application Not Approved",
    description: approved
      ? `Your server has been approved for **The 12 Days of Winter** by ${reviewer}.\n\n` +
        "We'll contact you with your day and next steps. Keep your permanent invite active and have your prize ready."
      : "Thank you for applying to **The 12 Days of Winter**. Your application was not approved this time.\n\n" +
        "You're welcome to apply again for a future event.",
    color: approved ? COLORS.brightGreen : COLORS.deepGreen,
  });
}

async function ask(dm, user, question, validator = null) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await dm.send(question);
    const collected = await dm
      .awaitMessages({
        filter: message => message.author.id === user.id && !message.author.bot,
        max: 1,
        time: 15 * 60 * 1000,
        errors: ["time"],
      })
      .catch(() => null);

    const message = collected?.first();
    if (!message) return { timedOut: true };

    const content = message.content.trim();
    if (!content) {
      await dm.send("Please reply with text so I can record your answer.");
      continue;
    }
    if (content.length > 1000) {
      await dm.send("That answer is a little long — please keep it under **1,000 characters**.");
      continue;
    }
    if (/^(cancel|stop|quit)$/i.test(content)) return { cancelled: true };
    if (validator && !validator.test(content)) {
      await dm.send(validator.message);
      continue;
    }
    return { content };
  }
  return { invalid: true };
}

async function startApplication(interaction) {
  if (!interaction.inGuild()) {
    return respondError(interaction, "Applications are only available inside the server.");
  }
  if (active.has(interaction.user.id)) {
    return interaction.reply({
      content: "You already have an application in progress — check your DMs.",
      flags: MessageFlags.Ephemeral,
    });
  }

  active.set(interaction.user.id, { startedAt: Date.now() });
  await interaction.reply({
    content: "Check your DMs — I've sent the application questions.",
    flags: MessageFlags.Ephemeral,
  });

  let dm;
  try {
    dm = await interaction.user.createDM();
  } catch (error) {
    active.delete(interaction.user.id);
    logError("event/apply-dm", error);
    return interaction.editReply({
      content:
        "I couldn't open a DM with you. Enable **Direct Messages** from server members, then try again.",
    });
  }

  try {
    await dm.send({ embeds: [introEmbed(interaction.user)] });
    const answers = {};

    for (const item of QUESTIONS) {
      const result = await ask(
        dm,
        interaction.user,
        item.question,
        item.key === "confirm"
          ? {
              test: value => AFFIRMATIVE.test(value),
              message:
                "Please reply **yes** to confirm the prize is worth at least **500 Robux**, or **cancel** to stop.",
            }
          : null
      );
      if (result.cancelled) {
        await dm.send("Application cancelled. You can start again anytime.");
        return;
      }
      if (result.timedOut) {
        await dm.send("This application timed out. Click **Join the Event** again when you're ready.");
        return;
      }
      if (result.invalid) {
        await dm.send(
          item.key === "confirm"
            ? "Your application wasn't submitted because the **500+ Robux** requirement wasn't confirmed. Click **Join the Event** to start again."
            : "I couldn't record that answer. Click **Join the Event** again to restart."
        );
        return;
      }

      answers[item.key] = result.content;
    }

    const channel = await interaction.client.channels.fetch(REVIEW_CHANNEL_ID).catch(() => null);
    if (!channel || !channel.isTextBased()) {
      await dm.send(
        "I couldn't submit your application because the review channel is unavailable. Please contact a staff member."
      );
      return;
    }

    await channel.send({
      embeds: [reviewEmbed(interaction.user, answers)],
      components: [reviewRow(interaction.user.id)],
    });

    await dm.send({ embeds: [submittedEmbed(answers)] });
  } catch (error) {
    logError("event/apply", error);
    await interaction
      .editReply({
        content:
          "I couldn't continue the application. Make sure **Direct Messages** from server members are enabled, then click **Join the Event** again.",
      })
      .catch(() => null);
  } finally {
    active.delete(interaction.user.id);
  }
}

async function handleDecision(interaction) {
  const [, action, userId] = interaction.customId.split(":");
  if (action !== "approve" && action !== "deny") return null;
  if (!/^\d{17,20}$/.test(userId || "")) {
    return respondError(interaction, "That application is not valid.");
  }
  if (!isReviewer(interaction.member)) {
    return respondError(interaction, "Only executive+ can review event applications.");
  }

  const embed = interaction.message.embeds?.[0];
  if (!embed) return respondError(interaction, "This application could not be read.");

  const statusField = (embed.fields || []).find(field => field.name === "Status");
  if (statusField && !/pending/i.test(statusField.value)) {
    return respondError(interaction, "This application has already been reviewed.");
  }

  const approved = action === "approve";
  const fields = (embed.fields || []).map(field =>
    field.name === "Status"
      ? {
          name: "Status",
          value: `${approved ? "✅ Approved" : "❌ Denied"} by ${interaction.user}`,
          inline: true,
        }
      : { name: field.name, value: field.value, inline: field.inline }
  );

  const updated = EmbedBuilder.from(embed.toJSON())
    .setColor(approved ? COLORS.brightGreen : 0xa01b2a)
    .setFields(fields);

  await interaction.update({
    embeds: [updated],
    components: [reviewRow(userId, true)],
  });

  const applicant = await interaction.client.users.fetch(userId).catch(() => null);
  if (applicant) {
    await applicant.send({ embeds: [decisionEmbed(approved, interaction.user)] }).catch(() => null);
  }
}

async function handleButton(interaction) {
  if (interaction.customId === APPLY_ID) return startApplication(interaction);
  if (
    interaction.customId.startsWith(APPROVE_PREFIX) ||
    interaction.customId.startsWith(DENY_PREFIX)
  ) {
    return handleDecision(interaction);
  }
  return null;
}

module.exports = { handleButton };
