"use strict";

const {
  InteractionContextType,
  SlashCommandBuilder,
} = require("discord.js");
const giveaways = require("../systems/giveaways");
const giveawayBuilder = require("../systems/giveawayBuilder");

const data = new SlashCommandBuilder()
  .setName("giveaway")
  .setDescription("Create, end or reroll a giveaway.")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub.setName("panel").setDescription("Post the giveaway panel in this channel.")
  )
  .addSubcommand(sub =>
    sub
      .setName("end")
      .setDescription("End a running giveaway immediately.")
      .addIntegerOption(option =>
        option.setName("id").setDescription("Giveaway ID").setRequired(true).setMinValue(1)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName("reroll")
      .setDescription("Draw new winners for an ended giveaway.")
      .addIntegerOption(option =>
        option.setName("id").setDescription("Giveaway ID").setRequired(true).setMinValue(1)
      )
  );

async function execute(interaction) {
  const subcommand = interaction.options.getSubcommand(true);

  if (subcommand === "panel") return giveawayBuilder.postPanel(interaction);
  const id = interaction.options.getInteger("id", true);
  if (subcommand === "end") return giveaways.endFromCommand(interaction, id);
  return giveaways.rerollFromCommand(interaction, id);
}

module.exports = { data, execute };