"use strict";

const { Events, MessageFlags } = require("discord.js");
const store = require("../data");
const ui = require("../ui");
const { logError } = require("../logging");
const orders = require("../systems/orders");
const verification = require("../systems/verification");
const reviews = require("../systems/reviews");
const info = require("../systems/info");
const payments = require("../systems/payments");
const support = require("../systems/support");
const portfolio = require("../systems/portfolio");
const packages = require("../systems/packages");
const giveaways = require("../systems/giveaways");
const careers = require("../systems/careers");
const ledger = require("../systems/ledger");
const { isStaff } = require("../permissions");

async function route(interaction, client) {
  if (interaction.isChatInputCommand()) {
    const command = client.commands.get(interaction.commandName);
    if (!command) {
      return ui.respondError(interaction, "That command is not available. Try again after the bot restarts.");
    }
    return command.execute(interaction, client);
  }

  if (!interaction.customId) return;
  const parts = interaction.customId.split(":");
  if (parts[0] !== "sg") return;

  if (interaction.isButton()) {
    const scope = parts[1];
    if (scope === "order") return orders.handleButton(interaction);
    if (scope === "pack") return packages.handleButton(interaction);
    if (scope === "verify") return verification.handleButton(interaction);
    if (scope === "review") return reviews.handleButton(interaction);
    if (scope === "pay") return payments.handleButton(interaction);
    if (scope === "support") return support.handleButton(interaction);
    if (scope === "portfolio") return portfolio.handleButton(interaction);
    if (scope === "giveaway") return giveaways.handleButton(interaction);
    if (scope === "careers") return careers.handleButton(interaction);
    if (scope === "sales") {
      if (!isStaff(interaction.member)) {
        return ui.respondError(interaction, "Only staff can see studio sales.");
      }
      return interaction.reply(ui.salesPanel(ledger.stats(), { label: "All time" }));
    }
    if (["help", "terms", "guidelines", "howto", "services"].includes(scope)) {
      return info.handleButton(interaction);
    }
    if (scope === "course") return support.start(interaction);
    if (scope === "events") {
      const active = store.data.giveaways || [];
      const open = active.filter(item => item.status === "active" && item.endsAt > Date.now());
      if (!open.length) {
        return interaction.reply(
          ui.successPanel(
            "No giveaway is live",
            "Staff post giveaways in this channel with their own **Enter Giveaway** button. Watch for the next drop."
          )
        );
      }
      const lines = open
        .slice(0, 5)
        .map(item => `**${item.prize}** · ends ${ui.timestamp(item.endsAt)} · <#${item.channelId}>`);
      return interaction.reply(
        ui.successPanel("Live giveaways", lines.join("\n"))
      );
    }
    if (scope === "prices") {
      const panel = ui.pricesPanel();
      return interaction.reply({
        components: panel.components,
        flags: panel.flags | MessageFlags.Ephemeral,
      });
    }
    if (scope === "status") {
      const panel = ui.statusBoard(store.serviceStatus());
      return interaction.reply({
        components: panel.components,
        flags: panel.flags | MessageFlags.Ephemeral,
      });
    }
    return;
  }

  if (interaction.isAnySelectMenu()) {
    if (parts[1] === "order" || parts[1] === "store") return orders.handleSelect(interaction);
    if (parts[1] === "review") return reviews.handleSelect(interaction);
    if (parts[1] === "home") return info.handleSelect(interaction);
    if (parts[1] === "support") return support.handleSelect(interaction);
    return;
  }

  if (interaction.isModalSubmit()) {
    if (parts[1] === "order") return orders.handleModal(interaction);
    if (parts[1] === "verify" && parts[2] === "submit") return verification.handleModal(interaction);
    if (parts[1] === "review" && parts[2] === "modal") return reviews.handleModal(interaction);
    if (parts[1] === "support" && parts[2] === "modal") return support.handleModal(interaction);
    if (parts[1] === "giveaway" && parts[2] === "create-modal") return giveaways.handleModal(interaction);
    if (parts[1] === "careers" && parts[2] === "modal") return careers.handleModal(interaction);
  }
}

module.exports = {
  name: Events.InteractionCreate,

  async execute(interaction, client) {
    try {
      await route(interaction, client);
    } catch (error) {
      logError("interaction", error);
      if (interaction.isRepliable()) {
        await ui
          .respondError(interaction, "Something went wrong while handling that action. Please try again.")
          .catch(() => null);
      }
    }
  },
};
