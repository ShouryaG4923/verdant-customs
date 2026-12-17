"use strict";

const { Events } = require("discord.js");
const { diag } = require("../diag");
const { respondError } = require("../ui");
const { logError } = require("../logging");
const tickets = require("../systems/tickets");
const verification = require("../systems/verification");
const giveaways = require("../systems/giveaways");
const giveawayBuilder = require("../systems/giveawayBuilder");
const orders = require("../systems/orders");
const portfolio = require("../systems/portfolio");
const qc = require("../systems/qc");
const suggestions = require("../systems/suggestions");
const feedback = require("../systems/feedback");
const showcase = require("../systems/showcase");
const eventApplications = require("../systems/eventApplications");
const discountSpin = require("../systems/discountSpin");
const polls = require("../systems/polls");
const music = require("../systems/music");

/*
 * After a gateway resume Discord can replay INTERACTION_CREATE, and discord.js
 * does not dedupe it. Handling the same click twice makes the second reply fail
 * with 40060/10062 and leaves the person staring at "didn't respond in time",
 * so remember recent interaction ids and ignore duplicates.
 */
const handledInteractions = new Map();
const INTERACTION_DEDUPE_MS = 10 * 60 * 1000;

function isDuplicateInteraction(interaction) {
  const now = Date.now();
  for (const [id, at] of handledInteractions) {
    if (now - at > INTERACTION_DEDUPE_MS) handledInteractions.delete(id);
  }
  if (handledInteractions.has(interaction.id)) return true;
  handledInteractions.set(interaction.id, now);
  return false;
}

async function route(interaction, client) {
  if (interaction.isChatInputCommand()) {
    const command = client.commands.get(interaction.commandName);
    if (!command) {
      return respondError(interaction, "That command is not available. Try again after the bot restarts.");
    }
    return command.execute(interaction, client);
  }

  if (!interaction.customId) return;

  const scope = interaction.customId.split(":")[0];

  if (interaction.isButton()) {
    if (scope === "ticket") return tickets.handleButton(interaction);
    if (scope === "verify") return verification.handleButton(interaction);
    if (scope === "giveaway") {
      if (
        interaction.customId.startsWith("giveaway:panel:") ||
        interaction.customId.startsWith("giveaway:build:") ||
        interaction.customId.startsWith("giveaway:manage:")
      ) {
        return giveawayBuilder.handleInteraction(interaction);
      }
      return giveaways.handleButton(interaction);
    }
    if (scope === "order") return orders.handleButton(interaction);
    if (scope === "portfolio") return portfolio.handleButton(interaction);
    if (scope === "qc") return qc.handleButton(interaction);
    if (scope === "suggest") return suggestions.handleButton(interaction);
    if (scope === "showcase") return showcase.handleButton(interaction);
    if (scope === "event") return eventApplications.handleButton(interaction);
    if (scope === "spin") return discountSpin.handleButton(interaction);
    if (scope === "poll") return polls.handleButton(interaction);
    if (scope === "music") return music.handleButton(interaction);
    return undefined;
  }

  if (interaction.isAnySelectMenu()) {
    if (scope === "order") return orders.handleSelect(interaction);
    if (scope === "giveaway") {
      if (interaction.customId.startsWith("giveaway:build:") || interaction.customId.startsWith("giveaway:manage:")) {
        return giveawayBuilder.handleInteraction(interaction);
      }
    }
    return undefined;
  }

  if (interaction.isModalSubmit()) {
    if (scope === "order" && interaction.customId === "order:create") {
      return orders.handleCreate(interaction);
    }
    if (scope === "feedback" && interaction.customId === "feedback:submit") {
      return feedback.handleModal(interaction);
    }
    if (scope === "showcase" && interaction.customId === "showcase:submit") {
      return showcase.handleModal(interaction);
    }
    if (scope === "giveaway" && interaction.customId.startsWith("giveaway:build:")) {
      return giveawayBuilder.handleInteraction(interaction);
    }
    return undefined;
  }

  return undefined;
}

module.exports = {
  name: Events.InteractionCreate,
  async execute(interaction, client) {
    // Recorded before anything can fail: if this line never appears, the
    // gateway never delivered the click and no handler fix can help.
    diag.interactionsSeen += 1;
    diag.lastInteractionAt = Date.now();
    diag.lastInteractionType = interaction.type;
    diag.lastInteractionLabel =
      (interaction.isChatInputCommand() && `/${interaction.commandName}`) ||
      interaction.customId ||
      String(interaction.type);
    console.log(`[interaction] received ${diag.lastInteractionLabel} from ${interaction.user?.id}`);

    if (isDuplicateInteraction(interaction)) {
      console.warn(`[interaction] Ignoring replayed ${interaction.id} (${interaction.customId || interaction.commandName || interaction.type}).`);
      return;
    }

    const startedAt = Date.now();
    try {
      await route(interaction, client);
      // Slash commands and modal submits answer at the end, so a slow one is a
      // near-miss on Discord's 3s window. Log it before it becomes a user-facing
      // "didn't respond in time" and there is nothing to debug with.
      if (interaction.isChatInputCommand() || interaction.isModalSubmit()) {
        const elapsed = Date.now() - startedAt;
        if (elapsed >= 2000) {
          const label = interaction.isChatInputCommand()
            ? `/${interaction.commandName}`
            : interaction.customId;
          console.warn(`[interaction] ${label} answered in ${elapsed}ms`);
        }
      }
    } catch (error) {
      logError("interaction", error);
      // 10062 = the interaction token already expired (bot was asleep/slow);
      // 40060 = it was already acknowledged. Replying again only adds noise.
      if (error && (error.code === 10062 || error.code === 40060)) return;
      if (interaction.isRepliable()) {
        await respondError(
          interaction,
          "Something went wrong while handling that action. Please try again."
        ).catch(() => null);
      }
    }
  },
};
