"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const db = require("../db");
const { getDescription, getTagline, getSetting, getPaymentMethods } = require("../config");
const { COLORS, brandEmbed, getBannerUrl } = require("../ui");

const data = new SlashCommandBuilder()
  .setName("dashboard")
  .setDescription("Show the Verdant Customs dashboard.")
  .setContexts(InteractionContextType.Guild);

async function execute(interaction) {
  const embed = brandEmbed({
    title: "Verdant Customs Dashboard",
    description:
      getDescription() ||
      "Welcome to **Verdant Customs**. Use the panels around the server to browse the portfolio, explore packages or place an order.",
    image: getBannerUrl(),
    fields: [
      { name: "Tagline", value: getTagline(), inline: false },
      { name: "Open orders", value: String(db.orders.openCount(interaction.guildId)), inline: true },
      { name: "Open tickets", value: String(db.tickets.openCount(interaction.guildId)), inline: true },
      { name: "Payment methods", value: String(getPaymentMethods().length), inline: true },
      {
        name: "Status",
        value: `${getSetting("status_activity_type", "Watching")} ${getSetting("status_text", "over Verdant Customs")}`,
        inline: false,
      },
    ],
    color: COLORS.deepGreen,
  });

  await interaction.reply({ embeds: [embed] });
}

module.exports = { data, execute };
