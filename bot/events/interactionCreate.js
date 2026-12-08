"use strict";

const { Events } = require("discord.js");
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
