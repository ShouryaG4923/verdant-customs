"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const store = require("../data");
const ledger = require("../systems/ledger");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("stats")
    .setDescription("Server, order and community totals.")
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const orders = store.data.orders || [];
    const reviews = store.data.reviews || [];
    const completed = orders.filter(order => order.status === "completed");
    const open = orders.filter(order => ["pending", "claimed", "in_progress"].includes(order.status));
    const ratings = reviews.map(review => Number(review.rating)).filter(Boolean);
    const average = ratings.length
      ? (ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length).toFixed(1)
      : 0;

    return interaction.reply(
      ui.serverStatsPanel({
        members: interaction.guild?.memberCount || 0,
        verified: Object.keys(store.data.verifications || {}).length,
        orders: orders.length,
        completed: completed.length,
        open: open.length,
        revenue: ledger
          .rows()
          .reduce((sum, row) => sum + row.gross, 0),
        reviews: reviews.length,
        average,
        openTickets: (store.data.support || []).filter(ticket => ticket.status === "open").length,
        giveaways: (store.data.giveaways || []).filter(item => item.status === "active").length,
      })
    );
  },
};
