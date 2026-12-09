"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const giveaways = require("../systems/giveaways");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("giveaway")
    .setDescription("Post the giveaway panel or manage a running giveaway.")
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
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand(true);
    if (sub === "panel") return giveaways.postPanel(interaction);
    if (!(await requireStaff(interaction))) return;

    const id = interaction.options.getInteger("id", true);
    if (sub === "end") {
      const updated = await giveaways.endGiveaway(interaction.client, id, { reason: "manual" });
      if (!updated) return ui.respondError(interaction, `Giveaway #${id} does not exist.`);
      return ui.respondSuccess(interaction, `Ended **${updated.prize}**.`);
    }
    if (sub === "reroll") {
      try {
        const updated = await giveaways.reroll(interaction.client, id);
        return ui.respondSuccess(interaction, `Rerolled **${updated.prize}**.`);
      } catch (error) {
        return ui.respondError(interaction, error.message);
      }
    }
  },
};
