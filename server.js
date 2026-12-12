/* Verdant Customs — backend (Node + Express + node:sqlite) */
/* .env loader (no dependency) */
try {
  const fs = require('fs');
  const p = require('path').join(__dirname, '.env');
  if (fs.existsSync(p)) fs.readFileSync(p, 'utf8').split(/\r?\n/).forEach(l => {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i.exec(l);
    if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
} catch (_) {}

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const { DatabaseSync } = require('node:sqlite');

/* ---------------- env ---------------- */
const env = (k, d = '') => (process.env[k] ?? d);
const ROOT = __dirname;
const PORT = Number(env('PORT', 3000));
const BASE_URL = env('BASE_URL', `http://localhost:${PORT}`);
const SECRET = env('SESSION_SECRET', crypto.randomBytes(32).toString('hex'));
const D_CLIENT = env('DISCORD_CLIENT_ID', '');
const D_SECRET = env('DISCORD_CLIENT_SECRET', '');
const D_REDIRECT = env('DISCORD_REDIRECT_URI', `${BASE_URL}/api/auth/discord/callback`);
const D_GUILD = env('DISCORD_GUILD_ID', env('GUILD_ID', ''));
const D_VERIFIED_ROLE = env('DISCORD_VERIFIED_ROLE_ID', env('VERIFIED_ROLE_ID', ''));
const STAFF_IDS = new Set(env('STAFF_IDS', '').split(',').map(s => s.trim()).filter(Boolean));
const DESIGNER_IDS = new Set(env('DESIGNER_IDS', '').split(',').map(s => s.trim()).filter(Boolean));
const DEV_LOGIN = env('DEV_LOGIN', D_CLIENT ? '0' : '1') === '1';
const DISCORD_TOKEN = env('DISCORD_TOKEN', env('DISCORD_BOT_TOKEN', ''));
const BOT_KEY = env('BOT_API_KEY', '');
/* Once this many orders are sitting unclaimed, every open service is shown as delayed. */
const ORDER_QUEUE_LIMIT = Math.max(1, Number(env('ORDER_QUEUE_LIMIT', '5')) || 5);
const VIDEO_MAX_BYTES = Math.max(1, Number(env('VIDEO_MAX_MB', '512')) || 512) * 1024 * 1024;
/* Persistent data root. Set DATA_DIR to a mounted disk path on the host. */
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : ROOT;
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const VIDEO_DIR = path.join(DATA_DIR, 'private', 'videos');
const ASSET_DIR = path.join(DATA_DIR, 'private', 'assets');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(VIDEO_DIR, { recursive: true });
fs.mkdirSync(ASSET_DIR, { recursive: true });

/* ---------------- db ---------------- */
const db = new DatabaseSync(path.join(DATA_DIR, 'data.db'));
db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discord_id TEXT UNIQUE NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  avatar TEXT DEFAULT '',
  is_staff INTEGER NOT NULL DEFAULT 0,
  is_verified INTEGER NOT NULL DEFAULT 0,
  note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS courses(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  blurb TEXT DEFAULT '',
  price INTEGER DEFAULT 0,
  price_was INTEGER DEFAULT 0,
  badge TEXT DEFAULT '',
  status TEXT DEFAULT 'live',
  cover TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS lessons(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  video_url TEXT DEFAULT '',
  duration TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS access(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discord_id TEXT NOT NULL,
  course_id INTEGER NOT NULL,
  code TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  decided_by TEXT DEFAULT '',
  decided_at TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT UNIQUE NOT NULL,
  discord_id TEXT NOT NULL,
  item TEXT NOT NULL,
  amount INTEGER DEFAULT 0,
  currency TEXT DEFAULT 'R$',
  status TEXT DEFAULT 'pending',
  note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS portfolio(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  category TEXT DEFAULT 'Other',
  image TEXT DEFAULT '',
  tags TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings(
  key TEXT PRIMARY KEY,
  value TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS services(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  status TEXT DEFAULT 'open',
  href TEXT DEFAULT '',
  sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS reviews(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER DEFAULT 0,
  name TEXT NOT NULL,
  handle TEXT DEFAULT '',
  rating INTEGER DEFAULT 5,
  body TEXT DEFAULT '',
  date TEXT DEFAULT '',
  status TEXT DEFAULT 'approved',
  sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS showcase(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  author TEXT DEFAULT '',
  category TEXT DEFAULT '',
  image TEXT DEFAULT '',
  tags TEXT DEFAULT '',
  status TEXT DEFAULT 'approved',
  sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
`);

/* --- migrations (add columns that older DBs won't have) --- */
function ensureCol(table, col, decl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${decl}`);
}
ensureCol('users', 'role', "TEXT DEFAULT 'member'");
ensureCol('portfolio', 'slug', "TEXT DEFAULT ''");
ensureCol('portfolio', 'status', "TEXT DEFAULT 'approved'");
ensureCol('portfolio', 'discord_id', "TEXT DEFAULT ''");
ensureCol('portfolio', 'avatar', "TEXT DEFAULT ''");
ensureCol('portfolio', 'fields', "TEXT DEFAULT ''");
ensureCol('portfolio', 'display_no', 'INTEGER DEFAULT 0');
ensureCol('portfolio', 'gallery', "TEXT DEFAULT ''");
ensureCol('courses', 'price_usd', 'REAL DEFAULT 0');
ensureCol('courses', 'price_usd_was', 'REAL DEFAULT 0');
ensureCol('courses', 'category', "TEXT DEFAULT ''");
ensureCol('courses', 'software', "TEXT DEFAULT ''");

/* rank comes from the Discord roles at sign-in; role stays for old rows */
ensureCol('users', 'rank', "TEXT DEFAULT ''");
ensureCol('users', 'discord_roles', "TEXT DEFAULT ''");
ensureCol('users', 'last_ip', "TEXT DEFAULT ''");
ensureCol('users', 'last_seen', "TEXT DEFAULT ''");
ensureCol('users', 'rank_synced', "TEXT DEFAULT ''");
ensureCol('orders', 'claimed_by', "TEXT DEFAULT ''");
ensureCol('orders', 'claimed_at', "TEXT DEFAULT ''");
ensureCol('orders', 'source', "TEXT DEFAULT 'site'");
ensureCol('lessons', 'video_path', "TEXT DEFAULT ''");
ensureCol('lessons', 'mime', "TEXT DEFAULT ''");
ensureCol('lessons', 'size', "INTEGER DEFAULT 0");

db.exec(`
CREATE TABLE IF NOT EXISTS lesson_views(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lesson_id INTEGER NOT NULL,
  discord_id TEXT NOT NULL,
  ip TEXT DEFAULT '',
  user_agent TEXT DEFAULT '',
  seconds INTEGER DEFAULT 0,
  last_seen TEXT DEFAULT (datetime('now')),
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS video_tokens(
  token TEXT PRIMARY KEY,
  lesson_id INTEGER NOT NULL,
  discord_id TEXT NOT NULL,
  view_id INTEGER DEFAULT 0,
  ip TEXT DEFAULT '',
  expires_at INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS lesson_assets(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lesson_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  file TEXT NOT NULL,
  mime TEXT DEFAULT '',
  size INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_views_lesson ON lesson_views(lesson_id);
CREATE INDEX IF NOT EXISTS idx_views_user ON lesson_views(discord_id);
CREATE INDEX IF NOT EXISTS idx_orders_claim ON orders(claimed_by);
CREATE INDEX IF NOT EXISTS idx_assets_lesson ON lesson_assets(lesson_id);
`);

/* video_tokens gained view_id after the first release — add it to older DBs */
ensureCol('video_tokens', 'view_id', 'INTEGER DEFAULT 0');
ensureCol('lesson_views', 'last_seen', "TEXT DEFAULT ''");

const q = {
  get: (sql, ...a) => db.prepare(sql).get(...a),
  all: (sql, ...a) => db.prepare(sql).all(...a),
  run: (sql, ...a) => db.prepare(sql).run(...a),
};

/* seed */
const setSetting = (k, v) => { if (!q.get('SELECT key FROM settings WHERE key=?', k)) q.run('INSERT INTO settings(key,value) VALUES(?,?)', k, v); };
setSetting('site_name', 'Verdant Customs');
setSetting('tagline', 'Details That Defines Style.');
setSetting('discord_invite', 'https://discord.gg/verdantcustoms');
setSetting('legal_updated', '30 November 2026');

if (!q.get('SELECT id FROM courses LIMIT 1')) {
  [['clothing-uniform', 'Clothing & uniform course', 'Design clean clothing and uniforms for Roblox groups, from template to upload.', 599, 1089, 'Releasing soon'],
   ['livery', 'Livery course', 'Wrap vehicles with clean, aligned liveries that survive the upload pipeline.', 460, 0, 'Most popular'],
   ['gfx', 'GFX & render course', 'Lighting, composition and post — renders that sell the product.', 690, 0, ''],
   ['discord', 'Discord build course', 'Structure, permissions and bots for a server that runs itself.', 399, 750, 'Pre-release'],
   ['branding', 'Brand identity course', 'Marks, type and colour systems for groups that want to look established.', 540, 0, '']]
  .forEach((s, i) => q.run(
    `INSERT INTO courses(slug,title,blurb,price,price_was,badge,status,sort) VALUES(?,?,?,?,?,?,'draft',?)`,
    s[0], s[1], s[2], s[3], s[4], s[5], i));
}

if (!q.get('SELECT id FROM services LIMIT 1')) {
  [['Liveries', 'open'], ['Clothing', 'open'], ['Graphics', 'open'],
   ['Discord development', 'open'], ['Website development', 'open'], ['GFX', 'delayed']]
  .forEach((s, i) => q.run(`INSERT INTO services(name,status,sort) VALUES(?,?,?)`, s[0], s[1], i));
}

/* One-time: open every service except GFX. Runs once per database so staff
   edits made later in the panel are never overwritten. */
if (!q.get(`SELECT value FROM settings WHERE key='services_bootstrap_v2'`)) {
  q.run(`UPDATE services SET status='open' WHERE name<>'GFX'`);
  q.run(`UPDATE services SET status='delayed' WHERE name='GFX'`);
  q.run(`INSERT INTO settings(key,value) VALUES('services_bootstrap_v2','1')`);
}

/* One-time: the clothing course is the one advertised as coming soon. */
if (!q.get(`SELECT value FROM settings WHERE key='courses_bootstrap_v2'`)) {
  q.run(`UPDATE courses SET badge='Releasing soon' WHERE slug='clothing-uniform'`);
  q.run(`INSERT INTO settings(key,value) VALUES('courses_bootstrap_v2','1')`);
}

/* One-time: launch catalogue — clothing pricing, reviews and student showcase. */
if (!q.get(`SELECT value FROM settings WHERE key='catalog_v3'`)) {
  q.run(`UPDATE courses SET price=520, price_was=1299, price_usd=3.63, price_usd_was=9.08,
    category='Clothing & Uniform', software='Paint.NET, Photopea', badge='Releasing soon'
    WHERE slug='clothing-uniform'`);
  const cid = (q.get(`SELECT id FROM courses WHERE slug='clothing-uniform'`) || {}).id || 0;
  if (!q.get('SELECT id FROM reviews LIMIT 1')) {
    [['KobeTheGoat24', '@mav2789', 5, 'I learned how to make uniforms from scratch, I want to give a huge shout to the team for making the course so helpful. Keep it up.', 'Clothing Course - 28 Nov 2026'],
     ['Crow', '@crowszn.', 4, 'There are a lot of tutorials but they are not very high quality I would say. There are about 25 tutorials but the course has a lot of variety which will suit all users at any time.', 'Clothing Course - 19 Nov 2026'],
     ['Michael De Santa', '@sastewasfound', 5, 'Totally amazed by this course. I do have a competitor course but still I would prefer to get it refund and spend more robux on this. The clothing course is as good as its name, it teaches you from beginning to end.', 'Clothing Course - 18 Nov 2026'],
     ['murzzo', '@murzz_o', 5, 'Bought this course quite a while ago, but it helped me grow my work into a real portfolio. At first I thought it was overpriced, but now I know it was worth every robux.', 'Clothing Course - 12 Nov 2026'],
     ['Crow', '@crowszn.', 4, 'I mean, it is alright I would say. The tutorials are clear and the support in the Discord is fast. Would recommend it to a beginner.', 'Clothing Course - 09 Nov 2026'],
     ['Michael De Santa', '@sastewasfound', 5, 'The templates alone are worth it. I uploaded my first uniform set the same week and it got accepted first try.', 'Clothing Course - 02 Nov 2026']]
    .forEach((r, i) => q.run(
      `INSERT INTO reviews(course_id,name,handle,rating,body,date,status,sort) VALUES(?,?,?,?,?,?,'approved',?)`,
      cid, r[0], r[1], r[2], r[3], r[4], i));
  }
  if (!q.get('SELECT id FROM showcase LIMIT 1')) {
    [['Beach uniform set', '@lucky_blade18', 'Clothing', '', 'Uniform, Summer'],
     ['Greatfields roleplay set', '@dx2_fr', 'Clothing', '', 'Roleplay, Set'],
     ['Tropical flamingo set', '@pulse', 'Clothing', '', 'Tropical, Summer']]
    .forEach((s, i) => q.run(
      `INSERT INTO showcase(title,author,category,image,tags,status,sort) VALUES(?,?,?,?,?,'approved',?)`,
      s[0], s[1], s[2], s[3], s[4], i));
  }
  q.run(`INSERT INTO settings(key,value) VALUES('catalog_v3','1')`);
}

/* One-time: set the clothing course to exactly 60% off (R$520 from R$1,299). */
if (!q.get(`SELECT value FROM settings WHERE key='catalog_v4'`)) {
  q.run(`UPDATE courses SET price=520, price_was=1299, price_usd=3.63, price_usd_was=9.08
    WHERE slug='clothing-uniform'`);
  q.run(`INSERT INTO settings(key,value) VALUES('catalog_v4','1')`);
}

/* One-time: remove the placeholder portfolio pieces created by the old seed. */
if (!q.get(`SELECT value FROM settings WHERE key='portfolio_cleanup_v1'`)) {
  q.run(
    `DELETE FROM portfolio
     WHERE image='' AND discord_id='' AND avatar=''
       AND title IN ('Winter uniform set','Group livery pack','Server brand kit','Event GFX')`
  );
  q.run(`INSERT INTO settings(key,value) VALUES('portfolio_cleanup_v1','1')`);
}

/* ---------------- helpers ---------------- */
const publicSettings = () => Object.fromEntries(q.all('SELECT key,value FROM settings').map(r => [r.key, r.value]));
const courseOut = c => ({ ...c, price: Number(c.price), price_was: Number(c.price_was), price_usd: Number(c.price_usd || 0), price_usd_was: Number(c.price_usd_was || 0), sort: Number(c.sort) });
const slugify = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const parseGallery = v => {
  try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a.filter(x => typeof x === 'string' && x) : []; }
  catch (_) { return []; }
};
const portfolioOut = r => ({ ...r, gallery: parseGallery(r.gallery) });

/* backfill: seeded/older rows have no slug -> shareable links would 404 */
(function backfillSlugs() {
  q.all(`SELECT id, title, slug FROM portfolio`).forEach(row => {
    if (row.slug && row.slug.trim()) return;
    const base = slugify(row.title) || `piece-${row.id}`;
    let slug = base, n = 1;
    while (q.get('SELECT id FROM portfolio WHERE slug=? AND id<>?', slug, row.id)) slug = `${base}-${++n}`;
    q.run('UPDATE portfolio SET slug=? WHERE id=?', slug, row.id);
  });
  // number every piece once, so "No. 001" shows. Only runs while nobody has a number yet.
  if ((q.get('SELECT MAX(display_no) n FROM portfolio').n || 0) === 0) {
    q.all(`SELECT id FROM portfolio ORDER BY id`).forEach(row => {
      const next = (q.get('SELECT MAX(display_no) n FROM portfolio').n || 0) + 1;
      q.run('UPDATE portfolio SET display_no=? WHERE id=?', next, row.id);
    });
  }
})();

function managementIds() {
  const s = new Set(STAFF_IDS);
  q.all(`SELECT discord_id FROM users WHERE role='management' OR is_staff=1`).forEach(r => s.add(r.discord_id));
  return s;
}

/*
 * Ranks mirror the Discord hierarchy:
 *   executive -> full management (staff panel, approvals, settings, money)
 *   staff     -> queue only (see unclaimed work, claim it, update status)
 *   designer  -> portfolio + uploads
 *   member    -> courses and their own orders
 *
 * The rank is written at sign-in from the member's Discord roles, so removing
 * someone's Discord role removes their panel access on their next visit.
 */
const RANK_ORDER = { member: 0, designer: 1, staff: 2, executive: 3 };

const EXEC_ROLES = [
  'executive', 'co-executive', 'assistant executive', 'executive board', 'owner', 'founder',
  'management', 'senior manager', 'manager',
];
const STAFF_ROLES = [
  'team lead', 'recognized staff', 'verdant staff', 'high rank',
  'oversight team', 'senior oversight', 'oversight', 'quality assurance',
  'senior support', 'support agent', 'trial agent', 'support specialist',
  'support', 'junior support', 'support intern', 'client relations',
  'supervisor', 'staff team', 'staff of the month', 'on leave', 'reduced activity',
  'leave of absence', 'staff suspension', 'under investigation',
  'head of livery', 'head of graphics', 'head of clothing', 'head of els',
  'head of discord sevices', 'head of discord services', 'head of photography',
];
const DESIGNER_ROLES = [
  'creative team', 'veteran designer', 'lead designer', 'senior designer', 'designer', 'junior designer',
  'intern', 'design intern', 'discord designer', 'graphic designer', 'livery designer', 'uniform designer',
  'gfx designer', 'logo designer', 'banner designer', 'web developer', 'bot developer',
  'photographer', 'package team', 'packer', 'clothing teacher', 'bot development teacher',
  'liveries', 'clothing', 'graphics', 'discord', 'els', 'photography',
];

function rankFromRoleNames(names) {
  const set = new Set(names.map(n => String(n).trim().toLowerCase()));
  if (EXEC_ROLES.some(r => set.has(r))) return 'executive';
  if (STAFF_ROLES.some(r => set.has(r))) return 'staff';
  if (DESIGNER_ROLES.some(r => set.has(r))) return 'designer';
  return 'member';
}

const rankOf = u => {
  if (!u) return 'member';
  const stored = String(u.rank || '');
  if (RANK_ORDER[stored] !== undefined) return stored;
  if (u.role === 'management' || u.is_staff === 1) return 'executive';
  if (u.role === 'designer') return 'designer';
  return 'member';
};

const isManagement = u => !!u && (rankOf(u) === 'executive' || STAFF_IDS.has(String(u.discord_id)));
const isStaff = u => !!u && (isManagement(u) || rankOf(u) === 'staff');
const isDesigner = u => !!u && (isStaff(u) || rankOf(u) === 'designer' || DESIGNER_IDS.has(String(u.discord_id)));

// rank granted by .env on sign-in: management beats designer beats member
const envRole = sid => managementIds().has(String(sid)) ? 'management' : (DESIGNER_IDS.has(String(sid)) ? 'designer' : null);

/* ---------- Discord role lookup (cached) ---------- */
let roleCache = { at: 0, rows: [] };
async function guildRoles() {
  if (Date.now() - roleCache.at < 10 * 60 * 1000 && roleCache.rows.length) return roleCache.rows;
  if (!D_GUILD || !DISCORD_TOKEN) return roleCache.rows;
  try {
    const res = await fetch(`https://discord.com/api/v10/guilds/${D_GUILD}/roles`, {
      headers: { authorization: `Bot ${DISCORD_TOKEN}` },
    });
    if (!res.ok) return roleCache.rows;
    roleCache = { at: Date.now(), rows: await res.json() };
  } catch (_) { /* keep the old cache */ }
  return roleCache.rows;
}

async function syncRankFromDiscord(user, accessToken, ip) {
  if (!user) return user;
  const sid = String(user.discord_id);
  let rank = 'member';
  let names = [];

  if (D_GUILD && accessToken) {
    try {
      const res = await fetch(`https://discord.com/api/users/@me/guilds/${D_GUILD}/member`, {
        headers: { authorization: `Bearer ${accessToken}` },
      });
      if (res.ok) {
        const member = await res.json();
        const ids = new Set(member.roles || []);
        const roles = await guildRoles();
        names = roles.filter(r => ids.has(r.id)).map(r => r.name);
        rank = rankFromRoleNames(names);
      }
    } catch (_) { /* fall through to the env grant */ }
  }

  if (managementIds().has(sid)) rank = 'executive';
  else if (DESIGNER_IDS.has(sid) && RANK_ORDER[rank] < RANK_ORDER.designer) rank = 'designer';

  q.run(`UPDATE users SET rank=?, discord_roles=?, last_ip=?, last_seen=datetime('now') WHERE discord_id=?`,
    rank, names.join(','), String(ip || ''), sid);
  return q.get('SELECT * FROM users WHERE discord_id=?', sid);
}

/* The bot token can read guild members, so the site can refresh a rank without
   asking the person to sign in again. Called at most every few minutes. */
async function syncRankFromBot(user, ip) {
  if (!user || !D_GUILD || !DISCORD_TOKEN) return user;
  const sid = String(user.discord_id);
  try {
    const res = await fetch(`https://discord.com/api/v10/guilds/${D_GUILD}/members/${sid}`, {
      headers: { authorization: `Bot ${DISCORD_TOKEN}` },
    });
    if (!res.ok) return user;
    const member = await res.json();
    const ids = new Set(member.roles || []);
    const roles = await guildRoles();
    const names = roles.filter(r => ids.has(r.id)).map(r => r.name);
    let rank = rankFromRoleNames(names);
    if (managementIds().has(sid)) rank = 'executive';
    else if (DESIGNER_IDS.has(sid) && RANK_ORDER[rank] < RANK_ORDER.designer) rank = 'designer';
    q.run(`UPDATE users SET rank=?, discord_roles=?, last_ip=?, last_seen=datetime('now'), rank_synced=datetime('now') WHERE discord_id=?`,
      rank, names.join(','), String(ip || ''), sid);
  } catch (_) { /* Discord down — keep the stored rank */ }
  return q.get('SELECT * FROM users WHERE discord_id=?', sid) || user;
}

async function maybeRefreshRank(user, ip) {
  if (!user) return user;
  const stale = q.get(
    `SELECT 1 stale FROM users WHERE discord_id=? AND (rank_synced IS NULL OR rank_synced='' OR (julianday('now')-julianday(rank_synced))*1440 > 3)`,
    String(user.discord_id));
  if (!stale) return user;
  return syncRankFromBot(user, ip);
}

const clientIp = req =>
  String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').trim();

function upsertUser({ id, username, avatar, verified = 0, role }) {
  const sid = String(id);
  let u = q.get('SELECT * FROM users WHERE discord_id=?', sid);
  if (!u) {
    q.run('INSERT INTO users(discord_id,username,avatar,is_verified,role) VALUES(?,?,?,?,?)',
      sid, username, avatar, verified, role || envRole(sid) || 'member');
    u = q.get('SELECT * FROM users WHERE discord_id=?', sid);
  } else {
    q.run('UPDATE users SET username=?, avatar=?, is_verified=CASE WHEN ?=1 THEN 1 ELSE is_verified END WHERE discord_id=?',
      username, avatar, verified, sid);
    u = q.get('SELECT * FROM users WHERE discord_id=?', sid);
  }
  const granted = envRole(sid);
  if (granted && u.role !== granted) q.run(`UPDATE users SET role=? WHERE discord_id=?`, granted, sid);
  if (granted === 'management' && u.is_staff !== 1) q.run(`UPDATE users SET is_staff=1 WHERE discord_id=?`, sid);
  return q.get('SELECT * FROM users WHERE discord_id=?', sid);
}
const RANK_LABEL = { member: 'Member', designer: 'Designer', staff: 'Staff', executive: 'Executive' };
const userOut = u => u && ({
  id: u.id, discord_id: u.discord_id, username: u.username, avatar: u.avatar,
  role: u.role || (u.is_staff ? 'management' : 'member'),
  rank: rankOf(u), rank_label: RANK_LABEL[rankOf(u)] || 'Member',
  is_management: isManagement(u) ? 1 : 0,
  is_staff: isStaff(u) ? 1 : 0,
  is_designer: isDesigner(u) ? 1 : 0,
  is_verified: u.is_verified ? 1 : 0, note: u.note,
  last_ip: u.last_ip || '', last_seen: u.last_seen || '',
});

/* ---------------- app ---------------- */
const app = express();
// Render terminates TLS in front of us. Without this Express sees plain HTTP,
// req.secure is false, and express-session silently refuses to issue the
// `secure` session cookie — which breaks Discord OAuth (lost `state`) and login.
app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));
app.use(session({
  name: 'verdant.sid', secret: SECRET, resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: BASE_URL.startsWith('https'), maxAge: 1000 * 60 * 60 * 24 * 30 },
}));

/* Inbound traffic tracker. Render's free plan spins the service down after 15
   minutes without inbound traffic, so the keep-alive below checks this before
   pinging our own URL. */
let lastInboundAt = Date.now();
app.use((req, res, next) => { lastInboundAt = Date.now(); next(); });

/* The session store lives in memory, so every restart signs everyone out.
   The signed-in id is mirrored into a signed cookie so a deploy does not
   throw people back to the sign-in screen. */
const UID_COOKIE = 'verdant.uid';
const COOKIE_OPTS = { httpOnly: true, sameSite: 'lax', secure: BASE_URL.startsWith('https'), maxAge: 1000 * 60 * 60 * 24 * 30, path: '/' };
const signUid = id => `${id}.${crypto.createHmac('sha256', SECRET).update(String(id)).digest('base64url').slice(0, 24)}`;
function uidFromCookie(req) {
  const raw = String(req.headers.cookie || '');
  const hit = raw.split(';').map(s => s.trim()).find(s => s.startsWith(UID_COOKIE + '='));
  if (!hit) return null;
  const value = decodeURIComponent(hit.slice(UID_COOKIE.length + 1));
  const cut = value.lastIndexOf('.');
  if (cut < 1) return null;
  const id = value.slice(0, cut);
  const sig = value.slice(cut + 1);
  const expected = crypto.createHmac('sha256', SECRET).update(id).digest('base64url').slice(0, 24);
  return sig === expected ? id : null;
}
const signedInId = req => req.session.uid || uidFromCookie(req) || null;
function signIn(req, res, id) {
  req.session.uid = String(id);
  res.cookie(UID_COOKIE, signUid(id), COOKIE_OPTS);
}

const requireAuth = (req, res, next) => {
  const id = signedInId(req);
  if (!id) return res.status(401).json({ error: 'Sign in with Discord first.' });
  req.user = q.get('SELECT * FROM users WHERE discord_id=?', String(id));
  if (!req.user) return res.status(401).json({ error: 'Account not found.' });
  maybeRefreshRank(req.user, clientIp(req))
    .then(user => { req.user = user; next(); })
    .catch(() => next());
};
const requireManagement = (req, res, next) => requireAuth(req, res, () => {
  if (!isManagement(req.user)) return res.status(403).json({ error: 'Executive access only.' });
  next();
});
/* Staff get the queue (unclaimed work) but not the management tools. */
const requireStaff = (req, res, next) => requireAuth(req, res, () => {
  if (!isStaff(req.user)) return res.status(403).json({ error: 'Staff access only.' });
  next();
});
const requireDesigner = (req, res, next) => requireAuth(req, res, () => {
  if (!isDesigner(req.user)) return res.status(403).json({ error: 'Designer or management access only.' });
  next();
});

/* ---------- auth ---------- */
app.get('/api/me', async (req, res) => {
  const id = signedInId(req);
  if (!id) return res.json({ user: null });
  let u = q.get('SELECT * FROM users WHERE discord_id=?', String(id));
  if (u) u = await maybeRefreshRank(u, clientIp(req));
  res.json({ user: u ? userOut(u) : null });
});

/* The state is signed instead of stored in the session: the free instance
   restarts often and the in-memory session store empties with it, which used
   to reject every login started before a restart. */
const STATE_TTL = 15 * 60 * 1000;
const signState = ts => crypto.createHmac('sha256', SECRET).update(String(ts)).digest('base64url').slice(0, 24);
function newState() {
  const ts = Date.now().toString(36);
  return `${ts}.${signState(ts)}`;
}
function stateValid(state) {
  if (typeof state !== 'string' || !state.includes('.')) return false;
  const [ts, sig] = state.split('.');
  if (!ts || !sig || sig !== signState(ts)) return false;
  const at = parseInt(ts, 36);
  return Number.isFinite(at) && Date.now() - at < STATE_TTL;
}

const authFail = (res, reason) => res.redirect('/?auth=failed' + (reason ? `&r=${encodeURIComponent(reason)}` : ''));

app.get('/api/auth/discord', (req, res) => {
  if (!D_CLIENT) return res.status(500).json({ error: 'Discord OAuth not configured. Paste DISCORD_CLIENT_ID / SECRET into .env' });
  res.set('Cache-Control', 'no-store');
  console.log(`[oauth] start from ${String(req.headers['user-agent'] || '').slice(0, 70)}`);
  const scope = ['identify', D_GUILD ? 'guilds.members.read' : ''].filter(Boolean).join(' ');
  res.redirect('https://discord.com/oauth2/authorize?' + new URLSearchParams({
    client_id: D_CLIENT, response_type: 'code', scope, redirect_uri: D_REDIRECT, state: newState(), prompt: 'consent',
  }).toString());
});

/* Discord rate-limits this host's region on the token endpoint, so the
   exchange is relayed through a service in a region Discord allows. The
   direct call stays as a fallback in case the relay is asleep. */
async function exchangeCode(code) {
  const bridge = env('OAUTH_BRIDGE_URL');
  if (bridge) {
    try {
      const r = await fetch(bridge, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-bridge-key': env('OAUTH_BRIDGE_KEY') },
        body: JSON.stringify({ code, redirect_uri: D_REDIRECT }),
        signal: AbortSignal.timeout(45000),
      });
      if (r.ok || r.status === 400) return r;
      console.error(`oauth bridge returned ${r.status}; trying Discord directly`);
    } catch (e) {
      console.error(`oauth bridge unreachable (${e.message}); trying Discord directly`);
    }
  }
  return fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: D_CLIENT, client_secret: D_SECRET, grant_type: 'authorization_code',
      code, redirect_uri: D_REDIRECT,
    }),
    signal: AbortSignal.timeout(20000),
  });
}

