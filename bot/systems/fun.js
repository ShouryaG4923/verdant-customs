"use strict";

const { randomInt } = require("node:crypto");
const { ContainerBuilder } = require("discord.js");
const { brandFooter } = require("../config");
const {
  COLORS,
  divider,
  respondError,
  text,
  truncate,
  v2,
} = require("../ui");

const EIGHT_BALL_RESPONSES = Object.freeze([
  "It is certain.",
  "It is decidedly so.",
  "Without a doubt.",
  "Yes — definitely.",
  "You may rely on it.",
  "As I see it, yes.",
  "Most likely.",
  "Outlook good.",
  "Yes.",
  "Signs point to yes.",
  "Reply hazy, try again.",
  "Ask again later.",
  "Better not tell you now.",
  "Cannot predict now.",
  "Concentrate and ask again.",
  "Don't count on it.",
  "My reply is no.",
  "My sources say no.",
  "Outlook not so good.",
  "Very doubtful.",
]);

function resultContainer(title, body, color = COLORS.deepGreen) {
  const container = new ContainerBuilder().setAccentColor(color);
  container.addTextDisplayComponents(text(`## ${title}`));
  container.addTextDisplayComponents(text(body));
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(text(`-# ${brandFooter()}`));
  return v2(container);
}

async function coinflip(interaction) {
  const result = randomInt(2) === 0 ? "Heads" : "Tails";
  return interaction.reply(
    resultContainer("Coin Flip", `The coin landed on **${result}**.`, COLORS.brightGreen)
  );
}

async function dice(interaction, { sides = 6, count = 1 } = {}) {
  const diceSides = Number(sides);
  const diceCount = Number(count);
  if (!Number.isInteger(diceSides) || diceSides < 2 || diceSides > 1000) {
    return respondError(interaction, "The dice must have between 2 and 1,000 sides.");
  }
  if (!Number.isInteger(diceCount) || diceCount < 1 || diceCount > 10) {
    return respondError(interaction, "You can roll between 1 and 10 dice at once.");
  }

  const rolls = Array.from({ length: diceCount }, () => randomInt(1, diceSides + 1));
  const total = rolls.reduce((sum, roll) => sum + roll, 0);
  const body = [
    `**Dice:** ${diceCount}d${diceSides}`,
    `**Rolls:** ${rolls.join(", ")}`,
    diceCount > 1 ? `**Total:** ${total}` : `**Result:** ${rolls[0]}`,
  ].join("\n");

  return interaction.reply(
    resultContainer("Dice Roll", body, COLORS.brightGreen)
  );
}

async function eightBall(interaction, question) {
  const cleanQuestion = String(question || "").trim();
  if (!cleanQuestion) return respondError(interaction, "Ask the 8-ball a question.");
  if (cleanQuestion.length > 500) {
    return respondError(interaction, "Keep the question to 500 characters or fewer.");
  }

  const answer = EIGHT_BALL_RESPONSES[randomInt(EIGHT_BALL_RESPONSES.length)];
  return interaction.reply(
    resultContainer(
      "Magic 8 Ball",
      `**Question:** ${truncate(cleanQuestion, 500)}\n**Answer:** ${answer}`
    )
  );
}

module.exports = { coinflip, dice, eightBall, EIGHT_BALL_RESPONSES };
