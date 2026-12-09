"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const store = require("../data");
const ui = require("../ui");

function reasonOf(interaction) {
  return (interaction.options.getString("reason") || "").trim();
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName("credit")
    .setDescription("Manage customer credit")
    .setContexts(InteractionContextType.Guild)
    .addSubcommand(sub =>
      sub
        .setName("add")
        .setDescription("Add credit to a customer")
        .addUserOption(option =>
          option.setName("user").setDescription("Customer").setRequired(true)
        )
        .addIntegerOption(option =>
          option
            .setName("amount")
            .setDescription("Amount of credit in R$")
            .setRequired(true)
            .setMinValue(1)
        )
        .addStringOption(option =>
          option.setName("reason").setDescription("Why (shown in the history)").setRequired(false).setMaxLength(120)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("remove")
        .setDescription("Remove credit from a customer")
        .addUserOption(option =>
          option.setName("user").setDescription("Customer").setRequired(true)
        )
        .addIntegerOption(option =>
          option
            .setName("amount")
            .setDescription("Amount of credit in R$")
            .setRequired(true)
            .setMinValue(1)
        )
        .addStringOption(option =>
          option.setName("reason").setDescription("Why (shown in the history)").setRequired(false).setMaxLength(120)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("view")
        .setDescription("View a customer's credit")
        .addUserOption(option =>
          option.setName("user").setDescription("Customer").setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("history")
        .setDescription("Recent credit activity for a customer")
        .addUserOption(option =>
          option.setName("user").setDescription("Customer").setRequired(false)
        )
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand(true);
    const isStaffOnly = sub === "add" || sub === "remove";
    if (isStaffOnly && !(await requireStaff(interaction))) return;

    const user = interaction.options.getUser("user") || interaction.user;

    if (sub === "add") {
      const amount = interaction.options.getInteger("amount", true);
      const total = store.addCredits(user.id, amount, {
        by: interaction.user.id,
        reason: reasonOf(interaction),
      });
      return interaction.reply(
        ui.successPanel("Credit added", `Added **R$ ${amount}** to ${user}.\nNew balance: **R$ ${total}**.`)
      );
    }

    if (sub === "remove") {
      const amount = interaction.options.getInteger("amount", true);
      const result = store.removeCredits(user.id, amount, {
        by: interaction.user.id,
        reason: reasonOf(interaction),
      });
      const note = result.removed < amount ? `\nOnly **R$ ${result.removed}** was available to remove.` : "";
      return interaction.reply(
        ui.successPanel(
          "Credit removed",
          `Removed **R$ ${result.removed}** from ${user}.\nNew balance: **R$ ${result.balance}**.${note}`
        )
      );
    }

    if (sub === "history") {
      return interaction.reply(
        ui.creditHistoryPanel({
          user,
          balance: store.credits(user.id),
          history: store.creditHistory(user.id, 10),
        })
      );
    }

    return interaction.reply(
      ui.creditHistoryPanel({
        user,
        balance: store.credits(user.id),
        history: store.creditHistory(user.id, 5),
      })
    );
  },
};
