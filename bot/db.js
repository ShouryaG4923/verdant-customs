"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const Database = require("./sqlite");

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, "..", "bot-data");

fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, "verdant.db");
const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.pragma("busy_timeout = 5000");

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tickets (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    channel_id TEXT NOT NULL UNIQUE,
    user_id    TEXT NOT NULL,
    claimed_by TEXT,
    status     TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL,
    closed_at  INTEGER
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_tickets_open_user
    ON tickets (guild_id, user_id) WHERE status = 'open';
  CREATE INDEX IF NOT EXISTS idx_tickets_channel ON tickets (channel_id);

  CREATE TABLE IF NOT EXISTS orders (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    ref         TEXT NOT NULL UNIQUE,
    guild_id    TEXT NOT NULL,
    channel_id  TEXT UNIQUE,
    user_id     TEXT NOT NULL,
    service     TEXT NOT NULL,
    description TEXT NOT NULL,
    budget      TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'pending',
    claimed_by  TEXT,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    closed_at   INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_orders_channel ON orders (channel_id);
  CREATE INDEX IF NOT EXISTS idx_orders_ref ON orders (ref);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_open_user
    ON orders (guild_id, user_id) WHERE closed_at IS NULL;

  CREATE TABLE IF NOT EXISTS giveaways (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id       TEXT NOT NULL,
    channel_id     TEXT NOT NULL,
    message_id     TEXT,
    prize          TEXT NOT NULL,
    winners_count  INTEGER NOT NULL DEFAULT 1,
    required_role  TEXT,
    host_id        TEXT,
    status         TEXT NOT NULL DEFAULT 'active',
    ends_at        INTEGER NOT NULL,
    created_at     INTEGER NOT NULL,
    ended_at       INTEGER,
    winners        TEXT,
    robux_amount   TEXT,
    banner_url     TEXT,
    footer         TEXT,
    requirements   TEXT,
    winner_mode    TEXT NOT NULL DEFAULT 'random',
    require_verified      INTEGER NOT NULL DEFAULT 0,
    require_messages      INTEGER NOT NULL DEFAULT 0,
    require_roblox_group  INTEGER NOT NULL DEFAULT 0,
    preselected_winners   TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_giveaways_active
    ON giveaways (status, ends_at);

  CREATE TABLE IF NOT EXISTS giveaway_entries (
    giveaway_id INTEGER NOT NULL REFERENCES giveaways (id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    PRIMARY KEY (giveaway_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS message_activity (
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    count      INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id, channel_id)
  );
  CREATE INDEX IF NOT EXISTS idx_activity_user
    ON message_activity (guild_id, user_id);

  CREATE TABLE IF NOT EXISTS portfolio (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id    TEXT NOT NULL,
    title       TEXT NOT NULL,
    category    TEXT NOT NULL,
    image_url   TEXT NOT NULL,
    description TEXT,
    created_by  TEXT NOT NULL,
    created_at  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_portfolio_guild ON portfolio (guild_id, id);

  CREATE TABLE IF NOT EXISTS packages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    name       TEXT NOT NULL,
    price      TEXT NOT NULL,
    contents   TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (guild_id, name)
  );

  CREATE TABLE IF NOT EXISTS infractions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    user_id      TEXT NOT NULL,
    moderator_id TEXT NOT NULL,
    type         TEXT NOT NULL,
    reason       TEXT NOT NULL,
    created_at   INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_infractions_user
    ON infractions (guild_id, user_id);

  CREATE TABLE IF NOT EXISTS blacklist (
    guild_id     TEXT NOT NULL,
    user_id      TEXT NOT NULL,
    reason       TEXT NOT NULL,
    moderator_id TEXT NOT NULL,
    created_at   INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS suggestions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    message_id TEXT,
    user_id    TEXT NOT NULL,
    content    TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS suggestion_votes (
    suggestion_id INTEGER NOT NULL REFERENCES suggestions (id) ON DELETE CASCADE,
    user_id       TEXT NOT NULL,
    vote          TEXT NOT NULL,
    created_at    INTEGER NOT NULL,
    PRIMARY KEY (suggestion_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS feedback (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    rating     INTEGER NOT NULL,
    content    TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS qc_submissions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id    TEXT NOT NULL,
    channel_id  TEXT NOT NULL,
    message_id  TEXT,
    user_id     TEXT NOT NULL,
    title       TEXT NOT NULL,
    image_url   TEXT,
    notes       TEXT,
    status      TEXT NOT NULL DEFAULT 'pending',
    reviewer_id TEXT,
    created_at  INTEGER NOT NULL,
    decided_at  INTEGER
  );

  CREATE TABLE IF NOT EXISTS showcase_submissions (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id          TEXT NOT NULL,
    channel_id        TEXT NOT NULL,
    message_id        TEXT,
    public_message_id TEXT,
    user_id           TEXT NOT NULL,
    image_url         TEXT NOT NULL,
    description       TEXT NOT NULL,
    status            TEXT NOT NULL DEFAULT 'pending',
    reviewer_id       TEXT,
    created_at        INTEGER NOT NULL,
    decided_at        INTEGER
  );

  CREATE TABLE IF NOT EXISTS reminders (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    channel_id TEXT,
    user_id    TEXT NOT NULL,
    message    TEXT NOT NULL,
    remind_at  INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    delivered  INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_reminders_pending
    ON reminders (delivered, remind_at);

  CREATE TABLE IF NOT EXISTS polls (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    message_id TEXT,
    author_id  TEXT NOT NULL,
    question   TEXT NOT NULL,
    options    TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS poll_votes (
    poll_id      INTEGER NOT NULL REFERENCES polls (id) ON DELETE CASCADE,
    user_id      TEXT NOT NULL,
    option_index INTEGER NOT NULL,
    created_at   INTEGER NOT NULL,
    PRIMARY KEY (poll_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_poll_votes_poll
    ON poll_votes (poll_id);

  CREATE TABLE IF NOT EXISTS ai_messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    role       TEXT NOT NULL,
    user_id    TEXT,
    user_name  TEXT,
    content    TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ai_messages_channel
    ON ai_messages (guild_id, channel_id, id);
`);

/*
 * Discount spins: one try per community member. Older databases used an
 * order_id column; migrate them by rebuilding the table.
 */
(function ensureDiscountSpins() {
  const columns = db.prepare("PRAGMA table_info(discount_spins)").all().map(row => row.name);
  if (columns.includes("order_id")) {
    db.exec("DROP TABLE discount_spins");
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS discount_spins (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id   TEXT NOT NULL,
      user_id    TEXT NOT NULL,
      discount   INTEGER NOT NULL,
      rolled_at  INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_discount_spins_user
      ON discount_spins (guild_id, user_id);
  `);
})();

/* Older databases were created before the giveaway builder existed. */
function ensureColumn(table, column, declaration) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name);
  if (!columns.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${declaration}`);
  }
}

for (const [column, declaration] of [
  ["robux_amount", "TEXT"],
  ["banner_url", "TEXT"],
  ["footer", "TEXT"],
  ["requirements", "TEXT"],
  ["winner_mode", "TEXT NOT NULL DEFAULT 'random'"],
  ["require_verified", "INTEGER NOT NULL DEFAULT 0"],
  ["require_messages", "INTEGER NOT NULL DEFAULT 0"],
  ["require_roblox_group", "INTEGER NOT NULL DEFAULT 0"],
  ["preselected_winners", "TEXT"],
]) {
  ensureColumn("giveaways", column, declaration);
}

const DEFAULT_SETTINGS = {
  tagline: "Details That Defines Style.",
  description:
    "Verdant Customs is a vehicle livery and graphics studio built on clean lines, bold colour and obsessive attention to detail. Browse our portfolio, explore packages, or open an order to get started.",
  banner_url: "",
  status_activity_type: "Watching",
  status_text: "over Verdant Customs",

  welcome_channel: "",
  rules_channel: "",
  welcome_message:
    "Welcome {user} to **{server}**! You are member **#{membercount}**.\n\nTake a look around, check out our portfolio and open a ticket if you need anything.",
  welcome_dm_enabled: "1",
  welcome_dm_message:
    "Thanks for joining **{server}**, {user}!\n\nIf you have a question or want to place an order, open a ticket in the server and our team will help you out.",

  ticket_category: "",
  ticket_log_channel: "",
  order_category: "",
  order_log_channel: "",
  infraction_log_channel: "",
  promotion_log_channel: "",
  blacklist_log_channel: "",
  verify_log_channel: "",
  log_channel: "",
  purge_log_channel: "",
  activity_channel: "",
  logging_enabled: "1",
  feedback_channel: "",
  suggestions_channel: "",
  qc_channel: "",
  showcase_review_channel: "",
  showcase_public_channel: "",
  free_release_channel: "",

  staff_role: "",
  admin_role: "",
  verified_role: "",
  unverified_role: "",
  community_role: "",

  payment_methods: JSON.stringify([
    {
      name: "Roblox",
      details:
        "Payments are made through a Roblox gamepass. A staff member will send the checkout link once your order is confirmed.",
    },
    {
      name: "PayPal",
      details:
        "PayPal invoices are available on request. Ask a staff member for the payment link before sending anything.",
    },
  ]),

  watermark_enabled: "0",
  watermark_text: "Verdant Customs · Details That Defines Style.",

  discount_spin_freebie: "Christmas-themed freebie (designer's choice)",
};

const insertSetting = db.prepare(
  "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING"
);
const seed = db.transaction(() => {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(key, value);
  }
});
seed();

/* ------------------------------------------------------------------ settings */

const stmtSettingGet = db.prepare("SELECT value FROM settings WHERE key = ?");
const stmtSettingSet = db.prepare(
  "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
);
const stmtSettingDelete = db.prepare("DELETE FROM settings WHERE key = ?");
const stmtSettingAll = db.prepare("SELECT key, value FROM settings");

const settings = {
  get(key, fallback = null) {
    const row = stmtSettingGet.get(key);
    return row ? row.value : fallback;
  },
  set(key, value) {
    stmtSettingSet.run(key, String(value));
  },
  delete(key) {
    stmtSettingDelete.run(key);
  },
  all() {
    return Object.fromEntries(stmtSettingAll.all().map(row => [row.key, row.value]));
  },
};

/* ------------------------------------------------------------------- tickets */

const stmtInsertTicket = db.prepare(
  "INSERT INTO tickets (guild_id, channel_id, user_id, created_at) VALUES (?, ?, ?, ?)"
);
const stmtTicketById = db.prepare("SELECT * FROM tickets WHERE id = ?");
const stmtTicketByChannel = db.prepare("SELECT * FROM tickets WHERE channel_id = ?");
const stmtOpenTicket = db.prepare(
  "SELECT * FROM tickets WHERE guild_id = ? AND user_id = ? AND status = 'open'"
);
const stmtSetTicketClaim = db.prepare("UPDATE tickets SET claimed_by = ? WHERE id = ?");
const stmtCloseTicket = db.prepare(
  "UPDATE tickets SET status = 'closed', closed_at = ? WHERE id = ?"
);
const stmtCountTickets = db.prepare(
  "SELECT COUNT(*) AS count FROM tickets WHERE guild_id = ? AND status = 'open'"
);

const tickets = {
  create(guildId, channelId, userId) {
    const info = stmtInsertTicket.run(guildId, channelId, userId, Date.now());
    return stmtTicketById.get(info.lastInsertRowid);
  },
  byChannel(channelId) {
    return stmtTicketByChannel.get(channelId) ?? null;
  },
  byId(id) {
    return stmtTicketById.get(id) ?? null;
  },
  openFor(guildId, userId) {
    return stmtOpenTicket.get(guildId, userId) ?? null;
  },
  setClaimed(id, userId) {
    stmtSetTicketClaim.run(userId, id);
  },
  close(id) {
    stmtCloseTicket.run(Date.now(), id);
  },
  openCount(guildId) {
    return stmtCountTickets.get(guildId).count;
  },
};

/* -------------------------------------------------------------------- orders */

const stmtInsertOrder = db.prepare(`
  INSERT INTO orders
    (ref, guild_id, channel_id, user_id, service, description, budget, status, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
`);
const stmtOrderById = db.prepare("SELECT * FROM orders WHERE id = ?");
const stmtOrderByRef = db.prepare("SELECT * FROM orders WHERE guild_id = ? AND ref = ?");
const stmtOrderByRefAny = db.prepare("SELECT ref FROM orders WHERE ref = ?");
const stmtOrderByChannel = db.prepare("SELECT * FROM orders WHERE channel_id = ?");
const stmtLatestOrderFor = db.prepare(
  "SELECT * FROM orders WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1"
);
const stmtOpenOrder = db.prepare(
  "SELECT * FROM orders WHERE guild_id = ? AND user_id = ? AND closed_at IS NULL"
);
const stmtOrderSetChannel = db.prepare("UPDATE orders SET channel_id = ? WHERE id = ?");
const stmtOrderSetClaim = db.prepare(
  "UPDATE orders SET claimed_by = ?, updated_at = ? WHERE id = ?"
);
const stmtOrderSetStatus = db.prepare(
  "UPDATE orders SET status = ?, updated_at = ? WHERE id = ?"
);
const stmtOrderClose = db.prepare(
  "UPDATE orders SET closed_at = ?, updated_at = ? WHERE id = ?"
);
const stmtCountOrders = db.prepare(
  "SELECT COUNT(*) AS count FROM orders WHERE guild_id = ? AND closed_at IS NULL"
);
const stmtDeleteOrder = db.prepare("DELETE FROM orders WHERE id = ?");

function newRef() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const ref = `VC-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    if (!stmtOrderByRefAny.get(ref)) return ref;
  }
  throw new Error("Unable to generate a unique order reference.");
}

const orders = {
  create({ guildId, channelId = null, userId, service, description, budget }) {
    const now = Date.now();
    const ref = newRef();
    const info = stmtInsertOrder.run(
      ref,
      guildId,
      channelId,
      userId,
      service,
      description,
      budget,
      now,
      now
    );
    return stmtOrderById.get(info.lastInsertRowid);
  },
  byId(id) {
    return stmtOrderById.get(id) ?? null;
  },
  byRef(guildId, ref) {
    return stmtOrderByRef.get(guildId, ref) ?? null;
  },
  byChannel(channelId) {
    return stmtOrderByChannel.get(channelId) ?? null;
  },
  latestFor(guildId, userId) {
    return stmtLatestOrderFor.get(guildId, userId) ?? null;
  },
  openFor(guildId, userId) {
    return stmtOpenOrder.get(guildId, userId) ?? null;
  },
  setChannel(id, channelId) {
    stmtOrderSetChannel.run(channelId, id);
  },
  setClaimed(id, userId) {
    stmtOrderSetClaim.run(userId, Date.now(), id);
  },
  setStatus(id, status) {
    stmtOrderSetStatus.run(status, Date.now(), id);
  },
  close(id) {
    const now = Date.now();
    stmtOrderClose.run(now, now, id);
  },
  remove(id) {
    stmtDeleteOrder.run(id);
  },
  openCount(guildId) {
    return stmtCountOrders.get(guildId).count;
  },
};

/* ----------------------------------------------------------------- giveaways */

const stmtInsertGiveaway = db.prepare(`
  INSERT INTO giveaways
    (guild_id, channel_id, message_id, prize, winners_count, required_role, host_id, status, ends_at, created_at,
     robux_amount, banner_url, footer, requirements, winner_mode, require_verified, require_messages, require_roblox_group,
     preselected_winners)
  VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const stmtGiveawayById = db.prepare("SELECT * FROM giveaways WHERE id = ?");
const stmtGiveawaySetMessage = db.prepare("UPDATE giveaways SET message_id = ? WHERE id = ?");
const stmtActiveGiveaways = db.prepare(
  "SELECT * FROM giveaways WHERE status = 'active' ORDER BY ends_at ASC"
);
const stmtOpenGiveawaysForGuild = db.prepare(
  "SELECT * FROM giveaways WHERE guild_id = ? AND status IN ('active', 'awaiting') ORDER BY ends_at ASC"
);
const stmtEndGiveaway = db.prepare(
  "UPDATE giveaways SET status = 'ended', ended_at = ?, winners = ? WHERE id = ?"
);
const stmtDeleteGiveaway = db.prepare("DELETE FROM giveaways WHERE id = ?");
const stmtGiveawaySetStatus = db.prepare("UPDATE giveaways SET status = ? WHERE id = ?");
const stmtInsertEntry = db.prepare(
  "INSERT OR IGNORE INTO giveaway_entries (giveaway_id, user_id, created_at) VALUES (?, ?, ?)"
);
const stmtEntries = db.prepare(
  "SELECT user_id FROM giveaway_entries WHERE giveaway_id = ? ORDER BY created_at ASC"
);
const stmtEntryCount = db.prepare(
  "SELECT COUNT(*) AS count FROM giveaway_entries WHERE giveaway_id = ?"
);
const stmtHasEntry = db.prepare(
  "SELECT 1 AS present FROM giveaway_entries WHERE giveaway_id = ? AND user_id = ?"
);
const stmtRemoveEntry = db.prepare(
  "DELETE FROM giveaway_entries WHERE giveaway_id = ? AND user_id = ?"
);
const stmtRecentEndedGiveaways = db.prepare(
  "SELECT * FROM giveaways WHERE guild_id = ? AND status = 'ended' ORDER BY ended_at DESC LIMIT 15"
);

const giveaways = {
  create({
    guildId,
    channelId,
    prize,
    winnersCount,
    requiredRole,
    hostId,
    endsAt,
    robuxAmount = null,
    bannerUrl = null,
    footer = null,
    requirements = null,
    winnerMode = "random",
    requireVerified = false,
    requireMessages = 0,
    requireRobloxGroup = false,
    preselectedWinners = [],
  }) {
    const info = stmtInsertGiveaway.run(
      guildId,
      channelId,
      null,
      prize,
      winnersCount,
      requiredRole || null,
      hostId,
      endsAt,
      Date.now(),
      robuxAmount || null,
      bannerUrl || null,
      footer || null,
      requirements || null,
      winnerMode === "manual" || winnerMode === "preset" ? winnerMode : "random",
      requireVerified ? 1 : 0,
      Math.max(0, Number(requireMessages) || 0),
      requireRobloxGroup ? 1 : 0,
      Array.isArray(preselectedWinners) && preselectedWinners.length
        ? JSON.stringify(preselectedWinners.slice(0, 20))
        : null
    );
    return stmtGiveawayById.get(info.lastInsertRowid);
  },
  byId(id) {
    return stmtGiveawayById.get(id) ?? null;
  },
  setMessage(id, messageId) {
    stmtGiveawaySetMessage.run(messageId, id);
  },
  active() {
    return stmtActiveGiveaways.all();
  },
  openForGuild(guildId) {
    return stmtOpenGiveawaysForGuild.all(guildId);
  },
  recentEndedForGuild(guildId) {
    return stmtRecentEndedGiveaways.all(guildId);
  },
  finish(id, winners) {
    stmtEndGiveaway.run(Date.now(), JSON.stringify(winners), id);
  },
  setStatus(id, status) {
    stmtGiveawaySetStatus.run(status, id);
  },
  remove(id) {
    stmtDeleteGiveaway.run(id);
  },
  addEntry(giveawayId, userId) {
    const info = stmtInsertEntry.run(giveawayId, userId, Date.now());
    return info.changes > 0;
  },
  entries(giveawayId) {
    return stmtEntries.all(giveawayId).map(row => row.user_id);
  },
  entryCount(giveawayId) {
    return stmtEntryCount.get(giveawayId).count;
  },
  hasEntry(giveawayId, userId) {
    return Boolean(stmtHasEntry.get(giveawayId, userId));
  },
  removeEntry(giveawayId, userId) {
    return stmtRemoveEntry.run(giveawayId, userId).changes > 0;
  },
};

/* ------------------------------------------------------- message activity */

const stmtAddActivity = db.prepare(`
  INSERT INTO message_activity (guild_id, user_id, channel_id, count, updated_at)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(guild_id, user_id, channel_id)
  DO UPDATE SET count = count + excluded.count, updated_at = excluded.updated_at
`);
const stmtSetActivityFloor = db.prepare(`
  INSERT INTO message_activity (guild_id, user_id, channel_id, count, updated_at)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(guild_id, user_id, channel_id)
  DO UPDATE SET count = CASE WHEN excluded.count > count THEN excluded.count ELSE count END,
                updated_at = excluded.updated_at
`);
const stmtActivityCount = db.prepare(`
  SELECT count FROM message_activity WHERE guild_id = ? AND user_id = ? AND channel_id = ?
`);

const activity = {
  add(guildId, userId, channelId, amount = 1) {
    stmtAddActivity.run(guildId, userId, channelId, Math.max(0, Number(amount) || 0), Date.now());
  },
  setFloor(guildId, userId, channelId, amount) {
    stmtSetActivityFloor.run(guildId, userId, channelId, Math.max(0, Number(amount) || 0), Date.now());
  },
  count(guildId, userId, channelId) {
    return Number(stmtActivityCount.get(guildId, userId, channelId)?.count || 0);
  },
};

/* ---------------------------------------------------------------- portfolio */

const stmtInsertPortfolio = db.prepare(`
  INSERT INTO portfolio (guild_id, title, category, image_url, description, created_by, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);
const stmtPortfolioCount = db.prepare(
  "SELECT COUNT(*) AS count FROM portfolio WHERE guild_id = ?"
);
const stmtPortfolioCountCategory = db.prepare(
  "SELECT COUNT(*) AS count FROM portfolio WHERE guild_id = ? AND lower(category) = lower(?)"
);
const stmtPortfolioPage = db.prepare(
  "SELECT * FROM portfolio WHERE guild_id = ? ORDER BY id DESC LIMIT ? OFFSET ?"
);
const stmtPortfolioPageCategory = db.prepare(`
  SELECT * FROM portfolio
  WHERE guild_id = ? AND lower(category) = lower(?)
  ORDER BY id DESC LIMIT ? OFFSET ?
`);
const stmtPortfolioCategories = db.prepare(
  "SELECT category, COUNT(*) AS count FROM portfolio WHERE guild_id = ? GROUP BY lower(category) ORDER BY category ASC"
);

const portfolio = {
  add({ guildId, title, category, imageUrl, description, createdBy }) {
    stmtInsertPortfolio.run(
      guildId,
      title,
      category,
      imageUrl,
      description || null,
      createdBy,
      Date.now()
    );
  },
  count(guildId, category = null) {
    if (category) return stmtPortfolioCountCategory.get(guildId, category).count;
    return stmtPortfolioCount.get(guildId).count;
  },
  page(guildId, category, limit, offset) {
    if (category) {
      return stmtPortfolioPageCategory.all(guildId, category, limit, offset);
    }
    return stmtPortfolioPage.all(guildId, limit, offset);
  },
  categories(guildId) {
    return stmtPortfolioCategories.all(guildId);
  },
};

/* ----------------------------------------------------------------- packages */

const stmtInsertPackage = db.prepare(`
  INSERT INTO packages (guild_id, name, price, contents, created_by, created_at)
  VALUES (?, ?, ?, ?, ?, ?)
`);
const stmtPackages = db.prepare(
  "SELECT * FROM packages WHERE guild_id = ? ORDER BY id ASC"
);
const stmtPackageByName = db.prepare(
  "SELECT * FROM packages WHERE guild_id = ? AND lower(name) = lower(?)"
);
const stmtDeletePackage = db.prepare(
  "DELETE FROM packages WHERE guild_id = ? AND lower(name) = lower(?)"
);

const packages = {
  add({ guildId, name, price, contents, createdBy }) {
    stmtInsertPackage.run(guildId, name, price, contents, createdBy, Date.now());
  },
  list(guildId) {
    return stmtPackages.all(guildId);
  },
  byName(guildId, name) {
    return stmtPackageByName.get(guildId, name) ?? null;
  },
  remove(guildId, name) {
    return stmtDeletePackage.run(guildId, name).changes > 0;
  },
};

/* -------------------------------------------------------------- infractions */

const stmtInsertInfraction = db.prepare(`
  INSERT INTO infractions (guild_id, user_id, moderator_id, type, reason, created_at)
  VALUES (?, ?, ?, ?, ?, ?)
`);
const stmtInfractionsFor = db.prepare(`
  SELECT * FROM infractions WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT ?
`);
const stmtWarningsFor = db.prepare(`
  SELECT * FROM infractions
  WHERE guild_id = ? AND user_id = ? AND type IN ('warn', 'warning')
  ORDER BY created_at DESC LIMIT ?
`);

const infractions = {
  add({ guildId, userId, moderatorId, type, reason }) {
    stmtInsertInfraction.run(guildId, userId, moderatorId, type, reason, Date.now());
  },
  forUser(guildId, userId, limit = 10) {
    return stmtInfractionsFor.all(guildId, userId, limit);
  },
  warningsFor(guildId, userId, limit = 10) {
    return stmtWarningsFor.all(guildId, userId, limit);
  },
};

/* ---------------------------------------------------------------- blacklist */

const stmtBlacklistGet = db.prepare(
  "SELECT * FROM blacklist WHERE guild_id = ? AND user_id = ?"
);
const stmtBlacklistAdd = db.prepare(`
  INSERT INTO blacklist (guild_id, user_id, reason, moderator_id, created_at)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(guild_id, user_id)
  DO UPDATE SET reason = excluded.reason, moderator_id = excluded.moderator_id, created_at = excluded.created_at
`);
const stmtBlacklistRemove = db.prepare(
  "DELETE FROM blacklist WHERE guild_id = ? AND user_id = ?"
);
const stmtBlacklistList = db.prepare(
  "SELECT * FROM blacklist WHERE guild_id = ? ORDER BY created_at DESC LIMIT ?"
);

const blacklist = {
  get(guildId, userId) {
    return stmtBlacklistGet.get(guildId, userId) ?? null;
  },
  add({ guildId, userId, reason, moderatorId }) {
    stmtBlacklistAdd.run(guildId, userId, reason, moderatorId, Date.now());
  },
  remove(guildId, userId) {
    return stmtBlacklistRemove.run(guildId, userId).changes > 0;
  },
  list(guildId, limit = 50) {
    return stmtBlacklistList.all(guildId, limit);
  },
};

/* --------------------------------------------------------------- suggestions */

const stmtInsertSuggestion = db.prepare(`
  INSERT INTO suggestions (guild_id, channel_id, message_id, user_id, content, created_at)
  VALUES (?, ?, ?, ?, ?, ?)
`);
const stmtSuggestionById = db.prepare("SELECT * FROM suggestions WHERE id = ?");
const stmtSuggestionSetMessage = db.prepare(
  "UPDATE suggestions SET message_id = ? WHERE id = ?"
);
const stmtDeleteSuggestion = db.prepare("DELETE FROM suggestions WHERE id = ?");
const stmtSuggestionVoteGet = db.prepare(
  "SELECT * FROM suggestion_votes WHERE suggestion_id = ? AND user_id = ?"
);
const stmtSuggestionVoteSet = db.prepare(`
  INSERT INTO suggestion_votes (suggestion_id, user_id, vote, created_at)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(suggestion_id, user_id)
  DO UPDATE SET vote = excluded.vote, created_at = excluded.created_at
`);
const stmtSuggestionVoteDelete = db.prepare(
  "DELETE FROM suggestion_votes WHERE suggestion_id = ? AND user_id = ?"
);
const stmtSuggestionVoteCounts = db.prepare(`
  SELECT
    SUM(CASE WHEN vote = 'up' THEN 1 ELSE 0 END) AS up,
    SUM(CASE WHEN vote = 'down' THEN 1 ELSE 0 END) AS down
  FROM suggestion_votes WHERE suggestion_id = ?
`);

const suggestions = {
  create({ guildId, channelId, userId, content }) {
    const info = stmtInsertSuggestion.run(
      guildId,
      channelId,
      null,
      userId,
      content,
      Date.now()
    );
    return stmtSuggestionById.get(info.lastInsertRowid);
  },
  byId(id) {
    return stmtSuggestionById.get(id) ?? null;
  },
  setMessage(id, messageId) {
    stmtSuggestionSetMessage.run(messageId, id);
  },
  remove(id) {
    stmtDeleteSuggestion.run(id);
  },
  vote(suggestionId, userId, vote) {
    const existing = stmtSuggestionVoteGet.get(suggestionId, userId);
    if (existing && existing.vote === vote) {
      stmtSuggestionVoteDelete.run(suggestionId, userId);
      return null;
    }
    stmtSuggestionVoteSet.run(suggestionId, userId, vote, Date.now());
    return vote;
  },
  voteCounts(suggestionId) {
    const row = stmtSuggestionVoteCounts.get(suggestionId);
    return { up: row.up || 0, down: row.down || 0 };
  },
  userVote(suggestionId, userId) {
    return stmtSuggestionVoteGet.get(suggestionId, userId)?.vote ?? null;
  },
};

/* ------------------------------------------------------------------ feedback */

const stmtInsertFeedback = db.prepare(`
  INSERT INTO feedback (guild_id, user_id, rating, content, created_at)
  VALUES (?, ?, ?, ?, ?)
`);

const feedback = {
  add({ guildId, userId, rating, content }) {
    stmtInsertFeedback.run(guildId, userId, rating, content, Date.now());
  },
};

/* ------------------------------------------------------------------------ QC */

const stmtInsertQc = db.prepare(`
  INSERT INTO qc_submissions (guild_id, channel_id, message_id, user_id, title, image_url, notes, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`);
const stmtQcById = db.prepare("SELECT * FROM qc_submissions WHERE id = ?");
const stmtQcSetMessage = db.prepare("UPDATE qc_submissions SET message_id = ? WHERE id = ?");
const stmtQcDecide = db.prepare(`
  UPDATE qc_submissions SET status = ?, reviewer_id = ?, decided_at = ? WHERE id = ?
`);
const stmtDeleteQc = db.prepare("DELETE FROM qc_submissions WHERE id = ?");

const qc = {
  create({ guildId, channelId, userId, title, imageUrl, notes }) {
    const info = stmtInsertQc.run(
      guildId,
      channelId,
      null,
      userId,
      title,
      imageUrl || null,
      notes || null,
      Date.now()
    );
    return stmtQcById.get(info.lastInsertRowid);
  },
  byId(id) {
    return stmtQcById.get(id) ?? null;
  },
  setMessage(id, messageId) {
    stmtQcSetMessage.run(messageId, id);
  },
  decide(id, status, reviewerId) {
    stmtQcDecide.run(status, reviewerId, Date.now(), id);
  },
  remove(id) {
    stmtDeleteQc.run(id);
  },
};

/* ------------------------------------------------------------------ showcase */

const stmtInsertShowcase = db.prepare(`
  INSERT INTO showcase_submissions
    (guild_id, channel_id, message_id, user_id, image_url, description, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);
const stmtShowcaseById = db.prepare("SELECT * FROM showcase_submissions WHERE id = ?");
const stmtShowcaseSetMessage = db.prepare(
  "UPDATE showcase_submissions SET message_id = ? WHERE id = ?"
);
const stmtShowcaseDecide = db.prepare(`
  UPDATE showcase_submissions
  SET status = ?, reviewer_id = ?, decided_at = ?, public_message_id = ?
  WHERE id = ?
`);
const stmtDeleteShowcase = db.prepare("DELETE FROM showcase_submissions WHERE id = ?");

const showcase = {
  create({ guildId, channelId, userId, imageUrl, description }) {
    const info = stmtInsertShowcase.run(
      guildId,
      channelId,
      null,
      userId,
      imageUrl,
      description,
      Date.now()
    );
    return stmtShowcaseById.get(info.lastInsertRowid);
  },
  byId(id) {
    return stmtShowcaseById.get(id) ?? null;
  },
  setMessage(id, messageId) {
    stmtShowcaseSetMessage.run(messageId, id);
  },
  decide(id, status, reviewerId, publicMessageId = null) {
    stmtShowcaseDecide.run(status, reviewerId, Date.now(), publicMessageId, id);
  },
  remove(id) {
    stmtDeleteShowcase.run(id);
  },
};

/* --------------------------------------------------------- discount spins */

const stmtInsertSpin = db.prepare(`
  INSERT INTO discount_spins (guild_id, user_id, discount, rolled_at)
  VALUES (?, ?, ?, ?)
`);
const stmtSpinCount = db.prepare(
  "SELECT COUNT(*) AS count FROM discount_spins WHERE guild_id = ?"
);
const stmtSpinForUser = db.prepare(`
  SELECT * FROM discount_spins
  WHERE guild_id = ? AND user_id = ?
  ORDER BY rolled_at DESC LIMIT 1
`);
const stmtRecentSpins = db.prepare(
  "SELECT * FROM discount_spins WHERE guild_id = ? ORDER BY rolled_at DESC LIMIT ?"
);
const stmtResetSpins = db.prepare("DELETE FROM discount_spins WHERE guild_id = ?");

const discountSpins = {
  create({ guildId, userId, discount }) {
    const info = stmtInsertSpin.run(guildId, userId, discount, Date.now());
    return db.prepare("SELECT * FROM discount_spins WHERE id = ?").get(info.lastInsertRowid);
  },
  count(guildId) {
    return stmtSpinCount.get(guildId).count;
  },
  forUser(guildId, userId) {
    return stmtSpinForUser.get(guildId, userId) ?? null;
  },
  recent(guildId, limit = 10) {
    return stmtRecentSpins.all(guildId, limit);
  },
  reset(guildId) {
    return stmtResetSpins.run(guildId).changes;
  },
};

/* ---------------------------------------------------------------- reminders */

const stmtInsertReminder = db.prepare(`
  INSERT INTO reminders (guild_id, channel_id, user_id, message, remind_at, created_at)
  VALUES (?, ?, ?, ?, ?, ?)
`);
const stmtPendingReminders = db.prepare(
  "SELECT * FROM reminders WHERE delivered = 0 ORDER BY remind_at ASC"
);
const stmtMarkReminderDelivered = db.prepare("UPDATE reminders SET delivered = 1 WHERE id = ?");

const reminders = {
  add({ guildId, channelId, userId, message, remindAt }) {
    const createdAt = Date.now();
    const info = stmtInsertReminder.run(
      guildId,
      channelId || null,
      userId,
      message,
      remindAt,
      createdAt
    );
    return {
      id: info.lastInsertRowid,
      guildId,
      channelId: channelId || null,
      userId,
      message,
      remindAt,
      createdAt,
    };
  },
  pending() {
    return stmtPendingReminders.all().map(row => ({
      id: row.id,
      guildId: row.guild_id,
      channelId: row.channel_id,
      userId: row.user_id,
      message: row.message,
      remindAt: row.remind_at,
      createdAt: row.created_at,
    }));
  },
  markDelivered(id) {
    stmtMarkReminderDelivered.run(id);
  },
};

/* -------------------------------------------------------------------- polls */

const stmtInsertPoll = db.prepare(`
  INSERT INTO polls (guild_id, channel_id, author_id, question, options, created_at)
  VALUES (?, ?, ?, ?, ?, ?)
`);
const stmtPollSetMessage = db.prepare("UPDATE polls SET message_id = ? WHERE id = ?");
const stmtPollGet = db.prepare("SELECT * FROM polls WHERE id = ?");
const stmtPollVoteGet = db.prepare(
  "SELECT option_index FROM poll_votes WHERE poll_id = ? AND user_id = ?"
);
const stmtPollVoteSet = db.prepare(`
  INSERT INTO poll_votes (poll_id, user_id, option_index, created_at)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(poll_id, user_id) DO UPDATE SET
    option_index = excluded.option_index,
    created_at = excluded.created_at
`);
const stmtPollVoteRemove = db.prepare(
  "DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ?"
);
const stmtPollCounts = db.prepare(`
  SELECT option_index, COUNT(*) AS count
  FROM poll_votes WHERE poll_id = ?
  GROUP BY option_index
`);

const polls = {
  create({ guildId, channelId, authorId, question, options }) {
    const createdAt = Date.now();
    const info = stmtInsertPoll.run(
      guildId,
      channelId,
      authorId,
      question,
      JSON.stringify(options),
      createdAt
    );
    return {
      id: info.lastInsertRowid,
      guildId,
      channelId,
      messageId: null,
      authorId,
      question,
      options,
      createdAt,
    };
  },
  setMessage(id, messageId) {
    stmtPollSetMessage.run(messageId, id);
  },
  get(id) {
    const row = stmtPollGet.get(id);
    if (!row) return null;
    let options = [];
    try {
      const parsed = JSON.parse(row.options);
      if (Array.isArray(parsed)) options = parsed.map(String);
    } catch {
      options = [];
    }
    return {
      id: row.id,
      guildId: row.guild_id,
      channelId: row.channel_id,
      messageId: row.message_id,
      authorId: row.author_id,
      question: row.question,
      options,
      createdAt: row.created_at,
    };
  },
  vote(pollId, userId, optionIndex) {
    const existing = stmtPollVoteGet.get(pollId, userId);
    if (existing && Number(existing.option_index) === optionIndex) {
      stmtPollVoteRemove.run(pollId, userId);
      return "removed";
    }
    stmtPollVoteSet.run(pollId, userId, optionIndex, Date.now());
    return existing ? "changed" : "added";
  },
  results(pollId, userId = null) {
    const counts = {};
    for (const row of stmtPollCounts.all(pollId)) {
      counts[row.option_index] = Number(row.count);
    }
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    const vote = userId ? stmtPollVoteGet.get(pollId, userId) : null;
    return {
      counts,
      total,
      userChoice: vote ? Number(vote.option_index) : null,
    };
  },
};

/* --------------------------------------------------------------- ai memory */

const stmtAiInsert = db.prepare(`
  INSERT INTO ai_messages (guild_id, channel_id, role, user_id, user_name, content, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);
const stmtAiHistory = db.prepare(`
  SELECT * FROM ai_messages
  WHERE guild_id = ? AND channel_id = ?
  ORDER BY id DESC
  LIMIT ?
`);
const stmtAiPrune = db.prepare(`
  DELETE FROM ai_messages
  WHERE guild_id = ? AND channel_id = ?
    AND id NOT IN (
      SELECT id FROM ai_messages
      WHERE guild_id = ? AND channel_id = ?
      ORDER BY id DESC
      LIMIT ?
    )
`);
const stmtAiClear = db.prepare(
  "DELETE FROM ai_messages WHERE guild_id = ? AND channel_id = ?"
);

const ai = {
  history(guildId, channelId, limit = 20) {
    return stmtAiHistory
      .all(guildId, channelId, Math.max(1, Math.min(100, limit)))
      .reverse()
      .map(row => ({
        id: row.id,
        guildId: row.guild_id,
        channelId: row.channel_id,
        role: row.role,
        userId: row.user_id,
        userName: row.user_name,
        content: row.content,
        createdAt: row.created_at,
      }));
  },
  add(guildId, channelId, { role, userId = null, userName = null, content }) {
    stmtAiInsert.run(
      guildId,
      channelId,
      role,
      userId,
      userName,
      content,
      Date.now()
    );
  },
  prune(guildId, channelId, keep = 60) {
    stmtAiPrune.run(guildId, channelId, guildId, channelId, keep);
  },
  clear(guildId, channelId) {
    stmtAiClear.run(guildId, channelId);
  },
};

module.exports = {
  db,
  DB_PATH,
  DATA_DIR,
  settings,
  tickets,
  orders,
  giveaways,
  activity,
  portfolio,
  packages,
  infractions,
  blacklist,
  suggestions,
  feedback,
  qc,
  showcase,
  discountSpins,
  reminders,
  polls,
  ai,
};
