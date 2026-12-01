"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const { getSetting, setSetting, setEnabled, isEnabled } = require("../config");
const { respondError, respondSuccess } = require("../ui");
const { requireStaff } = require("../permissions");

const data = new SlashCommandBuilder()
  .setName("watermark")
  .setDescription("Configure the watermark used on showcase and portfolio embeds.")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub
      .setName("set")
      .setDescription("Set the watermark text.")
      .addStringOption(option =>
        option.setName("text").setDescription("Watermark line").setRequired(true).setMaxLength(200)
      )
  )
  .addSubcommand(sub => sub.setName("toggle").setDescription("Turn the watermark on or off."));

async function execute(interaction) {
  if (!(await requireStaff(interaction))) return;

  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "set") {
    const text = interaction.options.getString("text", true).trim();
    if (!text) return respondError(interaction, "The watermark cannot be empty.");
    setSetting("watermark_text", text);
    return respondSuccess(
      interaction,
      `Watermark saved. It is currently **${isEnabled("watermark_enabled", false) ? "enabled" : "disabled"}**.`
    );
  }

  const next = !isEnabled("watermark_enabled", false);
  setEnabled("watermark_enabled", next);
  return respondSuccess(
    interaction,
    `Watermark is now **${next ? "enabled" : "disabled"}** using: ${getSetting("watermark_text", "Not set")}`
  );
}

module.exports = { data, execute };
