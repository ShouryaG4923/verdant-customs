"use strict";

/*
 * Weekly design quotas.
 *
 * A quota only counts orders a designer actually completed this week, which is
 * the same number the ledger pays them for, so the dashboard and the payout
 * report can never disagree.
 */
const store = require("../data");
const ledger = require("../systems/ledger");
const { DESIGNER_WEEKLY_QUOTA, ROLE_NAMES } = require("../config");

function weekStart(now = Date.now()) {
  const date = new Date(now);
  const day = (date.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - day);
}

function quota() {
  const saved = store.data.settings.designerQuota;
  return typeof saved === "number" && saved >= 0 ? saved : DESIGNER_WEEKLY_QUOTA;
}

function setQuota(amount) {
  const value = Math.max(0, Math.floor(Number(amount) || 0));
  store.data.settings.designerQuota = value;
  store.save();
  return value;
}

function progressFor(designerId, since = weekStart()) {
  const rows = ledger
    .rows({ designerId })
    .filter(row => (row.completedAt || 0) >= since);
  return {
    designerId,
    completed: rows.length,
    gross: rows.reduce((sum, row) => sum + row.gross, 0),
    payout: rows.reduce((sum, row) => sum + row.amount, 0),
    lastAt: rows.length ? Math.max(...rows.map(row => row.completedAt || 0)) : 0,
  };
}

/** Completed-order counts for everybody, newest activity first. */
function board({ since = weekStart() } = {}) {
  const designers = new Set(
    store.data.orders.filter(order => order.designerId).map(order => order.designerId)
  );
  return [...designers]
    .map(id => progressFor(id, since))
    .sort((a, b) => b.completed - a.completed || b.lastAt - a.lastAt);
}

/** Designer role members with no completed order this week. */
async function inactive(guild) {
  const layout = store.layout();
  const roleId = layout?.roles?.designer;
  if (!guild || !roleId) return [];
  const role = guild.roles.cache.get(roleId) || (await guild.roles.fetch(roleId).catch(() => null));
  if (!role) return [];

  const members = await guild.members.fetch({ role: role.id, limit: 100 }).catch(() => null);
  if (!members) return [];

  const since = weekStart();
  return [...members.values()]
    .filter(member => !member.user.bot)
    .map(member => ({ member, ...progressFor(member.id, since) }))
    .filter(entry => entry.completed === 0)
    .sort((a, b) => a.member.displayName.localeCompare(b.member.displayName));
}

module.exports = {
  ROLE_NAMES,
  weekStart,
  quota,
  setQuota,
  progressFor,
  board,
  inactive,
};
