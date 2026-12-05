"use strict";

const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { requireStaff } = require("../permissions");
const { logError } = require("../logging");
const store = require("../data");
const ui = require("../ui");
const payments = require("../systems/payments");

function ephemeralCard(card) {
  return {
    components: card.components,
    flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
    allowedMentions: card.allowedMentions,
  };
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName("pay")
    .setDescription("Create a Roblox game-pass payment request (staff)")
    .addUserOption(option =>
      option
        .setName("customer")
        .setDescription("The customer paying")
        .setRequired(true)
    )
    .addIntegerOption(option =>
      option
        .setName("amount")
        .setDescription("Amount in Robux (before Roblox tax)")
        .setRequired(true)
        .setMinValue(1)
    )
    .addStringOption(option =>
      option
        .setName("stage")
        .setDescription("Which payment this is")
        .setRequired(true)
        .addChoices(
          { name: "Deposit 50%", value: "deposit" },
          { name: "Final 50%", value: "final" },
          { name: "Full payment", value: "full" }
        )
    )
    .addStringOption(option =>
      option
        .setName("service")
        .setDescription("What the payment is for")
        .setRequired(false)
        .setMaxLength(80)
    )
    .addIntegerOption(option =>
      option
        .setName("order")
        .setDescription("Order number to attach this payment to")
        .setRequired(false)
        .setMinValue(1)
    )
    .addStringOption(option =>
      option
        .setName("gamepass")
        .setDescription("Existing game-pass link or ID (omit to create one automatically)")
        .setRequired(false)
        .setMaxLength(200)
    )
    .addStringOption(option =>
      option
        .setName("note")
        .setDescription("Optional note shown on the payment card")
        .setRequired(false)
        .setMaxLength(300)
    ),

  async execute(interaction) {
    if (!(await requireStaff(interaction))) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });

    const customer = interaction.options.getUser("customer", true);
    const amount = interaction.options.getInteger("amount", true);
    const stage = interaction.options.getString("stage", true);
    const service = interaction.options.getString("service") || "Clothing design";
    const orderNumber = interaction.options.getInteger("order");
    const gamepass = interaction.options.getString("gamepass") || "";
    const note = interaction.options.getString("note") || "";

    let order = null;
    if (orderNumber) {
      order = store.orderByNumber(orderNumber);
      if (!order) {
        return interaction.editReply(ui.errorPanel(`Order **#${orderNumber}** does not exist.`));
      }
      if (order.userId !== customer.id) {
        return interaction.editReply(ui.errorPanel("That order belongs to a different customer."));
      }
    } else {
      order =
        store
          .ordersForUser(customer.id)
          .find(item => ["pending", "claimed", "in_progress"].includes(item.status)) || null;
    }

    const member = await interaction.guild.members.fetch(customer.id).catch(() => null);
    if (!member) {
      return interaction.editReply(
        ui.errorPanel("That customer is not in the server. Ask them to join before paying.")
      );
    }

    let channel = null;
    if (order?.channelId) {
      channel = await interaction.guild.channels.fetch(order.channelId).catch(() => null);
    }
    if (!channel && /^(order|support)-/i.test(interaction.channel?.name || "")) {
      channel = interaction.channel;
    }

    try {
      const payment = await payments.createPaymentForCustomer({
        guild: interaction.guild,
        customer,
        member,
        amount,
        service: service || order?.serviceLabel || "Clothing design",
        gamepassId: gamepass,
        orderId: order?.id || null,
        note,
        stage,
        createdBy: interaction.user.id,
        channel,
      });

      if (payment.channelId) {
        return interaction.editReply(
          ui.successPanel(
            "Payment request sent",
            [
              `**${ui.money(payment.amount)} R$ + tax** · ${payments.stageLabel(payment.stage)}`,
              `Customer: <@${payment.userId}>`,
              `Channel: <#${payment.channelId}>`,
              `Game pass: ${payment.gamepassUrl}`,
            ].join("\n")
          )
        );
      }

      return interaction.editReply(ephemeralCard(ui.paymentCard(payment)));
    } catch (error) {
      logError("pay/create", error);
      return interaction.editReply(
        ui.errorPanel(error.message || "I could not create that payment request.")
      );
    }
  },
};
