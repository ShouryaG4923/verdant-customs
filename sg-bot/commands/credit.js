"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const store = require("../data");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("credit")
    .setDescription("Manage customer credit")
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
    )
    .addSubcommand(sub =>
      sub
        .setName("view")
        .setDescription("View a customer's credit")
        .addUserOption(option =>
          option.setName("user").setDescription("Customer").setRequired(false)
        )
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand(true);
    if (sub !== "view" && !(await requireStaff(interaction))) return;

    const user = interaction.options.getUser("user") || interaction.user;
    if (sub === "add") {
      const amount = interaction.options.getInteger("amount", true);
      const total = store.addCredits(user.id, amount);
      return interaction.reply(
        ui.successPanel("Credit added", `Added **R$${amount}** to ${user}.\nNew balance: **R$${total}**.`)
      );
    }
    if (sub === "remove") {
      const amount = interaction.options.getInteger("amount", true);
      const total = store.removeCredits(user.id, amount);
      return interaction.reply(
        ui.successPanel("Credit removed", `Removed **R$${amount}** from ${user}.\nNew balance: **R$${total}**.`)
      );
    }

    const total = store.credits(user.id);
    return interaction.reply(ui.successPanel("Credit balance", `${user} has **R$${total}** in credit.`));
  },
};
