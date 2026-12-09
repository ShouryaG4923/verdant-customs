"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const quota = require("../systems/quota");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("quota")
    .setDescription("Weekly design quota.")
    .setContexts(InteractionContextType.Guild)
    .addSubcommand(sub =>
      sub
        .setName("view")
        .setDescription("See a designer's quota progress (defaults to you).")
        .addUserOption(option =>
          option.setName("designer").setDescription("Designer").setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub.setName("leaderboard").setDescription("This week's designer leaderboard.")
    )
    .addSubcommand(sub =>
      sub.setName("inactive").setDescription("Designers with no completed order this week.")
    )
    .addSubcommand(sub =>
      sub
        .setName("set")
        .setDescription("Change the weekly quota everyone is measured against.")
        .addIntegerOption(option =>
          option
            .setName("amount")
            .setDescription("Orders per week")
            .setRequired(true)
            .setMinValue(0)
            .setMaxValue(100)
        )
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand(true);
    const since = quota.weekStart();
    const target = quota.quota();

    if (sub === "view") {
      const designer = interaction.options.getUser("designer") || interaction.user;
      const progress = quota.progressFor(designer.id, since);
      return interaction.reply(
        ui.quotaPanel({
          designer,
          completed: progress.completed,
          quota: target,
          payout: progress.payout,
          since,
        })
      );
    }

    if (sub === "leaderboard") {
      return interaction.reply(ui.quotaBoard(quota.board({ since }), target, since));
    }

    if (sub === "inactive") {
      if (!(await requireStaff(interaction))) return;
      const entries = await quota.inactive(interaction.guild);
      return interaction.reply(ui.inactivityPanel(entries, since));
    }

    if (sub === "set") {
      if (!(await requireStaff(interaction))) return;
      const amount = interaction.options.getInteger("amount", true);
      const saved = quota.setQuota(amount);
      return ui.respondSuccess(interaction, `Weekly design quota is now **${saved}** order(s).`);
    }
  },
};
