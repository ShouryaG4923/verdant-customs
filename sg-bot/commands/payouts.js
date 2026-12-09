"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const ledger = require("../systems/ledger");
const store = require("../data");
const ui = require("../ui");

async function show(interaction, designerId) {
  const rows = ledger.rows({ designerId: designerId || null });
  const summary = designerId
    ? ledger.summaryFor(designerId)
    : {
        paidCount: rows.filter(row => row.paid).length,
        paidTotal: rows.filter(row => row.paid).reduce((sum, row) => sum + row.amount, 0),
        unpaidCount: rows.filter(row => !row.paid).length,
        unpaidTotal: rows.filter(row => !row.paid).reduce((sum, row) => sum + row.amount, 0),
      };
  return interaction.reply(ui.payoutsPanel({ designer: designerId, rows, summary }));
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName("payouts")
    .setDescription("Pay designers for the orders they completed.")
    .setContexts(InteractionContextType.Guild)
    .addSubcommand(sub =>
      sub
        .setName("view")
        .setDescription("Show unpaid and already paid orders.")
        .addUserOption(option =>
          option.setName("designer").setDescription("Only this designer").setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("pay")
        .setDescription("Mark a designer's completed orders as paid.")
        .addUserOption(option =>
          option.setName("designer").setDescription("Designer to pay").setRequired(true)
        )
        .addIntegerOption(option =>
          option
            .setName("order")
            .setDescription("Only this order number (leave empty to pay everything)")
            .setRequired(false)
            .setMinValue(1)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("unpay")
        .setDescription("Undo a payout for one order.")
        .addIntegerOption(option =>
          option.setName("order").setDescription("Order number").setRequired(true).setMinValue(1)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("share")
        .setDescription("Set the designer share percentage for one order.")
        .addIntegerOption(option =>
          option.setName("order").setDescription("Order number").setRequired(true).setMinValue(1)
        )
        .addIntegerOption(option =>
          option
            .setName("percent")
            .setDescription("Designer share of the received amount")
            .setRequired(true)
            .setMinValue(0)
            .setMaxValue(100)
        )
    ),

  async execute(interaction) {
    if (!(await requireStaff(interaction))) return;
    const sub = interaction.options.getSubcommand(true);

    if (sub === "view") {
      const designer = interaction.options.getUser("designer");
      return show(interaction, designer?.id);
    }

    if (sub === "pay") {
      const designer = interaction.options.getUser("designer", true);
      const number = interaction.options.getInteger("order");

      if (number) {
        const order = store.orderByNumber(number);
        if (!order) return ui.respondError(interaction, `Order #${number} does not exist.`);
        if (order.designerId !== designer.id) {
          return ui.respondError(interaction, `Order #${number} was not completed by ${designer}.`);
        }
        const row = await ledger.markPaid(order.id, interaction.user.id);
        if (!row) return ui.respondError(interaction, `Order #${number} is not ready to pay.`);
        return ui.respondSuccess(
          interaction,
          `Paid **${designer}** R$ ${row.amount} for order **#${ui.pad(number)}**.`
        );
      }

      const result = await ledger.markAllPaid(designer.id, interaction.user.id);
      if (!result.count) return ui.respondError(interaction, `${designer} has no unpaid orders.`);
      return ui.respondSuccess(
        interaction,
        `Paid **${designer}** R$ ${result.total} across ${result.count} order(s).`
      );
    }

    if (sub === "unpay") {
      const number = interaction.options.getInteger("order", true);
      const order = store.orderByNumber(number);
      if (!order) return ui.respondError(interaction, `Order #${number} does not exist.`);
      const row = await ledger.unmarkPaid(order.id);
      if (!row) return ui.respondError(interaction, `Order #${number} is not marked paid.`);
      return ui.respondSuccess(interaction, `Order **#${ui.pad(number)}** is unpaid again.`);
    }

    if (sub === "share") {
      const number = interaction.options.getInteger("order", true);
      const percent = interaction.options.getInteger("percent", true);
      const order = store.orderByNumber(number);
      if (!order) return ui.respondError(interaction, `Order #${number} does not exist.`);
      const updated = await ledger.setShare(order.id, percent);
      const payout = ledger.payoutFor(updated);
      return ui.respondSuccess(
        interaction,
        `Order **#${ui.pad(number)}** now pays the designer **${percent}%** · R$ ${payout.amount} of R$ ${payout.received} received.`
      );
    }
  },
};
