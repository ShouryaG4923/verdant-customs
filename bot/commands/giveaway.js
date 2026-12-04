"use strict";

const {
  InteractionContextType,
  SlashCommandBuilder,
} = require("discord.js");
const giveaways = require("../systems/giveaways");
const giveawayBuilder = require("../systems/giveawayBuilder");

const data = new SlashCommandBuilder()
  .setName("giveaway")
  .setDescription("Start, end or reroll a giveaway.")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub
      .setName("start")
      .setDescription("Start a giveaway in this channel.")
      .addStringOption(option =>
        option.setName("prize").setDescription("What are you giving away?").setRequired(true).setMaxLength(200)
      )
      .addStringOption(option =>
        option
          .setName("duration")
          .setDescription("How long it runs, e.g. 30m, 1h, 2d")
          .setRequired(true)
          .setMaxLength(20)
      )
      .addIntegerOption(option =>
        option
          .setName("winners")
          .setDescription("Number of winners (default 1)")
          .setRequired(false)
          .setMinValue(1)
          .setMaxValue(20)
      )
      .addRoleOption(option =>
        option
          .setName("role")
          .setDescription("Role required to enter (optional)")
          .setRequired(false)
      )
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
  )
  .addSubcommand(sub =>
    sub.setName("panel").setDescription("Post the executive giveaway builder panel in this channel.")
  );

async function execute(interaction) {
  const subcommand = interaction.options.getSubcommand(true);

  if (subcommand === "start") {
    return giveaways.startFromCommand(interaction, {
      prize: interaction.options.getString("prize", true).trim(),
      duration: interaction.options.getString("duration", true),
      winners: interaction.options.getInteger("winners") ?? 1,
      requiredRole: interaction.options.getRole("role"),
    });
  }

  if (subcommand === "panel") return giveawayBuilder.postPanel(interaction);

  const id = interaction.options.getInteger("id", true);
  if (subcommand === "end") return giveaways.endFromCommand(interaction, id);
  return giveaways.rerollFromCommand(interaction, id);
}

module.exports = { data, execute };
