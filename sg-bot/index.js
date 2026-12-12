"use strict";

const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");

function loadEnv() {
  const file = path.join(__dirname, ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i.exec(line);
    // Real environment variables (Render, shell) win over the local .env file.
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
    }
  }
}

loadEnv();

const crypto = require("node:crypto");
const {
  Client,
  Collection,
  Events,
  GatewayIntentBits,
  Partials,
} = require("discord.js");

const intents = [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildMembers,
];

// Reading message text is a privileged intent. It is only requested when the
// operator has turned it on in the Discord developer portal.
if (process.env.SG_AI_READ_MESSAGES === "true") {
  intents.push(GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent);
}

const client = new Client({
  intents,
  partials: [Partials.GuildMember, Partials.User],
});

client.commands = new Collection();

function loadCommands() {
  const dir = path.join(__dirname, "commands");
  const files = fs.readdirSync(dir).filter(file => file.endsWith(".js")).sort();
  for (const file of files) {
    const command = require(path.join(dir, file));
    if (!command.data || typeof command.execute !== "function") {
      throw new Error(`Command ${file} must export data and execute.`);
    }
    const json = command.data.toJSON();
    if (client.commands.has(json.name)) {
      throw new Error(`Duplicate command name: ${json.name}`);
    }
    client.commands.set(json.name, command);
  }
  console.log(`[bot] Loaded ${client.commands.size} command(s).`);
}

function loadEvents() {
  const dir = path.join(__dirname, "events");
  const files = fs.readdirSync(dir).filter(file => file.endsWith(".js")).sort();
  for (const file of files) {
    const event = require(path.join(dir, file));
    if (!event.name || typeof event.execute !== "function") {
      throw new Error(`Event ${file} must export name and execute.`);
    }
    const listener = (...args) =>
      Promise.resolve()
        .then(() => event.execute(...args, client))
        .catch(error => logError(`event/${file}`, error));

    if (event.once) client.once(event.name, listener);
    else client.on(event.name, listener);
  }
  console.log(`[bot] Loaded ${files.length} event handler(s).`);
}

const PUBLIC_DIR = path.join(__dirname, "public");
const MIME = Object.freeze({
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
});

const { BRAND, GUILD_ID, SERVICES } = require("./config");
const { logError } = require("./logging");
const store = require("./data");
const { consumeCode } = require("./systems/weblogin");
const { createOrderForUser } = require("./systems/orders");

const SESSIONS = new Map();
const SESSION_TTL = 24 * 60 * 60 * 1000;

function pruneSessions() {
  const now = Date.now();
  for (const [id, session] of SESSIONS) {
    if (session.expiresAt < now) SESSIONS.delete(id);
  }
}

function getSessionId(req) {
  const cookie = req.headers.cookie || "";
  const match = /sg_session=([^;]+)/.exec(cookie);
  return match ? match[1] : null;
}

