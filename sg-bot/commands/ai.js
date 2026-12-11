"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const ai = require("../systems/ai");
const store = require("../data");
const ui = require("../ui");
const { isStaff } = require("../permissions");
const { BRAND, PRICE, PRICE_SINGLE, PAYMENT_SPLIT, REVISIONS } = require("../config");

function contextBlob() {
  return [
    `Studio: ${BRAND.name} (Roblox clothing design).`,
    `Sets: ${PRICE}. Single shirt or pants: ${PRICE_SINGLE}.`,
    `Payment: ${PAYMENT_SPLIT}. Roblox tax is paid on top.`,
    `Revisions: ${REVISIONS}.`,
    "Verification links Discord to Roblox and unlocks ordering.",
    "Ordering: verify, open the Store, pick a service, send a brief and reference.",
    "No refunds once work has started. If the studio cancels, the deposit is returned.",
  ].join(" ");
}

function resolveRoles(teams, layout) {
  const ids = ai.teamIds(teams, layout);
  const roles = layout?.roles || {};
  return ids.map(id => ({
    id,
    name: ai.TEAMS[Object.keys(roles).find(name => roles[name] === id)] || "Staff",
  }));
}

async function transcript(channel, limit = 40) {
  const messages = await channel.messages.fetch({ limit }).catch(() => null);
  if (!messages) return "";
  return [...messages.values()]
    .reverse()
    .filter(message => !message.author?.bot && message.content?.trim())
    .map(message => `${message.author.username}: ${message.content.trim()}`)
    .join("\n")
    .slice(-3500);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName("ai")
    .setDescription("Ask the studio assistant or have it summarise a ticket")
    .addSubcommand(subcommand =>
      subcommand
        .setName("ask")
        .setDescription("Ask a question about orders, payment or verification")
        .addStringOption(option =>
          option
            .setName("question")
            .setDescription("What do you want to know?")
            .setRequired(true)
            .setMaxLength(500)
        )
    )
    .addSubcommand(subcommand =>
      subcommand
        .setName("summarize")
        .setDescription("Summarise this ticket and escalate it to the right team")
    ),

  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();

    if (subcommand === "ask") {
      const question = interaction.options.getString("question", true);
      const result = await ai.answer({ question, context: contextBlob() });
      if (!result) {
        return interaction.reply(
          ui.errorPanel(
            "I do not have a confirmed answer for that. Open a support ticket and a staff member will reply."
          )
        );
      }
      return interaction.reply({
        ...ui.supportAnswer(result),
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
      });
    }

    if (subcommand === "summarize") {
      const ticket = store.supportByChannel(interaction.channelId);
      if (!ticket) {
        return ui.respondError(interaction, "This channel is not a support ticket.");
      }
      if (ticket.userId !== interaction.user.id && !isStaff(interaction.member)) {
        return ui.respondError(interaction, "Only the ticket owner or staff can summarise this ticket.");
      }
      await interaction.deferReply({ flags: MessageFlags.IsComponentsV2 });
      const layout = store.layout();
      const triage = ai.escalation({
        ticket,
        requestedBy: interaction.user.id,
        details: (await transcript(interaction.channel)) || ticket.details,
      });
      return interaction.editReply(
        ui.supportEscalation({
          ticket,
          triage,
          roles: resolveRoles(triage.teams, layout),
          requestedBy: interaction.user.id,
        })
      );
    }

    return null;
  },
};