app.get('/api/auth/discord/callback', async (req, res) => {
  try {
    const { code, state, error: denied } = req.query;
    res.set('Cache-Control', 'no-store');
    console.log(`[oauth] callback code=${code ? 'yes' : 'no'} state=${state ? 'yes' : 'no'} error=${denied || 'none'}`);
    if (denied) {
      console.error(`oauth denied by user: ${denied}`);
      return res.redirect('/?auth=denied');
    }
    if (!code) {
      console.error('oauth callback without a code');
      return authFail(res, 'nocode');
    }
    if (!stateValid(state)) {
      console.error(`oauth state rejected (${typeof state === 'string' ? state.slice(0, 40) : 'missing'})`);
      return authFail(res, 'state');
    }
    const tokenRes = await exchangeCode(code);
    if (!tokenRes.ok) {
      const detail = await tokenRes.text().catch(() => '');
      console.error(`oauth token exchange failed ${tokenRes.status}: ${detail.slice(0, 300)}`);
      return authFail(res, `token${tokenRes.status}`);
    }
    const tok = await tokenRes.json();
    const me = await (await fetch('https://discord.com/api/users/@me', { headers: { authorization: `Bearer ${tok.access_token}` } })).json();
    if (!me.id) return authFail(res, 'user');
    let verified = 0;
    if (D_GUILD && D_VERIFIED_ROLE) {
      try {
        const mRes = await fetch(`https://discord.com/api/users/@me/guilds/${D_GUILD}/member`, { headers: { authorization: `Bearer ${tok.access_token}` } });
        if (mRes.ok) verified = ((await mRes.json()).roles || []).includes(D_VERIFIED_ROLE) ? 1 : 0;
      } catch (_) {}
    }
    const user = upsertUser({ id: me.id, username: me.global_name || me.username || me.id,
      avatar: me.avatar ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png?size=128` : '', verified });
    await syncRankFromDiscord(user, tok.access_token, clientIp(req));
    signIn(req, res, user.discord_id);
    res.redirect('/?auth=ok');
  } catch (e) { console.error('oauth error', e.message); authFail(res, 'crash'); }
});

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie(UID_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure: BASE_URL.startsWith('https') });
  req.session.destroy(() => res.json({ ok: true }));
});

app.post('/api/auth/dev', (req, res) => {
  if (!DEV_LOGIN) return res.status(403).json({ error: 'Dev login disabled.' });
  const { discord_id, username, role } = req.body || {};
  if (!discord_id) return res.status(400).json({ error: 'discord_id required' });
  // a dev login can never mint a rank — only .env can (managementIds / DESIGNER_IDS)
  const granted = envRole(discord_id);
  const requested = ['management', 'designer', 'member'].includes(role) ? role : 'member';
  const r = requested === 'member' ? 'member' : (granted || 'member');
  const u = upsertUser({ id: discord_id, username: username || `user_${discord_id}`, avatar: '', verified: 1, role: r });
  if (r === 'management') q.run(`UPDATE users SET is_staff=1 WHERE discord_id=?`, String(discord_id));
  signIn(req, res, u.discord_id);
  res.json({ user: userOut(q.get('SELECT * FROM users WHERE discord_id=?', String(discord_id))) });
});

/* ---------- public ---------- */
/* Cheap keep-alive target: no database access, no session, no rendering. */
app.get('/api/ping', (req, res) => res.type('text/plain').send('pong'));

/* Temporary: run the Discord token exchange from the host to test egress. */
app.get('/api/diag/oauth', async (req, res) => {
  if (!env('DIAG_KEY') || String(req.query.key || '') !== env('DIAG_KEY')) return res.status(404).end();
  try {
    const r = await exchangeCode('diag-probe');
    res.json({
      via: env('OAUTH_BRIDGE_URL') ? 'bridge' : 'direct',
      status: r.status,
      body: (await r.text()).slice(0, 300),
      stateOk: stateValid(newState()),
      stateRejectsForgery: !stateValid('forged.sig'),
      verifiedRole: D_VERIFIED_ROLE || '(unset)',
      guild: D_GUILD || '(unset)',
    });
  } catch (e) {
    res.json({ error: e.message });
  }
});
app.get('/api/settings', (req, res) => res.json(publicSettings()));

/*
 * The order queue is the single source of truth for "are we backed up?".
 * An order is unclaimed while it is pending/paid and nobody has taken it.
 * Five or more unclaimed orders automatically turn every open service into
 * "delayed" on the public site, so customers see the slowdown before ordering.
 */
function queueStats() {
  const row = q.get(`
    SELECT
      SUM(CASE WHEN status IN ('pending','paid') AND COALESCE(claimed_by,'')='' THEN 1 ELSE 0 END) AS unclaimed,
      SUM(CASE WHEN COALESCE(claimed_by,'')<>'' AND status NOT IN ('delivered','cancelled') THEN 1 ELSE 0 END) AS claimed,
      SUM(CASE WHEN status='in_progress' THEN 1 ELSE 0 END) AS in_progress,
      COUNT(*) AS total
    FROM orders`);
  const unclaimed = Number(row.unclaimed || 0);
  return {
    unclaimed, claimed: Number(row.claimed || 0), in_progress: Number(row.in_progress || 0),
    total: Number(row.total || 0), threshold: ORDER_QUEUE_LIMIT,
    delayed: unclaimed >= ORDER_QUEUE_LIMIT,
  };
}
function serviceRows() {
  const queue = queueStats();
  return q.all('SELECT * FROM services ORDER BY sort ASC, id ASC').map(s => ({
    ...s,
    manual_status: s.status,
    auto_delayed: queue.delayed && s.status === 'open' ? 1 : 0,
    status: queue.delayed && s.status === 'open' ? 'delayed' : s.status,
  }));
}

app.get('/api/health', (req, res) => res.json({ ok: true, uptime: Math.round(process.uptime()), ts: Date.now() }));

/*
 * Read-only Discord reachability probe. A 429 here means Discord has blocked
 * the bot's token, which makes every interaction time out at Discord's side.
 * The result is cached so polling this endpoint does not add rate-limit load.
 */
let discordProbe = { at: 0, status: 0, message: '', retryAfter: null };
app.get('/api/diag/discord', async (req, res) => {
  if (Date.now() - discordProbe.at < 60_000) return res.json(discordProbe);
  const token = (process.env.DISCORD_TOKEN || '').trim();
  if (!token) return res.json({ status: 0, message: 'no token', at: Date.now() });
  try {
    const probe = await fetch('https://discord.com/api/v10/gateway/bot', {
      headers: { Authorization: `Bot ${token}` },
      signal: AbortSignal.timeout(15000),
    });
    const body = await probe.json().catch(() => ({}));
    discordProbe = {
      at: Date.now(),
      status: probe.status,
      message: body.message || '',
      retryAfter: probe.headers.get('retry-after'),
    };
  } catch (error) {
    discordProbe = { at: Date.now(), status: -1, message: error.message, retryAfter: null };
  }
  res.json(discordProbe);
});

/*
 * Live bot state, including whether interactions are actually arriving. A
 * gateway that is connected but silent still shows the bot as online, and the
 * symptom is exactly "the application did not respond".
 */
app.get('/api/diag/bot', (req, res) => {
  try {
    res.json(require('./bot').snapshot());
  } catch (error) {
    res.json({ error: error.message });
  }
});
app.get('/api/courses', (req, res) => res.json({ courses: q.all('SELECT * FROM courses ORDER BY sort ASC, id ASC').map(courseOut) }));
app.get('/api/services', (req, res) => res.json({ rows: serviceRows(), queue: queueStats() }));
app.get('/api/queue', (req, res) => res.json(queueStats()));

/* ---------- reviews + student showcase ---------- */
app.get('/api/reviews', (req, res) => {
  res.json({ rows: q.all(`SELECT * FROM reviews WHERE status='approved' ORDER BY sort ASC, id ASC`).map(r => ({ ...r, rating: Number(r.rating) })) });
});
app.get('/api/showcase', (req, res) => {
  res.json({ rows: q.all(`SELECT * FROM showcase WHERE status='approved' ORDER BY sort ASC, id ASC`) });
});
app.get('/api/staff/reviews', requireManagement, (req, res) => {
  res.json({ rows: q.all('SELECT * FROM reviews ORDER BY sort ASC, id ASC') });
});
app.post('/api/staff/reviews', requireManagement, (req, res) => {
  const b = req.body || {};
  if (!String(b.name || '').trim()) return res.status(400).json({ error: 'Name required.' });
  q.run('INSERT INTO reviews(course_id,name,handle,rating,body,date,status,sort) VALUES(?,?,?,?,?,?,?,?)',
    Number(b.course_id) || 0, String(b.name).trim(), String(b.handle || ''), Math.min(5, Math.max(1, Number(b.rating) || 5)),
    String(b.body || ''), String(b.date || ''), b.status === 'hidden' ? 'hidden' : 'approved', Number(b.sort) || 0);
  res.json({ ok: true });
});
app.delete('/api/staff/reviews/:id', requireManagement, (req, res) => {
  q.run('DELETE FROM reviews WHERE id=?', Number(req.params.id));
  res.json({ ok: true });
});
app.get('/api/staff/showcase', requireManagement, (req, res) => {
  res.json({ rows: q.all('SELECT * FROM showcase ORDER BY sort ASC, id ASC') });
});
app.post('/api/staff/showcase', requireManagement, (req, res) => {
  const b = req.body || {};
  if (!String(b.title || '').trim()) return res.status(400).json({ error: 'Title required.' });
  const img = String(b.image || '');
  if (img && !/^(https?:\/\/|\/assets\/|data:image\/)/i.test(img)) return res.status(400).json({ error: 'Image must be an http(s) link or an uploaded file.' });
  q.run('INSERT INTO showcase(title,author,category,image,tags,status,sort) VALUES(?,?,?,?,?,?,?)',
    String(b.title).trim(), String(b.author || ''), String(b.category || ''), img,
    String(b.tags || ''), b.status === 'hidden' ? 'hidden' : 'approved', Number(b.sort) || 0);
  res.json({ ok: true });
});
app.delete('/api/staff/showcase/:id', requireManagement, (req, res) => {
  q.run('DELETE FROM showcase WHERE id=?', Number(req.params.id));
  res.json({ ok: true });
});

app.get('/api/portfolios', (req, res) => res.json({
  items: q.all(`SELECT * FROM portfolio WHERE status='approved' ORDER BY display_no ASC, id DESC`).map(portfolioOut),
}));
app.get('/api/portfolio/:slug', (req, res) => {
  const row = q.get(`SELECT * FROM portfolio WHERE slug=? AND status='approved'`, String(req.params.slug));
  if (!row) return res.status(404).json({ error: 'Not found.' });
  res.json({ item: portfolioOut(row) });
});

app.get('/api/me/courses', requireAuth, (req, res) => {
  res.json({ access: q.all(`
    SELECT c.id, c.slug, c.title, c.cover, a.status, a.created_at,
      (SELECT COUNT(*) FROM lessons l WHERE l.course_id=c.id) AS lesson_count
    FROM access a JOIN courses c ON c.id=a.course_id
    WHERE a.discord_id=? ORDER BY a.id DESC`, String(req.user.discord_id)) });
});

/* Lessons for one course — approved students only (management always allowed). */
app.get('/api/courses/:slug/lessons', requireAuth, (req, res) => {
  const c = q.get('SELECT * FROM courses WHERE slug=?', String(req.params.slug));
  if (!c) return res.status(404).json({ error: 'Course not found.' });
  const approved = q.get(
    `SELECT id FROM access WHERE discord_id=? AND course_id=? AND status='approved'`,
    String(req.user.discord_id), c.id);
  if (!approved && !isManagement(req.user)) return res.status(403).json({ error: 'You do not have access to this course yet.' });
  res.json({
    course: courseOut(c),
    lessons: q.all('SELECT * FROM lessons WHERE course_id=? ORDER BY sort ASC, id ASC', c.id).map(lessonOut)
  });
});

app.post('/api/access', requireAuth, (req, res) => {
  const { slug, code } = req.body || {};
  const c = q.get('SELECT * FROM courses WHERE slug=?', String(slug || ''));
  if (!c) return res.status(404).json({ error: 'Course not found.' });
  const already = q.get('SELECT * FROM access WHERE discord_id=? AND course_id=?', String(req.user.discord_id), c.id);
  if (already && already.status === 'approved') return res.status(409).json({ error: 'You already have access to this course.' });
  if (already && already.status === 'pending') return res.status(409).json({ error: 'Your request is already pending review.' });
  if (already) q.run(`UPDATE access SET status='pending', code=?, created_at=datetime('now') WHERE id=?`, String(code || ''), already.id);
  else q.run('INSERT INTO access(discord_id,course_id,code) VALUES(?,?,?)', String(req.user.discord_id), c.id, String(code || ''));
  res.json({ ok: true, message: 'Request sent — staff will review it shortly.' });
});

/* ---------- designer: submit portfolio for approval ---------- */
app.post('/api/portfolio/submit', requireDesigner, async (req, res) => {
  const { title, category, fields, tags, image, gallery } = req.body || {};
  if (!title || !title.trim()) return res.status(400).json({ error: 'Designer name is required.' });
  let url = image || '';
  if (image && /^data:image\//.test(image)) {
    const saved = saveDataImage(image);
    if (!saved) return res.status(400).json({ error: 'Invalid image.' });
    url = saved;
  }
  const shots = saveGallery(gallery);
  const base = slugify(title) || 'piece';
  let slug = base, n = 1;
  while (q.get('SELECT id FROM portfolio WHERE slug=?', slug)) slug = `${base}-${++n}`;
  const nextNo = (q.get('SELECT MAX(display_no) n FROM portfolio').n || 0) + 1;
  q.run(`INSERT INTO portfolio(title,category,image,tags,slug,status,discord_id,avatar,fields,display_no,gallery)
         VALUES(?,?,?,?,?,'pending',?,?,?,?,?)`,
    title.trim(), category || 'Other', url, tags || '', slug,
    String(req.user.discord_id), req.user.avatar || '', fields || '', nextNo, JSON.stringify(shots));
  res.json({ ok: true, slug, message: 'Submitted — management will review it.' });
});

function saveDataImage(dataUrl) {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 12 * 1024 * 1024) return null;
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const file = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
  return `/uploads/${file}`;
}

/* Extra gallery shots: uploaded URLs, external https images, or inline data. */
function saveGallery(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list.slice(0, 9)) {
    const s = String(raw || '').trim();
    if (!s) continue;
    if (/^data:image\//.test(s)) { const saved = saveDataImage(s); if (saved) out.push(saved); }
    else if (/^\/uploads\/[\w.-]+$/.test(s) || /^https?:\/\//i.test(s)) out.push(s);
  }
  return out;
}

/* ---------- management ---------- */
app.get('/api/staff/overview', requireStaff, (req, res) => {
  const count = t => q.get(`SELECT COUNT(*) n FROM ${t}`).n;
  const exec = isManagement(req.user);
  res.json({
    rank: rankOf(req.user),
    exec,
    queue: queueStats(),
    pending: q.get(`SELECT COUNT(*) n FROM access WHERE status='pending'`).n,
    approved: q.get(`SELECT COUNT(*) n FROM access WHERE status='approved'`).n,
    pfPending: q.get(`SELECT COUNT(*) n FROM portfolio WHERE status='pending'`).n,
    orders: count('orders'), users: count('users'), courses: count('courses'),
    portfolio: count('portfolio'), services: count('services'),
    settings: publicSettings(), role: userOut(req.user).role,
  });
});

/* Staff landing queue: everything unclaimed plus what this person is holding. */
app.get('/api/staff/queue', requireStaff, (req, res) => {
  const sid = String(req.user.discord_id);
  const base = `SELECT o.*, COALESCE(u.username, o.discord_id) username, u.avatar
    FROM orders o LEFT JOIN users u ON u.discord_id=o.discord_id`;
  res.json({
    queue: queueStats(),
    unclaimed: q.all(`${base} WHERE o.status IN ('pending','paid') AND COALESCE(o.claimed_by,'')='' ORDER BY o.id ASC`),
    mine: q.all(`${base} WHERE o.claimed_by=? AND o.status NOT IN ('delivered','cancelled') ORDER BY o.id ASC`, sid),
    recent: q.all(`${base} WHERE o.status IN ('delivered','cancelled') ORDER BY o.id DESC LIMIT 8`),
  });
});

app.get('/api/staff/access', requireManagement, (req, res) => {
  res.json({ rows: q.all(`
    SELECT a.*, c.title course_title, c.slug course_slug, u.username, u.avatar
    FROM access a JOIN courses c ON c.id=a.course_id
    LEFT JOIN users u ON u.discord_id=a.discord_id
    WHERE a.status=? ORDER BY a.id DESC`, req.query.status || 'pending') });
});

app.post('/api/staff/access/:id/:action', requireManagement, (req, res) => {
  const row = q.get('SELECT * FROM access WHERE id=?', Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Request not found.' });
  const status = req.params.action === 'approve' ? 'approved' : req.params.action === 'revoke' ? 'revoked' : null;
  if (!status) return res.status(400).json({ error: 'Unknown action.' });
  q.run(`UPDATE access SET status=?, decided_by=?, decided_at=datetime('now') WHERE id=?`,
    status, String(req.user.username || req.user.discord_id), Number(req.params.id));
  res.json({ ok: true, status });
});

/* portfolio approval (management) */
app.get('/api/staff/portfolio', requireManagement, (req, res) => {
  const status = req.query.status || 'pending';
  res.json({ rows: q.all('SELECT * FROM portfolio WHERE status=? ORDER BY id DESC', status).map(portfolioOut) });
});
app.post('/api/staff/portfolio/:id/:action', requireManagement, (req, res) => {
  const row = q.get('SELECT * FROM portfolio WHERE id=?', Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Not found.' });
  const a = req.params.action;
  if (a === 'approve') q.run(`UPDATE portfolio SET status='approved' WHERE id=?`, Number(req.params.id));
  else if (a === 'reject') q.run(`UPDATE portfolio SET status='rejected' WHERE id=?`, Number(req.params.id));
  else if (a === 'feature') q.run(`UPDATE portfolio SET status='approved', display_no=0 WHERE id=?`, Number(req.params.id));
  else return res.status(400).json({ error: 'Unknown action.' });
  res.json({ ok: true });
});
/* management can also create directly */
app.post('/api/staff/portfolio', requireManagement, (req, res) => {
  const { title, category, image, tags, fields, gallery } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Designer name required.' });
  const url = image && /^data:image\//.test(image) ? (saveDataImage(image) || '') : (image || '');
  const shots = saveGallery(gallery);
  const base = slugify(title) || 'piece';
  let slug = base, n = 1;
  while (q.get('SELECT id FROM portfolio WHERE slug=?', slug)) slug = `${base}-${++n}`;
  const nextNo = (q.get('SELECT MAX(display_no) n FROM portfolio').n || 0) + 1;
  q.run(`INSERT INTO portfolio(title,category,image,tags,slug,status,discord_id,avatar,fields,display_no,gallery)
         VALUES(?,?,?,?,?,'approved',?,?,?,?,?)`,
    title, category || 'Other', url, tags || '', slug, String(req.user.discord_id), req.user.avatar || '', fields || '', nextNo, JSON.stringify(shots));
  res.json({ ok: true, slug, id: q.get('SELECT last_insert_rowid() id').id, gallery: shots });
});
app.patch('/api/staff/portfolio/:id', requireManagement, (req, res) => {
  const row = q.get('SELECT * FROM portfolio WHERE id=?', Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Not found.' });
  const b = req.body || {};
  const shots = b.gallery !== undefined ? JSON.stringify(saveGallery(b.gallery)) : null;
  q.run(`UPDATE portfolio SET title=COALESCE(?,title), category=COALESCE(?,category), image=COALESCE(?,image),
         tags=COALESCE(?,tags), fields=COALESCE(?,fields), display_no=COALESCE(?,display_no),
         gallery=COALESCE(?,gallery) WHERE id=?`,
    b.title ?? null, b.category ?? null, b.image ?? null, b.tags ?? null, b.fields ?? null, b.display_no ?? null,
    shots, Number(req.params.id));
  res.json({ ok: true, row: portfolioOut(q.get('SELECT * FROM portfolio WHERE id=?', Number(req.params.id))) });
});
app.delete('/api/staff/portfolio/:id', requireManagement, (req, res) => {
  q.run('DELETE FROM portfolio WHERE id=?', Number(req.params.id));
  res.json({ ok: true });
});

/* designer: manage own submissions */
app.get('/api/me/portfolio', requireDesigner, (req, res) => {
  res.json({ rows: q.all('SELECT * FROM portfolio WHERE discord_id=? ORDER BY id DESC', String(req.user.discord_id)).map(portfolioOut) });
});
app.delete('/api/me/portfolio/:id', requireAuth, (req, res) => {
  const row = q.get('SELECT * FROM portfolio WHERE id=?', Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Not found.' });
  if (row.discord_id !== String(req.user.discord_id) && !isManagement(req.user))
    return res.status(403).json({ error: 'Not your submission.' });
  q.run('DELETE FROM portfolio WHERE id=?', Number(req.params.id));
  res.json({ ok: true });
});

/* ---------- order status (services) ---------- */
app.post('/api/staff/services', requireManagement, (req, res) => {
  const { name, status, href } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Name required.' });
  const sort = (q.get('SELECT MAX(sort) n FROM services').n ?? -1) + 1;
  q.run('INSERT INTO services(name,status,href,sort) VALUES(?,?,?,?)',
    String(name), ['open', 'delayed', 'closed'].includes(status) ? status : 'open', String(href || ''), sort);
  res.json({ ok: true, id: q.get('SELECT last_insert_rowid() id').id });
});
app.patch('/api/staff/services/:id', requireManagement, (req, res) => {
  const row = q.get('SELECT * FROM services WHERE id=?', Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Not found.' });
  const b = req.body || {};
  if (b.status && !['open', 'delayed', 'closed'].includes(b.status)) return res.status(400).json({ error: 'Bad status.' });
  q.run('UPDATE services SET name=COALESCE(?,name), status=COALESCE(?,status), href=COALESCE(?,href), sort=COALESCE(?,sort) WHERE id=?',
    b.name ?? null, b.status ?? null, b.href ?? null, b.sort ?? null, Number(req.params.id));
  res.json({ ok: true, row: q.get('SELECT * FROM services WHERE id=?', Number(req.params.id)) });
});
app.delete('/api/staff/services/:id', requireManagement, (req, res) => {
  q.run('DELETE FROM services WHERE id=?', Number(req.params.id));
  res.json({ ok: true });
});

/* ---------- orders ----------
   Executives see and edit everything. Staff see the whole queue (so they know
   what is unclaimed), but can only change an order once they claim it. */
app.get('/api/staff/orders', requireStaff, (req, res) => {
  res.json({
    queue: queueStats(),
    rows: q.all(`SELECT o.*, COALESCE(u.username, o.discord_id) username, u.avatar
      FROM orders o LEFT JOIN users u ON u.discord_id=o.discord_id
      ORDER BY o.id DESC`),
  });
});

app.post('/api/staff/orders/:id/claim', requireStaff, (req, res) => {
  const id = Number(req.params.id);
  const row = q.get('SELECT * FROM orders WHERE id=?', id);
  if (!row) return res.status(404).json({ error: 'Order not found.' });
  if (['delivered', 'cancelled'].includes(row.status)) return res.status(409).json({ error: 'That order is already closed.' });
  const sid = String(req.user.discord_id);
  if (row.claimed_by && row.claimed_by !== sid && !isManagement(req.user))
    return res.status(409).json({ error: 'Someone else already claimed this order.' });
  q.run(`UPDATE orders SET claimed_by=?, claimed_at=datetime('now'), updated_at=datetime('now') WHERE id=?`, sid, id);
  res.json({ ok: true, row: q.get('SELECT * FROM orders WHERE id=?', id), queue: queueStats() });
});

app.post('/api/staff/orders/:id/release', requireStaff, (req, res) => {
  const id = Number(req.params.id);
  const row = q.get('SELECT * FROM orders WHERE id=?', id);
  if (!row) return res.status(404).json({ error: 'Order not found.' });
  if (row.claimed_by !== String(req.user.discord_id) && !isManagement(req.user))
    return res.status(403).json({ error: 'That order is not yours.' });
  q.run(`UPDATE orders SET claimed_by='', claimed_at='',
    status=CASE WHEN status='in_progress' THEN 'paid' ELSE status END,
    updated_at=datetime('now') WHERE id=?`, id);
  res.json({ ok: true, row: q.get('SELECT * FROM orders WHERE id=?', id), queue: queueStats() });
});

app.patch('/api/staff/orders/:id', requireStaff, (req, res) => {
  const { status, note } = req.body || {};
  const allowed = ['pending', 'paid', 'in_progress', 'delivered', 'cancelled'];
  if (status && !allowed.includes(status)) return res.status(400).json({ error: 'Bad status.' });
  const row = q.get('SELECT * FROM orders WHERE id=?', Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Order not found.' });
  if (!isManagement(req.user) && row.claimed_by !== String(req.user.discord_id))
    return res.status(403).json({ error: 'Claim this order before updating it.' });
  q.run(`UPDATE orders SET status=COALESCE(?,status), note=COALESCE(?,note), updated_at=datetime('now') WHERE id=?`,
    status || null, note ?? null, Number(req.params.id));
  res.json({ ok: true, row: q.get('SELECT * FROM orders WHERE id=?', Number(req.params.id)), queue: queueStats() });
});

app.post('/api/staff/orders', requireManagement, (req, res) => {
  const { discord_id, item, amount, currency, note } = req.body || {};
  if (!discord_id || !item) return res.status(400).json({ error: 'discord_id and item required.' });
  const ref = 'VD-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  q.run('INSERT INTO orders(ref,discord_id,item,amount,currency,note) VALUES(?,?,?,?,?,?)',
    ref, String(discord_id), String(item), Number(amount) || 0, currency || 'R$', String(note || ''));
  res.json({ ok: true, ref });
});

/* ---------- bot bridge ----------
   The Python bot calls these with `x-bot-key: BOT_API_KEY` so Discord tickets
   and the website queue stay in sync. Disabled unless BOT_API_KEY is set. */
function requireBot(req, res, next) {
  if (!BOT_KEY) return res.status(503).json({ error: 'Bot bridge disabled — set BOT_API_KEY.' });
  if (String(req.headers['x-bot-key'] || '') !== BOT_KEY) return res.status(401).json({ error: 'Bad bot key.' });
  next();
}
app.get('/api/bot/queue', requireBot, (req, res) => res.json({ queue: queueStats(), services: serviceRows() }));
app.post('/api/bot/orders', requireBot, (req, res) => {
  const b = req.body || {};
  if (!b.discord_id || !b.item) return res.status(400).json({ error: 'discord_id and item required.' });
  const ref = b.ref || ('VD-' + crypto.randomBytes(3).toString('hex').toUpperCase());
  const exists = q.get('SELECT id FROM orders WHERE ref=?', String(ref));
  if (exists) return res.json({ ok: true, ref, id: exists.id, duplicate: true });
  q.run(`INSERT INTO orders(ref,discord_id,item,amount,currency,note,status,source,claimed_by,claimed_at)
         VALUES(?,?,?,?,?,?,?,?,?,?)`,
    String(ref), String(b.discord_id), String(b.item), Number(b.amount) || 0, b.currency || 'R$',
    String(b.note || ''), ['pending', 'paid', 'in_progress', 'delivered', 'cancelled'].includes(b.status) ? b.status : 'pending',
    String(b.source || 'discord'), String(b.claimed_by || ''), String(b.claimed_at || ''));
  res.json({ ok: true, ref, id: q.get('SELECT last_insert_rowid() id').id, queue: queueStats() });
});
app.patch('/api/bot/orders/:id', requireBot, (req, res) => {
  const b = req.body || {};
  const row = q.get('SELECT * FROM orders WHERE id=?', Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Order not found.' });
  if (b.status && !['pending', 'paid', 'in_progress', 'delivered', 'cancelled'].includes(b.status))
    return res.status(400).json({ error: 'Bad status.' });
  q.run(`UPDATE orders SET status=COALESCE(?,status), note=COALESCE(?,note),
    claimed_by=COALESCE(?,claimed_by), claimed_at=COALESCE(?,claimed_at), updated_at=datetime('now') WHERE id=?`,
    b.status ?? null, b.note ?? null, b.claimed_by ?? null, b.claimed_at ?? null, Number(req.params.id));
  res.json({ ok: true, row: q.get('SELECT * FROM orders WHERE id=?', Number(req.params.id)), queue: queueStats() });
});

/* ---------- courses ---------- */
app.post('/api/staff/courses', requireManagement, (req, res) => {
  const { slug, title, blurb, price, price_was, badge, status, cover, sort } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Title required.' });
  const s = slugify(slug || title);
  try {
    q.run('INSERT INTO courses(slug,title,blurb,price,price_was,badge,status,cover,sort) VALUES(?,?,?,?,?,?,?,?,?)',
      s, String(title), String(blurb || ''), Number(price) || 0, Number(price_was) || 0,
      String(badge || ''), status || 'live', String(cover || ''), Number(sort) || 0);
  } catch (e) { return res.status(409).json({ error: 'That slug already exists.' }); }
  res.json({ ok: true, slug: s });
});
app.patch('/api/staff/courses/:id', requireManagement, (req, res) => {
  if (!q.get('SELECT id FROM courses WHERE id=?', Number(req.params.id))) return res.status(404).json({ error: 'Course not found.' });
  const b = req.body || {};
  q.run(`UPDATE courses SET title=COALESCE(?,title), blurb=COALESCE(?,blurb), price=COALESCE(?,price),
    price_was=COALESCE(?,price_was), badge=COALESCE(?,badge), status=COALESCE(?,status),
    cover=COALESCE(?,cover), sort=COALESCE(?,sort) WHERE id=?`,
    b.title ?? null, b.blurb ?? null, b.price ?? null, b.price_was ?? null,
    b.badge ?? null, b.status ?? null, b.cover ?? null, b.sort ?? null, Number(req.params.id));
  res.json({ ok: true, row: q.get('SELECT * FROM courses WHERE id=?', Number(req.params.id)) });
});
app.delete('/api/staff/courses/:id', requireManagement, (req, res) => {
  const id = Number(req.params.id);
  q.all('SELECT * FROM lessons WHERE course_id=?', id).forEach(l => {
    if (l.video_path) fs.unlink(path.join(VIDEO_DIR, l.video_path), () => {});
    q.all('SELECT * FROM lesson_assets WHERE lesson_id=?', l.id)
      .forEach(a => fs.unlink(path.join(ASSET_DIR, a.file), () => {}));
    q.run('DELETE FROM lesson_assets WHERE lesson_id=?', l.id);
    q.run('DELETE FROM lesson_views WHERE lesson_id=?', l.id);
    q.run('DELETE FROM video_tokens WHERE lesson_id=?', l.id);
  });
  q.run('DELETE FROM lessons WHERE course_id=?', id);
  q.run('DELETE FROM courses WHERE id=?', id);
  res.json({ ok: true });
});

/* ---------- course lessons (secure video) ----------
   Videos are uploaded into private/videos and are never exposed by express.static.
   Playback goes through a short-lived, IP-bound token so a copied URL stops
   working the moment it leaves the browser it was issued to. */
function safeVideoUrl(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  try {
    const url = new URL(s);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.href;
  } catch { return ''; }
}
const lessonOut = l => ({
  id: l.id, course_id: Number(l.course_id), title: l.title, description: l.description || '',
  video_url: l.video_url || '', duration: l.duration || '', sort: Number(l.sort) || 0,
  has_video: l.video_path ? 1 : 0, mime: l.mime || '', size: Number(l.size) || 0,
  created_at: l.created_at,
});

function canWatch(user, courseId) {
  if (!user) return false;
  if (isManagement(user)) return true;
  return !!q.get(`SELECT id FROM access WHERE discord_id=? AND course_id=? AND status='approved'`,
    String(user.discord_id), Number(courseId));
}

app.get('/api/staff/lessons', requireManagement, (req, res) => {
  const cid = Number(req.query.course_id) || 0;
  res.json({ rows: q.all('SELECT * FROM lessons WHERE course_id=? ORDER BY sort ASC, id ASC', cid).map(lessonOut) });
});
app.post('/api/staff/lessons', requireManagement, (req, res) => {
  const b = req.body || {};
  const cid = Number(b.course_id) || 0;
  if (!q.get('SELECT id FROM courses WHERE id=?', cid)) return res.status(400).json({ error: 'Course not found.' });
  if (!String(b.title || '').trim()) return res.status(400).json({ error: 'Lesson title required.' });
  if (b.video_url && !safeVideoUrl(b.video_url)) return res.status(400).json({ error: 'Video URL must be an http(s) link.' });
  q.run('INSERT INTO lessons(course_id,title,description,video_url,duration,sort) VALUES(?,?,?,?,?,?)',
    cid, String(b.title).trim(), String(b.description || ''), safeVideoUrl(b.video_url),
    String(b.duration || ''), Number(b.sort) || 0);
  res.json({ ok: true, row: lessonOut(q.get('SELECT * FROM lessons ORDER BY id DESC LIMIT 1')) });
});
app.patch('/api/staff/lessons/:id', requireManagement, (req, res) => {
  const id = Number(req.params.id);
  if (!q.get('SELECT id FROM lessons WHERE id=?', id)) return res.status(404).json({ error: 'Lesson not found.' });
  const b = req.body || {};
  if (b.video_url !== undefined && b.video_url && !safeVideoUrl(b.video_url)) return res.status(400).json({ error: 'Video URL must be an http(s) link.' });
  q.run(`UPDATE lessons SET title=COALESCE(?,title), description=COALESCE(?,description),
    video_url=COALESCE(?,video_url), duration=COALESCE(?,duration), sort=COALESCE(?,sort) WHERE id=?`,
    b.title ?? null, b.description ?? null, b.video_url === undefined ? null : safeVideoUrl(b.video_url),
    b.duration ?? null, b.sort ?? null, id);
  res.json({ ok: true, row: lessonOut(q.get('SELECT * FROM lessons WHERE id=?', id)) });
});
app.delete('/api/staff/lessons/:id', requireManagement, (req, res) => {
  const id = Number(req.params.id);
  const lesson = q.get('SELECT * FROM lessons WHERE id=?', id);
  if (lesson) {
    if (lesson.video_path) fs.unlink(path.join(VIDEO_DIR, lesson.video_path), () => {});
    q.all('SELECT * FROM lesson_assets WHERE lesson_id=?', id).forEach(a => fs.unlink(path.join(ASSET_DIR, a.file), () => {}));
    q.run('DELETE FROM lesson_assets WHERE lesson_id=?', id);
    q.run('DELETE FROM lesson_views WHERE lesson_id=?', id);
    q.run('DELETE FROM video_tokens WHERE lesson_id=?', id);
  }
  q.run('DELETE FROM lessons WHERE id=?', id);
  res.json({ ok: true });
});

const VIDEO_MIME = {
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  'video/x-matroska': 'mkv', 'video/ogg': 'ogv', 'video/x-msvideo': 'avi',
};

/* Raw upload: the browser sends the File as the request body. Nothing is parsed
   into memory — bytes stream straight to disk, with a hard size ceiling. */
app.post('/api/staff/lessons/:id/video', requireManagement, (req, res) => {
  const id = Number(req.params.id);
  const lesson = q.get('SELECT * FROM lessons WHERE id=?', id);
  if (!lesson) return res.status(404).json({ error: 'Lesson not found.' });

  const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const ext = VIDEO_MIME[mime];
  if (!ext) return res.status(415).json({ error: 'Upload an mp4, webm, mov, mkv, ogv or avi video.' });
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > VIDEO_MAX_BYTES) return res.status(413).json({ error: `Video is larger than ${Math.round(VIDEO_MAX_BYTES / 1024 / 1024)} MB.` });

  const file = `${id}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.${ext}`;
  const finalPath = path.join(VIDEO_DIR, file);
  const tmpPath = path.join(VIDEO_DIR, `.${file}.part`);
  const out = fs.createWriteStream(tmpPath);
  let bytes = 0;
  let aborted = false;

  const fail = (code, message) => {
    if (aborted) return;
    aborted = true;
    try { out.destroy(); } catch (_) {}
    fs.unlink(tmpPath, () => {});
    if (!res.headersSent) res.status(code).json({ error: message });
  };

  req.on('data', chunk => {
    bytes += chunk.length;
    if (bytes > VIDEO_MAX_BYTES) {
      fail(413, `Video is larger than ${Math.round(VIDEO_MAX_BYTES / 1024 / 1024)} MB.`);
      req.destroy();
    }
  });
  req.on('aborted', () => fail(400, 'Upload aborted.'));
  out.on('error', () => fail(500, 'Could not save the video.'));
  req.pipe(out);

  out.on('finish', () => {
    if (aborted) return;
    if (!bytes) { fs.unlink(tmpPath, () => {}); return res.status(400).json({ error: 'Empty upload.' }); }
    try { fs.renameSync(tmpPath, finalPath); } catch (_) { return fail(500, 'Could not finalise the video.'); }
    if (lesson.video_path) fs.unlink(path.join(VIDEO_DIR, lesson.video_path), () => {});
    q.run('UPDATE lessons SET video_path=?, mime=?, size=? WHERE id=?', file, mime, bytes, id);
    res.json({ ok: true, has_video: 1, mime, size: bytes });
  });
});

/* Lesson attachments (project files, PSDs, presets, PDFs). */
app.get('/api/staff/lessons/:id/assets', requireManagement, (req, res) => {
  res.json({ rows: q.all('SELECT * FROM lesson_assets WHERE lesson_id=? ORDER BY id ASC', Number(req.params.id)) });
});
app.post('/api/staff/lessons/:id/assets', requireManagement, (req, res) => {
  const id = Number(req.params.id);
  if (!q.get('SELECT id FROM lessons WHERE id=?', id)) return res.status(404).json({ error: 'Lesson not found.' });
  const rawName = String(req.headers['x-file-name'] || 'asset.bin');
  const name = path.basename(decodeURIComponent(rawName)).replace(/[^\w.\- ()]/g, '_').slice(0, 120) || 'asset.bin';
  const mime = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  const MAX = 100 * 1024 * 1024;
  if (Number(req.headers['content-length'] || 0) > MAX) return res.status(413).json({ error: 'Asset is larger than 100 MB.' });

  const file = `${id}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}-${name}`;
  const finalPath = path.join(ASSET_DIR, file);
  const tmpPath = path.join(ASSET_DIR, `.${file}.part`);
  const out = fs.createWriteStream(tmpPath);
  let bytes = 0, aborted = false;
  const fail = (code, message) => {
    if (aborted) return;
    aborted = true;
    try { out.destroy(); } catch (_) {}
    fs.unlink(tmpPath, () => {});
    if (!res.headersSent) res.status(code).json({ error: message });
  };
  req.on('data', c => { bytes += c.length; if (bytes > MAX) { fail(413, 'Asset is larger than 100 MB.'); req.destroy(); } });
  req.on('aborted', () => fail(400, 'Upload aborted.'));
  out.on('error', () => fail(500, 'Could not save the asset.'));
  req.pipe(out);
  out.on('finish', () => {
    if (aborted) return;
    if (!bytes) { fs.unlink(tmpPath, () => {}); return res.status(400).json({ error: 'Empty upload.' }); }
    try { fs.renameSync(tmpPath, finalPath); } catch (_) { return fail(500, 'Could not finalise the asset.'); }
    q.run('INSERT INTO lesson_assets(lesson_id,name,file,mime,size) VALUES(?,?,?,?,?)', id, name, file, mime, bytes);
    res.json({ ok: true, row: q.get('SELECT * FROM lesson_assets ORDER BY id DESC LIMIT 1') });
  });
});
app.delete('/api/staff/assets/:id', requireManagement, (req, res) => {
  const row = q.get('SELECT * FROM lesson_assets WHERE id=?', Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Asset not found.' });
  fs.unlink(path.join(ASSET_DIR, row.file), () => {});
  q.run('DELETE FROM lesson_assets WHERE id=?', row.id);
  res.json({ ok: true });
});
app.get('/api/assets/:id', requireAuth, (req, res) => {
  const row = q.get('SELECT a.*, l.course_id FROM lesson_assets a JOIN lessons l ON l.id=a.lesson_id WHERE a.id=?', Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Asset not found.' });
  if (!canWatch(req.user, row.course_id)) return res.status(403).json({ error: 'No access to this course.' });
  const file = path.join(ASSET_DIR, row.file);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Asset file is missing.' });
  res.setHeader('Cache-Control', 'private, no-store');
  res.download(file, row.name);
});

/* Issue a playback token. Only approved students (or executives) get one. */
app.post('/api/courses/:slug/lessons/:id/token', requireAuth, (req, res) => {
  const c = q.get('SELECT * FROM courses WHERE slug=?', String(req.params.slug));
  if (!c) return res.status(404).json({ error: 'Course not found.' });
  if (!canWatch(req.user, c.id)) return res.status(403).json({ error: 'You do not have access to this course yet.' });
  const lesson = q.get('SELECT * FROM lessons WHERE id=? AND course_id=?', Number(req.params.id), c.id);
  if (!lesson) return res.status(404).json({ error: 'Lesson not found.' });
  if (!lesson.video_path) return res.status(400).json({ error: 'This lesson has no uploaded video yet.' });

  const ip = clientIp(req);
  const ua = String(req.headers['user-agent'] || '').slice(0, 250);
  q.run(`DELETE FROM video_tokens WHERE expires_at < ?`, Date.now());
  q.run(`INSERT INTO lesson_views(lesson_id,discord_id,ip,user_agent) VALUES(?,?,?,?)`,
    lesson.id, String(req.user.discord_id), ip, ua);
  const viewId = q.get('SELECT last_insert_rowid() id').id;
  const token = crypto.randomBytes(24).toString('hex');
  const expires = Date.now() + 6 * 60 * 60 * 1000;
  q.run(`INSERT INTO video_tokens(token,lesson_id,discord_id,view_id,ip,expires_at) VALUES(?,?,?,?,?,?)`,
    token, lesson.id, String(req.user.discord_id), viewId, ip, expires);

  res.json({
    token, expires_at: expires, stream: `/api/video/${lesson.id}?token=${token}`,
    watermark: {
      brand: 'Verdant Customs', username: req.user.username || req.user.discord_id,
      discord_id: String(req.user.discord_id), ip, at: new Date().toISOString(),
    },
  });
});

app.post('/api/video/:id/beat', requireAuth, (req, res) => {
  const { token, seconds } = req.body || {};
  const row = q.get('SELECT * FROM video_tokens WHERE token=? AND lesson_id=?', String(token || ''), Number(req.params.id));
  if (!row || row.discord_id !== String(req.user.discord_id) || row.expires_at < Date.now())
    return res.status(403).json({ error: 'Playback session expired.' });
  const secs = Math.max(0, Math.min(60 * 60 * 12, Number(seconds) || 0));
  q.run(`UPDATE lesson_views SET seconds=MAX(seconds,?), last_seen=datetime('now') WHERE id=?`, Math.round(secs), Number(row.view_id) || 0);
  res.json({ ok: true });
});

/* Range-aware stream. The URL is useless without the token + matching IP. */
app.get('/api/video/:id', (req, res) => {
  const id = Number(req.params.id);
  const token = String(req.query.token || '');
  const row = q.get('SELECT * FROM video_tokens WHERE token=? AND lesson_id=?', token, id);
  if (!row) return res.status(403).json({ error: 'Invalid or expired stream token.' });
  if (row.expires_at < Date.now()) {
    q.run('DELETE FROM video_tokens WHERE token=?', token);
    return res.status(403).json({ error: 'Stream token expired — reopen the lesson.' });
  }
  if (row.ip && clientIp(req) !== row.ip)
    return res.status(403).json({ error: 'This stream is bound to another network.' });

  const lesson = q.get('SELECT * FROM lessons WHERE id=?', id);
  if (!lesson || !lesson.video_path) return res.status(404).json({ error: 'Video not found.' });
  const file = path.join(VIDEO_DIR, lesson.video_path);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Video file is missing.' });

  const stat = fs.statSync(file);
  const size = stat.size;
  const mime = lesson.mime || 'video/mp4';
  res.setHeader('Content-Type', mime);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Content-Disposition', `inline; filename="lesson-${id}.${path.extname(file).slice(1) || 'mp4'}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');

  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(range));
    if (!m) return res.status(416).setHeader('Content-Range', `bytes */${size}`).end();
    let start = m[1] ? Number(m[1]) : 0;
    let end = m[2] ? Number(m[2]) : size - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) {
      return res.status(416).setHeader('Content-Range', `bytes */${size}`).end();
    }
    end = Math.min(end, size - 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
    res.setHeader('Content-Length', end - start + 1);
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.setHeader('Content-Length', size);
  fs.createReadStream(file).pipe(res);
});

/* Executives can audit who watched a lesson, from which IP. */
app.get('/api/staff/lessons/:id/views', requireManagement, (req, res) => {
  res.json({ rows: q.all(`
    SELECT v.*, COALESCE(u.username, v.discord_id) username, u.avatar
    FROM lesson_views v LEFT JOIN users u ON u.discord_id=v.discord_id
    WHERE v.lesson_id=? ORDER BY v.id DESC LIMIT 200`, Number(req.params.id)) });
});


/* ---------- users / roles ---------- */
app.get('/api/staff/users', requireManagement, (req, res) => {
  res.json({ rows: q.all('SELECT * FROM users ORDER BY id DESC').map(u => userOut(u)) });
});
app.post('/api/staff/users/:id/role', requireManagement, (req, res) => {
  const u = q.get('SELECT * FROM users WHERE id=?', Number(req.params.id));
  if (!u) return res.status(404).json({ error: 'User not found.' });
  const role = (req.body || {}).role;
  if (!['management', 'designer', 'member'].includes(role)) return res.status(400).json({ error: 'Bad role.' });
  q.run('UPDATE users SET role=?, is_staff=? WHERE id=?', role, role === 'management' ? 1 : 0, Number(req.params.id));
  res.json({ ok: true, role });
});
app.post('/api/staff/users/:id/verify', requireManagement, (req, res) => {
  const u = q.get('SELECT * FROM users WHERE id=?', Number(req.params.id));
  if (!u) return res.status(404).json({ error: 'User not found.' });
  q.run('UPDATE users SET is_verified=? WHERE id=?', u.is_verified ? 0 : 1, Number(req.params.id));
  res.json({ ok: true, is_verified: u.is_verified ? 0 : 1 });
});

/* ---------- settings ---------- */
app.post('/api/staff/settings', requireManagement, (req, res) => {
  Object.entries(req.body || {}).forEach(([k, v]) => {
    if (typeof v !== 'string' || !/^[a-z0-9_]+$/.test(k)) return;
    q.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v);
  });
  res.json({ ok: true, settings: publicSettings() });
});

