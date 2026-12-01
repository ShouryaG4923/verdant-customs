"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const { getPaymentMethods, setPaymentMethods } = require("../config");
const { COLORS, brandEmbed, respond, respondError, respondSuccess } = require("../ui");
const { requireAdmin } = require("../permissions");

const data = new SlashCommandBuilder()
  .setName("payment")
  .setDescription("Manage the payment methods shown on the payment panel.")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub
      .setName("set")
      .setDescription("Add or update a payment method.")
      .addStringOption(option =>
        option.setName("name").setDescription("Method name, e.g. Roblox").setRequired(true).setMaxLength(100)
      )
      .addStringOption(option =>
        option
          .setName("details")
          .setDescription("How the payment works")
          .setRequired(true)
          .setMaxLength(1000)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName("remove")
      .setDescription("Remove a payment method by name.")
      .addStringOption(option =>
        option.setName("name").setDescription("Method name").setRequired(true).setMaxLength(100)
      )
  )
  .addSubcommand(sub => sub.setName("list").setDescription("List configured payment methods."));

async function execute(interaction) {
  if (!(await requireAdmin(interaction))) return;

  const subcommand = interaction.options.getSubcommand();
  const methods = getPaymentMethods();

  if (subcommand === "set") {
    const name = interaction.options.getString("name", true).trim();
    const details = interaction.options.getString("details", true).trim();
    if (!name || !details) return respondError(interaction, "Name and details are required.");

    const index = methods.findIndex(method => method.name.toLowerCase() === name.toLowerCase());
    const entry = { name, details };
    if (index >= 0) methods[index] = entry;
    else methods.push(entry);

    if (methods.length > 20) {
      return respondError(interaction, "You can configure at most 20 payment methods.");
    }

    setPaymentMethods(methods);
    return respondSuccess(interaction, `Payment method **${name}** saved.`);
  }

  if (subcommand === "remove") {
    const name = interaction.options.getString("name", true).trim();
    const filtered = methods.filter(method => method.name.toLowerCase() !== name.toLowerCase());
    if (filtered.length === methods.length) {
      return respondError(interaction, `No payment method named **${name}** was found.`);
    }
    setPaymentMethods(filtered);
    return respondSuccess(interaction, `Payment method **${name}** removed.`);
  }

  const embed = brandEmbed({
    title: "Configured Payment Methods",
    description: methods.length
      ? "Use `/payment set` to add or update a method, or `/payment remove` to delete one."
      : "No payment methods are configured yet.",
    fields: methods.map(method => ({
      name: method.name,
      value: method.details,
      inline: false,
    })),
    color: COLORS.deepGreen,
  });
  return respond(interaction, embed);
}

module.exports = { data, execute };
