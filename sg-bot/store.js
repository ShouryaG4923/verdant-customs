"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DATA_FILE, SERVICES, REQUIRE_VERIFIED } = require("./config");

const DEFAULT_SERVICE_STATUS = Object.fromEntries(SERVICES.map(service => [service.key, "open"]));

function defaultData() {
  return {
    orders: [],
    reviews: [],
    verifications: {},
    credits: {},
    creditHistory: [],
    tickets: {},
    payments: [],
    support: [],
    giveaways: [],
    careers: [],
    settings: {
      orderCounter: 0,
      supportCounter: 0,
      giveawayCounter: 0,
      careerCounter: 0,
      serviceStatus: { ...DEFAULT_SERVICE_STATUS },
      requireVerified: REQUIRE_VERIFIED,
      designerQuota: null,
      layout: null,
      panels: {},
    },
  };
}

class Store {
  constructor(file = DATA_FILE) {
    this.file = file;
    this._queue = Promise.resolve();
    this._data = this._load();
  }

  _read(file) {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      return null;
    }
  }

  _load() {
    const parsed = this._read(this.file);
    return this._merge(parsed);
  }

  /** Merge a previously saved snapshot (file or remote) over the defaults. */
  _merge(parsed) {
    const base = defaultData();
    const seedPath = path.join(path.dirname(this.file), "seed.json");
    const seed = this._read(seedPath) || {};

    if (!parsed && !Object.keys(seed).length) return base;

    const current = parsed || {};
    const seeded = seed || {};
    const currentSettings = current.settings || {};
    const seedSettings = seeded.settings || {};
    const settings = {
      ...base.settings,
      ...seedSettings,
      ...currentSettings,
      serviceStatus: {
        ...base.settings.serviceStatus,
        ...(seedSettings.serviceStatus || {}),
        ...(currentSettings.serviceStatus || {}),
      },
    };

    const seedLayoutVersion = Number(seedSettings.layout?.version || 0);
    const currentLayoutVersion = Number(currentSettings.layout?.version || 0);
    const adoptSeedLayout =
      Boolean(seedSettings.layout) &&
      (!currentSettings.layout || seedLayoutVersion > currentLayoutVersion);

    if (adoptSeedLayout) {
      settings.layout = seedSettings.layout;
      if (seedSettings.panels) settings.panels = { ...seedSettings.panels };
    } else if (
      (!currentSettings.panels || !Object.keys(currentSettings.panels).length) &&
      seedSettings.panels
    ) {
      settings.panels = seedSettings.panels;
    }

    return {
      ...base,
      ...seeded,
      ...current,
      settings,
    };
  }

  /**
   * Replace the in-memory data with a snapshot from the remote store.
   * Used on boot because the web host has no persistent disk.
   */
  adoptRemote(snapshot) {
    this._data = this._merge(snapshot);
    return this._data;
  }

  /** Point the store at a remote writer, e.g. Redis backed Key Value. */
  attachRemote(writer) {
    this._remote = writer;
  }

  get data() {
    return this._data;
  }

  _scheduleRemote() {
    if (!this._remote) return;
    clearTimeout(this._remoteTimer);
    this._remoteTimer = setTimeout(() => {
      this._remoteTimer = null;
      const payload = JSON.stringify(this._data);
      Promise.resolve()
        .then(() => this._remote(payload))
        .catch(error => console.error(`[store] remote save failed: ${error.message}`));
    }, 1200);
  }

  /** Push any pending write right now (used on shutdown). */
  async flushRemote() {
    if (this._remoteTimer) {
      clearTimeout(this._remoteTimer);
      this._remoteTimer = null;
      try {
        await this._remote(JSON.stringify(this._data));
      } catch (error) {
        console.error(`[store] remote flush failed: ${error.message}`);
      }
    }
  }

  save({ remote = true } = {}) {
    const dir = path.dirname(this.file);
    try {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this._data, null, 2));
      try {
        fs.renameSync(tmp, this.file);
      } catch {
        fs.copyFileSync(tmp, this.file);
        try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
      }
    } catch (error) {
      console.error(`[store] local save failed: ${error.message}`);
    }
    if (remote) this._scheduleRemote();
  }

  update(mutator) {
    const run = this._queue.then(async () => {
      const result = await mutator(this._data);
      this.save();
      return result;
    });
    this._queue = run.then(() => undefined, () => undefined);
    return run;
  }

  layout() {
    return this._data.settings.layout || null;
  }

  setLayout(layout) {
    this._data.settings.layout = layout;
    this.save();
    return layout;
  }

  setPanel(key, value) {
    this._data.settings.panels[key] = value;
    this.save();
    return value;
  }

  panel(key) {
    return this._data.settings.panels[key] || null;
  }

  nextOrderNumber() {
    this._data.settings.orderCounter = (this._data.settings.orderCounter || 0) + 1;
    return this._data.settings.orderCounter;
  }

  addOrder(order) {
    this._data.orders.push(order);
    this._data.tickets[order.channelId] = order.id;
    this.save();
    return order;
  }

  orderById(id) {
    return this._data.orders.find(order => order.id === id) || null;
  }

  orderByChannel(channelId) {
    const id = this._data.tickets[channelId];
    return id ? this.orderById(id) : null;
  }

  orderByNumber(number) {
    return this._data.orders.find(order => order.number === Number(number)) || null;
  }

  ordersForUser(userId) {
    return this._data.orders.filter(order => order.userId === userId);
  }

  openOrders() {
    return this._data.orders.filter(order => ["pending", "claimed", "in_progress"].includes(order.status));
  }

  completedUnreviewed(userId) {
    return this._data.orders.filter(order =>
      order.userId === userId && order.status === "completed" && !order.reviewed
    );
  }

  async updateOrder(id, patch) {
    return this.update(() => {
      const order = this.orderById(id);
      if (!order) return null;
      Object.assign(order, typeof patch === "function" ? patch(order) : patch);
      return order;
    });
  }

  addReview(review) {
    this._data.reviews.push(review);
    this.save();
    return review;
  }

  reviewsFor(orderId) {
    return this._data.reviews.filter(review => review.orderId === orderId);
  }

  verification(userId) {
    return this._data.verifications[userId] || null;
  }

  setVerification(userId, value) {
    this._data.verifications[userId] = value;
    this.save();
    return value;
  }

  serviceStatus() {
    return { ...DEFAULT_SERVICE_STATUS, ...(this._data.settings.serviceStatus || {}) };
  }

  setServiceStatus(serviceKey, status) {
    this._data.settings.serviceStatus[serviceKey] = status;
    this.save();
    return this.serviceStatus();
  }

  requireVerified() {
    return this._data.settings.requireVerified !== false;
  }

  credits(userId) {
    return Number(this._data.credits[userId] || 0);
  }

  creditHistory(userId, limit = 10) {
    const id = String(userId);
    return this._data.creditHistory
      .filter(entry => entry.userId === id)
      .slice(-limit)
      .reverse();
  }

  logCredit(entry) {
    this._data.creditHistory.push(entry);
    if (this._data.creditHistory.length > 2000) {
      this._data.creditHistory = this._data.creditHistory.slice(-2000);
    }
    this.save();
    return entry;
  }

  addCredits(userId, amount, { by = null, reason = "" } = {}) {
    const value = Math.max(0, Math.floor(Number(amount) || 0));
    this._data.credits[userId] = this.credits(userId) + value;
    this.logCredit({ id: this.newId(), userId: String(userId), type: "add", amount: value, by, reason, at: Date.now(), balance: this._data.credits[userId] });
    return this._data.credits[userId];
  }

  removeCredits(userId, amount, { by = null, reason = "" } = {}) {
    const value = Math.max(0, Math.floor(Number(amount) || 0));
    const removed = Math.min(value, this.credits(userId));
    this._data.credits[userId] = this.credits(userId) - removed;
    if (removed) {
      this.logCredit({ id: this.newId(), userId: String(userId), type: "remove", amount: removed, by, reason, at: Date.now(), balance: this._data.credits[userId] });
    }
    return { removed, balance: this._data.credits[userId] };
  }

  spendCredits(userId, amount, reason = "") {
    const value = Math.max(0, Math.floor(Number(amount) || 0));
    if (value <= 0 || this.credits(userId) < value) return null;
    this._data.credits[userId] = this.credits(userId) - value;
    this.logCredit({ id: this.newId(), userId: String(userId), type: "spend", amount: value, by: null, reason, at: Date.now(), balance: this._data.credits[userId] });
    return this._data.credits[userId];
  }

  /* ------------------------------------------------------------- payments */

  addPayment(payment) {
    this._data.payments.push(payment);
    this.save();
    return payment;
  }

  paymentById(id) {
    return this._data.payments.find(payment => payment.id === id) || null;
  }

  paymentsForUser(userId) {
    return this._data.payments
      .filter(payment => payment.userId === userId)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  pendingPayments() {
    return this._data.payments.filter(payment => payment.status === "pending");
  }

  paidPayments(limit = 12) {
    return this._data.payments
      .filter(payment => payment.status === "paid")
      .sort((a, b) => (b.paidAt || b.updatedAt || b.createdAt) - (a.paidAt || a.updatedAt || a.createdAt))
      .slice(0, limit);
  }

  async updatePayment(id, patch) {
    return this.update(() => {
      const payment = this.paymentById(id);
      if (!payment) return null;
      Object.assign(payment, typeof patch === "function" ? patch(payment) : patch);
      return payment;
    });
  }

  /* -------------------------------------------------------------- support */

  nextSupportNumber() {
    this._data.settings.supportCounter = (this._data.settings.supportCounter || 0) + 1;
    return this._data.settings.supportCounter;
  }

  addSupport(ticket) {
    this._data.support.push(ticket);
    this.save();
    return ticket;
  }

  supportById(id) {
    return this._data.support.find(ticket => ticket.id === id) || null;
  }

  supportByChannel(channelId) {
    return this._data.support.find(ticket => ticket.channelId === channelId) || null;
  }

  openSupportForUser(userId) {
    return this._data.support.find(
      ticket => ticket.userId === userId && ticket.status === "open"
    ) || null;
  }

  async updateSupport(id, patch) {
    return this.update(() => {
      const ticket = this.supportById(id);
      if (!ticket) return null;
      Object.assign(ticket, typeof patch === "function" ? patch(ticket) : patch);
      return ticket;
    });
  }

  /* ------------------------------------------------------------ giveaways */

  nextGiveawayId() {
    this._data.settings.giveawayCounter = (this._data.settings.giveawayCounter || 0) + 1;
    return this._data.settings.giveawayCounter;
  }

  addGiveaway(giveaway) {
    this._data.giveaways.push(giveaway);
    this.save();
    return giveaway;
  }

  giveawayById(id) {
    return this._data.giveaways.find(item => item.id === Number(id)) || null;
  }

  giveawayByMessage(messageId) {
    return this._data.giveaways.find(item => item.messageId === messageId) || null;
  }

  activeGiveaways() {
    return this._data.giveaways.filter(item => item.status === "active");
  }

  async updateGiveaway(id, patch) {
    return this.update(() => {
      const giveaway = this.giveawayById(id);
      if (!giveaway) return null;
      Object.assign(giveaway, typeof patch === "function" ? patch(giveaway) : patch);
      return giveaway;
    });
  }

  /* -------------------------------------------------------------- careers */

  nextCareerId() {
    this._data.settings.careerCounter = (this._data.settings.careerCounter || 0) + 1;
    return this._data.settings.careerCounter;
  }

  addCareer(application) {
    this._data.careers.push(application);
    this.save();
    return application;
  }

  careerById(id) {
    return this._data.careers.find(item => item.id === Number(id)) || null;
  }

  async updateCareer(id, patch) {
    return this.update(() => {
      const application = this.careerById(id);
      if (!application) return null;
      Object.assign(application, typeof patch === "function" ? patch(application) : patch);
      return application;
    });
  }

  newId() {
    return crypto.randomUUID();
  }
}

module.exports = { Store, defaultData };