/* ---------- upload ---------- */
app.post('/api/upload', requireDesigner, (req, res) => {
  const url = saveDataImage((req.body || {}).data);
  if (!url) return res.status(400).json({ error: 'Send a base64 data URL (png/jpg/webp/gif), max 12 MB.' });
  res.json({ ok: true, url, name: (req.body || {}).name || url });
});

/* ---------- static ---------- */
/* The app shell is a single HTML file; never let a browser run a stale copy. */
app.use((req, res, next) => {
  if (req.path === '/' || req.path === '/index.html') res.set('Cache-Control', 'no-store, must-revalidate');
  next();
});
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d' }));
app.use(express.static(path.join(ROOT, 'public')));
app.get('*', (req, res) => res.sendFile(path.join(ROOT, 'public', 'index.html')));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Server error.' }); });

/* ---------- Discord bot (Node, same service) ----------
   The bot runs in-process so the site and bot share one always-on service.
   Disabled automatically when DISCORD_TOKEN is not set. */
async function checkDiscordToken() {
  const token = (process.env.DISCORD_TOKEN || '').trim();
  if (!token) return;
  try {
    const res = await fetch('https://discord.com/api/v10/gateway/bot', {
      headers: { Authorization: `Bot ${token}` },
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.json().catch(() => ({}));
    const detail = body.message ? ` — ${body.message}` : '';
    console.log(`[discord] gateway/bot ${res.status}${detail}`);
  } catch (error) {
    console.error(`[discord] gateway/bot check failed: ${error.message}`);
  }
}

function startDiscordBot() {
  if (!process.env.DISCORD_TOKEN) {
    console.log('[bot] DISCORD_TOKEN not set — Discord bot disabled.');
    return;
  }
  if (process.env.BOT_DISABLED === '1') {
    console.log('[bot] BOT_DISABLED=1 — bot runs on the dedicated host instead.');
    return;
  }
  checkDiscordToken()
    .catch(() => null)
    .finally(() => {
      require('./bot')
        .start()
        .catch(err => console.error('[bot] Unexpected start failure:', err.message));
    });
}

/* ---------- keep-alive ----------
   Render's free plan spins a web service down after 15 minutes without inbound
   traffic. While the process is awake, ping our own public URL every ~10 minutes
   so a single visit keeps the site (and the SQLite data on its ephemeral disk)
   alive until the next deploy/restart. The GitHub Actions workflow wakes it from
   the outside after a spin-down. Set KEEPALIVE=off to disable. */
function startKeepAlive() {
  if (env('KEEPALIVE', 'on') === 'off') return;
  if (!/^https:\/\//i.test(BASE_URL) || /localhost|127\.0\.0\.1/i.test(BASE_URL)) return;
  const url = `${BASE_URL.replace(/\/+$/, '')}/api/health`;
  setInterval(async () => {
    if (Date.now() - lastInboundAt < 9 * 60 * 1000) return;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
      if (!res.ok) console.warn(`[keepalive] ping returned ${res.status}`);
    } catch (err) {
      console.warn(`[keepalive] ping failed: ${err.message}`);
    }
  }, 5 * 60 * 1000);
  console.log(`[keepalive] self-ping enabled -> ${url}`);
}

app.listen(PORT, () => {
  console.log(`\n  Verdant Customs -> ${BASE_URL}`);
  console.log(`  OAuth: ${D_CLIENT ? 'configured' : 'not configured (dev login ON)'}`);
  console.log(`  Management ids: ${[...managementIds()].join(', ') || '(set STAFF_IDS)'}\n`);
  console.log(`  Designer ids:  ${[...DESIGNER_IDS].join(', ') || '(set DESIGNER_IDS)'}\n`);

  startKeepAlive();
  startDiscordBot();
});
