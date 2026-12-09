"use strict";

/*
 * Money model for SG's Studios.
 *
 * Roblox takes its cut when a customer pays, so a "price" is never the amount
 * the studio actually receives. Every completed order is turned into a payout
 * row: gross -> received after tax -> designer share -> server cut. Rows carry
 * their own paid flag so paying one designer never marks somebody else's work.
 */
const store = require("../data");
const { DEFAULT_TAX, DESIGNER_SHARE_PERCENT, SERVICES } = require("../config");

const SHARE_MIN = 0;
const SHARE_MAX = 100;

function parseRobux(value) {
  if (typeof value === "number") return Math.max(0, Math.round(value));
  const match = String(value ?? "").match(/\d[\d,]*/);
  return match ? Number(match[0].replace(/,/g, "")) : 0;
}

function clampPercent(value, fallback = DESIGNER_SHARE_PERCENT) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(SHARE_MIN, Math.min(SHARE_MAX, Math.round(number)));
}

function netAfterTax(gross, pct = DEFAULT_TAX) {
  const amount = Math.max(0, Math.round(Number(gross) || 0));
  return Math.floor((amount * (100 - clampPercent(pct, 30))) / 100);
}

function servicePrice(order) {
  const service = SERVICES.find(item => item.key === order.serviceKey);
  return service ? parseRobux(service.price) : 0;
}

/** Gross Robux the customer pays: the final price once known, else the budget. */
function grossFor(order) {
  return parseRobux(order.finalPrice) || parseRobux(order.budget) || servicePrice(order);
}

function sharePercentFor(order) {
  return clampPercent(order.sharePercent, DESIGNER_SHARE_PERCENT);
}

function payoutFor(order) {
  const gross = grossFor(order);
  const received = netAfterTax(gross, order.taxPercent ?? DEFAULT_TAX);
  const percent = sharePercentFor(order);
  const amount = Math.round((received * percent) / 100);
  return { gross, received, percent, amount, serverCut: received - amount };
}

function rowFor(order) {
  return {
    id: order.id,
    number: order.number,
    status: order.status,
    serviceKey: order.serviceKey,
    serviceLabel: order.serviceLabel,
    designerId: order.designerId || null,
    userId: order.userId,
    completedAt: order.completedAt || order.updatedAt || order.createdAt,
    paid: Boolean(order.paid),
    paidAt: order.paidAt || null,
    paidBy: order.paidBy || null,
    ...payoutFor(order),
  };
}

function completedOrders() {
  return store.data.orders.filter(order => order.status === "completed");
}

function rows({ designerId = null, paid = null } = {}) {
  return completedOrders()
    .filter(order => (designerId ? order.designerId === designerId : true))
    .map(rowFor)
    .filter(row => (paid === null ? true : row.paid === paid))
    .sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));
}

async function markPaid(orderId, by = null) {
  const order = store.orderById(orderId);
  if (!order || order.status !== "completed" || order.paid) return null;
  const updated = await store.updateOrder(orderId, { paid: true, paidBy: by, paidAt: Date.now() });
  return updated ? rowFor(updated) : null;
}

async function unmarkPaid(orderId) {
  const order = store.orderById(orderId);
  if (!order || !order.paid) return null;
  const updated = await store.updateOrder(orderId, { paid: false, paidBy: null, paidAt: null });
  return updated ? rowFor(updated) : null;
}

async function markAllPaid(designerId, by = null) {
  const unpaid = rows({ designerId, paid: false });
  for (const row of unpaid) {
    await store.updateOrder(row.id, { paid: true, paidBy: by, paidAt: Date.now() });
  }
  return {
    count: unpaid.length,
    total: unpaid.reduce((sum, row) => sum + row.amount, 0),
    gross: unpaid.reduce((sum, row) => sum + row.gross, 0),
  };
}

function setShare(orderId, percent) {
  const order = store.orderById(orderId);
  if (!order) return null;
  return store.updateOrder(orderId, { sharePercent: clampPercent(percent) });
}

function stats({ since = 0 } = {}) {
  const all = completedOrders().filter(
    order => (order.completedAt || order.updatedAt || order.createdAt || 0) >= since
  );
  const total = all.reduce(
    (acc, order) => {
      const payout = payoutFor(order);
      acc.orders += 1;
      acc.gross += payout.gross;
      acc.received += payout.received;
      acc.payouts += payout.amount;
      acc.serverCut += payout.serverCut;
      if (order.designerId) {
        acc.byDesigner[order.designerId] = acc.byDesigner[order.designerId] || {
          orders: 0,
          gross: 0,
          payout: 0,
          unpaid: 0,
        };
        const bucket = acc.byDesigner[order.designerId];
        bucket.orders += 1;
        bucket.gross += payout.gross;
        bucket.payout += payout.amount;
        if (!order.paid) bucket.unpaid += payout.amount;
      }
      acc.byService[order.serviceKey] = acc.byService[order.serviceKey] || { orders: 0, gross: 0 };
      acc.byService[order.serviceKey].orders += 1;
      acc.byService[order.serviceKey].gross += payout.gross;
      return acc;
    },
    { orders: 0, gross: 0, received: 0, payouts: 0, serverCut: 0, byDesigner: {}, byService: {} }
  );
  total.average = total.orders ? Math.round(total.gross / total.orders) : 0;
  return total;
}

function summaryFor(designerId) {
  const paid = rows({ designerId, paid: true });
  const unpaid = rows({ designerId, paid: false });
  return {
    paidCount: paid.length,
    paidTotal: paid.reduce((sum, row) => sum + row.amount, 0),
    unpaidCount: unpaid.length,
    unpaidTotal: unpaid.reduce((sum, row) => sum + row.amount, 0),
  };
}

module.exports = {
  DEFAULT_TAX,
  parseRobux,
  netAfterTax,
  grossFor,
  payoutFor,
  rowFor,
  rows,
  stats,
  summaryFor,
  markPaid,
  unmarkPaid,
  markAllPaid,
  setShare,
};
