"use strict";

const { MessageFlags } = require("discord.js");
const ui = require("../ui");
const orders = require("./orders");

/**
 * Marketplace bundle buttons: `sg:pack:view:<key>`, `sg:pack:order:<key>`
 * and `sg:pack:menu` (back to the catalogue).
 */
async function handleButton(interaction) {
  const parts = interaction.customId.split(":");
  const action = parts[2];

  if (action === "menu") {
    const panel = ui.packagesPanel();
    return interaction.reply({
      components: panel.components,
      flags: panel.flags | MessageFlags.Ephemeral,
    });
  }

  const bundle = ui.bundleByKey(parts[3]);
  if (!bundle) return ui.respondError(interaction, "That bundle is no longer available.");

  if (action === "view") {
    return interaction.reply(ui.bundlePanel(bundle));
  }

  if (action === "order") {
    if (!(await orders.ensureVerified(interaction))) return;
    return orders.showOrderModal(interaction, bundle.service);
  }

  return null;
}

module.exports = { handleButton };
