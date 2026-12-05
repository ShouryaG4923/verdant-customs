"use strict";

const { MessageFlags } = require("discord.js");
const ui = require("../ui");

function replyPanel(interaction, panel) {
  return interaction.reply({
    components: panel.components,
    flags: panel.flags | MessageFlags.Ephemeral,
  });
}

async function handleButton(interaction) {
  const action = interaction.customId.split(":")[1];
  if (action === "help") return interaction.reply(ui.helpPanel());
  if (action === "terms") return replyPanel(interaction, ui.termsPanel());
  if (action === "guidelines") return replyPanel(interaction, ui.guidelinesPanel());
  if (action === "howto") return replyPanel(interaction, ui.howToOrderPanel());
  if (action === "services") return replyPanel(interaction, ui.pricesPanel());
  return null;
}

async function handleSelect(interaction) {
  if (interaction.customId !== "sg:home:info") return null;
  const value = interaction.values[0];
  if (value === "guidelines") return replyPanel(interaction, ui.guidelinesPanel());
  if (value === "terms") return replyPanel(interaction, ui.termsPanel());
  if (value === "howto") return replyPanel(interaction, ui.howToOrderPanel());
  if (value === "verify") return replyPanel(interaction, ui.verifyPanel());
  return null;
}

module.exports = {
  handleButton,
  handleSelect,
};