function startServer() {
  const port = Number(process.env.PORT || process.env.SERVER_PORT || 3000);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");

    // Helper to send JSON
    const sendJson = (data, status = 200) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(data));
    };

    // Helper to send text
    const sendText = (text, status = 200) => {
      res.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
      res.end(text);
    };

    // API: Health
    if (url.pathname === "/api/health") {
      return sendJson({
        ok: true,
        bot: client.isReady(),
        uptime: Math.floor(process.uptime()),
        guilds: client.guilds.cache.size,
      });
    }

    // API: Studio Catalog
    if (url.pathname === "/api/studio/catalog") {
      const data = SERVICES.map(s => ({
        key: s.key,
        label: s.label,
        price: s.price,
        description: s.description
      }));
      return sendJson(data);
    }

    // API: Studio Reviews
    if (url.pathname === "/api/studio/reviews") {
      const reviews = (store.data.reviews || []).slice(-10).reverse();
      return sendJson(reviews);
    }

    // API: Studio Portfolio
    if (url.pathname === "/api/studio/portfolio") {
      const dir = path.join(PUBLIC_DIR, "assets/work");
      let images = [];
      try {
        if (fs.existsSync(dir)) {
          images = fs.readdirSync(dir)
            .filter(f => f.endsWith(".png") || f.endsWith(".jpg"))
            .map(f => `assets/work/${f}`);
        }
      } catch (e) {}
      return sendJson(images);
    }

    // AUTH: Me
    if (url.pathname === "/api/me") {
      const sid = getSessionId(req);
      const session = sid ? SESSIONS.get(sid) : null;
      if (!session || session.expiresAt < Date.now()) return sendJson({ error: "Unauthorized" }, 401);
      return sendJson(session.user);
    }

    // AUTH: Login (POST)
    if (url.pathname === "/api/auth/login" && req.method === "POST") {
      let body = "";
      req.on("data", chunk => body += chunk);
      req.on("end", () => {
        try {
          const { code } = JSON.parse(body);
          const user = consumeCode(code);
          if (!user) return sendJson({ error: "Invalid or expired code" }, 400);

          const sid = crypto.randomBytes(32).toString("hex");
          SESSIONS.set(sid, { user, expiresAt: Date.now() + SESSION_TTL });
          res.writeHead(200, {
            "Set-Cookie": `sg_session=${sid}; Path=/; HttpOnly; Max-Age=${SESSION_TTL / 1000}`,
            "content-type": "application/json"
          });
          res.end(JSON.stringify(user));
        } catch (e) {
          sendJson({ error: "Invalid request" }, 400);
        }
      });
      return;
    }

    // AUTH: Logout (POST)
    if (url.pathname === "/api/auth/logout" && req.method === "POST") {
      const sid = getSessionId(req);
      if (sid) SESSIONS.delete(sid);
      res.writeHead(200, {
        "Set-Cookie": "sg_session=; Path=/; Max-Age=0",
        "content-type": "application/json"
      });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // API: Action (POST)
    if (url.pathname === "/api/studio/action" && req.method === "POST") {
      const sid = getSessionId(req);
      const session = sid ? SESSIONS.get(sid) : null;
      if (!session || session.expiresAt < Date.now()) return sendJson({ error: "Unauthorized" }, 401);

      let body = "";
      req.on("data", chunk => body += chunk);
      req.on("end", async () => {
        try {
          const payload = JSON.parse(body);
          if (payload.action === "create_order") {
            const guild = client.guilds.cache.get(GUILD_ID);
            const discordUser = await client.users.fetch(session.user.id).catch(() => null);
            
            const order = await createOrderForUser({
              guild,
              user: discordUser,
              serviceKey: payload.service,
              roblox: payload.roblox || "N/A",
              description: payload.description,
              budget: payload.budget,
              reference: payload.reference,
              source: "web"
            });
            return sendJson({ ok: true, orderId: order.id });
          }
          sendJson({ error: "Unknown action" }, 400);
        } catch (e) {
          sendJson({ error: e.userMessage || e.message || "Failed to process request" }, 400);
        }
      });
      return;
    }

    // Banner downloads: force a save dialog instead of opening in the tab.
    if (url.pathname.startsWith("/download/banners/")) {
      const name = path.basename(decodeURIComponent(url.pathname));
      if (!/^[a-z0-9-]+\.(png|jpg)$/i.test(name)) return sendText("Not found", 404);
      const file = path.join(PUBLIC_DIR, "assets", "banners", name);
      fs.readFile(file, (error, data) => {
        if (error) return sendText("Not found", 404);
        res.writeHead(200, {
          "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
          "content-disposition": `attachment; filename="${name}"`,
          "content-length": data.length,
          "cache-control": "public, max-age=300",
        });
        res.end(data);
      });
      return;
    }

    // Banner gallery: previews from the JPGs, downloads from the 4K PNGs.
    if (url.pathname === "/banners" || url.pathname === "/banners/") {
      return fs.readFile(path.join(PUBLIC_DIR, "banners.html"), (error, data) => {
        if (error) return sendText("Not found", 404);
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(data);
      });
    }

    // Static Files
    let relative = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (relative === "") relative = "index.html";

    const file = path.resolve(PUBLIC_DIR, relative);
    if (!file.startsWith(PUBLIC_DIR + path.sep) && file !== PUBLIC_DIR) {
      return sendText("Forbidden", 403);
    }

    fs.readFile(file, (error, data) => {
      if (error) {
        // Fallback to index.html for SPA routing if needed, but here we just 404
        return sendText("Not found", 404);
      }
      res.writeHead(200, {
        "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
        "cache-control": "public, max-age=300",
      });
      res.end(data);
    });
  });

  server.listen(port, "0.0.0.0", () => {
    console.log(`[web] Listening on port ${port}.`);
  });

  setInterval(pruneSessions, 60 * 60 * 1000).unref();
  return server;
}

async function main() {
  try { loadCommands(); } catch (error) { console.error("[bot] Failed to load commands:", error); }
  try { loadEvents(); } catch (error) { console.error("[bot] Failed to load events:", error); }

  // Bind the port first so Render never thinks the service failed to start.
  const server = startServer();

  const remote = await require("./persist")
    .boot(store)
    .catch(error => {
      console.error(`[store] remote boot failed: ${error.message}`);
      return null;
    });
  if (remote) console.log("[store] remote storage connected.");

  const token = (process.env.DISCORD_TOKEN || "").trim();

  if (!token) {
    console.warn("[bot] DISCORD_TOKEN is not set — running the web server only.");
  } else {
    try {
      await client.login(token);
    } catch (error) {
      logError("login", error);
      console.error("[bot] Check DISCORD_TOKEN and the bot intents in the Developer Portal.");
    }
  }

  const selfUrl = (process.env.SG_SELF_URL || "").trim().replace(/\/+$/, "");
  if (selfUrl) {
    setInterval(() => {
      fetch(`${selfUrl}/api/health`).catch(() => null);
    }, 10 * 60 * 1000).unref();
  }

  const shutdown = () => {
    console.log("[bot] Shutting down.");
    Promise.resolve()
      .then(() => store.flushRemote())
      .catch(() => null)
      .then(() => {
        try {
          client.destroy();
        } catch (error) {
          logError("shutdown/client", error);
        }
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 3000).unref();
      });
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch(error => {
  logError("main", error);
  process.exit(1);
});
