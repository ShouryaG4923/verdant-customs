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
const D_GUILD = env('DISCORD_GUILD_ID', '');
const D_VERIFIED_ROLE = env('DISCORD_VERIFIED_ROLE_ID', '');
const STAFF_IDS = new Set(env('STAFF_IDS', '').split(',').map(s => s.trim()).filter(Boolean));
const DESIGNER_IDS = new Set(env('DESIGNER_IDS', '').split(',').map(s => s.trim()).filter(Boolean));
const DEV_LOGIN = env('DEV_LOGIN', D_CLIENT ? '0' : '1') === '1';

/* ---------------- db ---------------- */
const db = new DatabaseSync(path.join(ROOT, 'data.db'));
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
ensureCol('courses', 'price_usd', 'REAL DEFAULT 0');
ensureCol('courses', 'price_usd_was', 'REAL DEFAULT 0');
ensureCol('courses', 'category', "TEXT DEFAULT ''");
ensureCol('courses', 'software', "TEXT DEFAULT ''");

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
  q.run(`UPDATE courses SET price=429, price_was=1299, price_usd=3, price_usd_was=9.08,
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

if (!q.get('SELECT id FROM portfolio LIMIT 1')) {
  [['Winter uniform set', 'Clothing'], ['Group livery pack', 'Livery'],
   ['Server brand kit', 'Branding'], ['Event GFX', 'GFX']]
  .forEach((p, i) => q.run(
    `INSERT INTO portfolio(title,category,slug,status,display_no,fields) VALUES(?,?,'','approved',?,?)`,
    p[0], p[1], i + 1, p[1]));
}

/* ---------------- helpers ---------------- */
const publicSettings = () => Object.fromEntries(q.all('SELECT key,value FROM settings').map(r => [r.key, r.value]));
const courseOut = c => ({ ...c, price: Number(c.price), price_was: Number(c.price_was), price_usd: Number(c.price_usd || 0), price_usd_was: Number(c.price_usd_was || 0), sort: Number(c.sort) });
const slugify = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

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
const isManagement = u => !!u && (managementIds().has(String(u.discord_id)) || u.role === 'management' || u.is_staff === 1);
const isDesigner = u => !!u && (isManagement(u) || u.role === 'designer' || DESIGNER_IDS.has(String(u.discord_id)));
// rank granted by .env on sign-in: management beats designer beats member
const envRole = sid => managementIds().has(String(sid)) ? 'management' : (DESIGNER_IDS.has(String(sid)) ? 'designer' : null);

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
const userOut = u => u && ({
  id: u.id, discord_id: u.discord_id, username: u.username, avatar: u.avatar,
  role: u.role || (u.is_staff ? 'management' : 'member'),
  is_management: isManagement(u) ? 1 : 0, is_designer: isDesigner(u) ? 1 : 0,
  is_verified: u.is_verified ? 1 : 0, note: u.note,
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

const requireAuth = (req, res, next) => {
  if (!req.session.uid) return res.status(401).json({ error: 'Sign in with Discord first.' });
  req.user = q.get('SELECT * FROM users WHERE discord_id=?', String(req.session.uid));
  if (!req.user) return res.status(401).json({ error: 'Account not found.' });
  next();
};
const requireManagement = (req, res, next) => requireAuth(req, res, () => {
  if (!isManagement(req.user)) return res.status(403).json({ error: 'Management access only.' });
  next();
});
const requireDesigner = (req, res, next) => requireAuth(req, res, () => {
  if (!isDesigner(req.user)) return res.status(403).json({ error: 'Designer or management access only.' });
  next();
});

/* ---------- auth ---------- */
app.get('/api/me', (req, res) => {
  if (!req.session.uid) return res.json({ user: null });
  const u = q.get('SELECT * FROM users WHERE discord_id=?', String(req.session.uid));
  res.json({ user: u ? userOut(u) : null });
});

app.get('/api/auth/discord', (req, res) => {
  if (!D_CLIENT) return res.status(500).json({ error: 'Discord OAuth not configured. Paste DISCORD_CLIENT_ID / SECRET into .env' });
  const state = crypto.randomBytes(16).toString('hex');
  req.session.dstate = state;
  const scope = encodeURIComponent(['identify', D_GUILD ? 'guilds.members.read' : ''].filter(Boolean).join(' '));
  res.redirect('https://discord.com/oauth2/authorize?' + new URLSearchParams({
    client_id: D_CLIENT, response_type: 'code', scope, redirect_uri: D_REDIRECT, state, prompt: 'consent',
  }).toString());
});

app.get('/api/auth/discord/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    if (!code || state !== req.session.dstate) return res.redirect('/?auth=failed');
    delete req.session.dstate;
    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: D_CLIENT, client_secret: D_SECRET, grant_type: 'authorization_code', code, redirect_uri: D_REDIRECT }),
    });
    if (!tokenRes.ok) throw new Error('token exchange failed');
    const tok = await tokenRes.json();
    const me = await (await fetch('https://discord.com/api/users/@me', { headers: { authorization: `Bearer ${tok.access_token}` } })).json();
    if (!me.id) return res.redirect('/?auth=failed');
    let verified = 0;
    if (D_GUILD && D_VERIFIED_ROLE) {
      try {
        const mRes = await fetch(`https://discord.com/api/users/@me/guilds/${D_GUILD}/member`, { headers: { authorization: `Bearer ${tok.access_token}` } });
        if (mRes.ok) verified = ((await mRes.json()).roles || []).includes(D_VERIFIED_ROLE) ? 1 : 0;
      } catch (_) {}
    }
    const user = upsertUser({ id: me.id, username: me.global_name || me.username || me.id,
      avatar: me.avatar ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png?size=128` : '', verified });
    req.session.uid = String(user.discord_id);
    res.redirect('/?auth=ok');
  } catch (e) { console.error('oauth error', e.message); res.redirect('/?auth=failed'); }
});

app.post('/api/auth/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));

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
  req.session.uid = String(u.discord_id);
  res.json({ user: userOut(q.get('SELECT * FROM users WHERE discord_id=?', String(discord_id))) });
});

/* ---------- public ---------- */
app.get('/api/settings', (req, res) => res.json(publicSettings()));
app.get('/api/courses', (req, res) => res.json({ courses: q.all('SELECT * FROM courses ORDER BY sort ASC, id ASC').map(courseOut) }));
app.get('/api/services', (req, res) => res.json({ rows: q.all('SELECT * FROM services ORDER BY sort ASC, id ASC') }));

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
  items: q.all(`SELECT * FROM portfolio WHERE status='approved' ORDER BY display_no ASC, id DESC`),
}));
app.get('/api/portfolio/:slug', (req, res) => {
  const row = q.get(`SELECT * FROM portfolio WHERE slug=? AND status='approved'`, String(req.params.slug));
  if (!row) return res.status(404).json({ error: 'Not found.' });
  res.json({ item: row });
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
  const { title, category, fields, tags, image } = req.body || {};
  if (!title || !title.trim()) return res.status(400).json({ error: 'Title is required.' });
  let url = image || '';
  if (image && /^data:image\//.test(image)) {
    const saved = saveDataImage(image);
    if (!saved) return res.status(400).json({ error: 'Invalid image.' });
    url = saved;
  }
  const base = slugify(title) || 'piece';
  let slug = base, n = 1;
  while (q.get('SELECT id FROM portfolio WHERE slug=?', slug)) slug = `${base}-${++n}`;
  const nextNo = (q.get('SELECT MAX(display_no) n FROM portfolio').n || 0) + 1;
  q.run(`INSERT INTO portfolio(title,category,image,tags,slug,status,discord_id,avatar,fields,display_no)
         VALUES(?,?,?,?,?,'pending',?,?,?,?)`,
    title.trim(), category || 'Other', url, tags || '', slug,
    String(req.user.discord_id), req.user.avatar || '', fields || '', nextNo);
  res.json({ ok: true, slug, message: 'Submitted — management will review it.' });
});

function saveDataImage(dataUrl) {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 12 * 1024 * 1024) return null;
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const file = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(ROOT, 'uploads', file), buf);
  return `/uploads/${file}`;
}

/* ---------- management ---------- */
app.get('/api/staff/overview', requireManagement, (req, res) => {
  const count = t => q.get(`SELECT COUNT(*) n FROM ${t}`).n;
  res.json({
    pending: q.get(`SELECT COUNT(*) n FROM access WHERE status='pending'`).n,
    approved: q.get(`SELECT COUNT(*) n FROM access WHERE status='approved'`).n,
    pfPending: q.get(`SELECT COUNT(*) n FROM portfolio WHERE status='pending'`).n,
    orders: count('orders'), users: count('users'), courses: count('courses'),
    portfolio: count('portfolio'), services: count('services'),
    settings: publicSettings(), role: userOut(req.user).role,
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
  res.json({ rows: q.all('SELECT * FROM portfolio WHERE status=? ORDER BY id DESC', status) });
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
  const { title, category, image, tags, fields } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Title required.' });
  const url = image && /^data:image\//.test(image) ? (saveDataImage(image) || '') : (image || '');
  const base = slugify(title) || 'piece';
  let slug = base, n = 1;
  while (q.get('SELECT id FROM portfolio WHERE slug=?', slug)) slug = `${base}-${++n}`;
  const nextNo = (q.get('SELECT MAX(display_no) n FROM portfolio').n || 0) + 1;
  q.run(`INSERT INTO portfolio(title,category,image,tags,slug,status,discord_id,avatar,fields,display_no)
         VALUES(?,?,?,?,?,'approved',?,?,?,?)`,
    title, category || 'Other', url, tags || '', slug, String(req.user.discord_id), req.user.avatar || '', fields || '', nextNo);
  res.json({ ok: true, slug, id: q.get('SELECT last_insert_rowid() id').id });
});
app.patch('/api/staff/portfolio/:id', requireManagement, (req, res) => {
  const row = q.get('SELECT * FROM portfolio WHERE id=?', Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Not found.' });
  const b = req.body || {};
  q.run(`UPDATE portfolio SET title=COALESCE(?,title), category=COALESCE(?,category), image=COALESCE(?,image),
         tags=COALESCE(?,tags), fields=COALESCE(?,fields), display_no=COALESCE(?,display_no) WHERE id=?`,
    b.title ?? null, b.category ?? null, b.image ?? null, b.tags ?? null, b.fields ?? null, b.display_no ?? null, Number(req.params.id));
  res.json({ ok: true, row: q.get('SELECT * FROM portfolio WHERE id=?', Number(req.params.id)) });
});
app.delete('/api/staff/portfolio/:id', requireManagement, (req, res) => {
  q.run('DELETE FROM portfolio WHERE id=?', Number(req.params.id));
  res.json({ ok: true });
});

/* designer: manage own submissions */
app.get('/api/me/portfolio', requireDesigner, (req, res) => {
  res.json({ rows: q.all('SELECT * FROM portfolio WHERE discord_id=? ORDER BY id DESC', String(req.user.discord_id)) });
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

/* ---------- orders ---------- */
app.get('/api/staff/orders', requireManagement, (req, res) => {
  res.json({ rows: q.all('SELECT * FROM orders ORDER BY id DESC').map(r => ({
    ...r, username: (q.get('SELECT username FROM users WHERE discord_id=?', r.discord_id) || {}).username || r.discord_id })) });
});
app.patch('/api/staff/orders/:id', requireManagement, (req, res) => {
  const { status, note } = req.body || {};
  const allowed = ['pending', 'paid', 'in_progress', 'delivered', 'cancelled'];
  if (status && !allowed.includes(status)) return res.status(400).json({ error: 'Bad status.' });
  if (!q.get('SELECT id FROM orders WHERE id=?', Number(req.params.id))) return res.status(404).json({ error: 'Order not found.' });
  q.run(`UPDATE orders SET status=COALESCE(?,status), note=COALESCE(?,note), updated_at=datetime('now') WHERE id=?`,
    status || null, note ?? null, Number(req.params.id));
  res.json({ ok: true, row: q.get('SELECT * FROM orders WHERE id=?', Number(req.params.id)) });
});
app.post('/api/staff/orders', requireManagement, (req, res) => {
  const { discord_id, item, amount, currency, note } = req.body || {};
  if (!discord_id || !item) return res.status(400).json({ error: 'discord_id and item required.' });
  const ref = 'VD-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  q.run('INSERT INTO orders(ref,discord_id,item,amount,currency,note) VALUES(?,?,?,?,?,?)',
    ref, String(discord_id), String(item), Number(amount) || 0, currency || 'R$', String(note || ''));
  res.json({ ok: true, ref });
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
  q.run('DELETE FROM lessons WHERE course_id=?', id);
  q.run('DELETE FROM courses WHERE id=?', id);
  res.json({ ok: true });
});

/* ---------- course lessons (videos) ---------- */
/* Only http(s) links are ever stored — blocks javascript:/data: URLs. */
function safeVideoUrl(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  try {
    const url = new URL(s);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.href;
  } catch { return ''; }
}
const lessonOut = l => ({ ...l, course_id: Number(l.course_id), sort: Number(l.sort) });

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
  q.run('DELETE FROM lessons WHERE id=?', Number(req.params.id));
  res.json({ ok: true });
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
app.use('/uploads', express.static(path.join(ROOT, 'uploads'), { maxAge: '30d' }));
app.use(express.static(path.join(ROOT, 'public')));
app.get('*', (req, res) => res.sendFile(path.join(ROOT, 'public', 'index.html')));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Server error.' }); });

app.listen(PORT, () => {
  console.log(`\n  Verdant Customs -> ${BASE_URL}`);
  console.log(`  OAuth: ${D_CLIENT ? 'configured' : 'not configured (dev login ON)'}`);
  console.log(`  Management ids: ${[...managementIds()].join(', ') || '(set STAFF_IDS)'}\n`);
  console.log(`  Designer ids:  ${[...DESIGNER_IDS].join(', ') || '(set DESIGNER_IDS)'}\n`);

  /* Discord bot runs in-process so the site and bot share one free Render
     service. Disabled automatically when DISCORD_TOKEN is not set. */
  require('./bot')
    .start()
    .catch(err => console.error('[bot] Unexpected start failure:', err.message));
});
