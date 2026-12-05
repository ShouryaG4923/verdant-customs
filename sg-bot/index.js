"use strict";

const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");

function loadEnv() {
  const file = path.join(__dirname, ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i.exec(line);
    if (match) process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
}

loadEnv();

const {
  Client,
  Collection,
  Events,
  GatewayIntentBits,
  Partials,
} = require("discord.js");
const { BRAND, GUILD_ID } = require("./config");
const { logError } = require("./logging");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
  ],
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

function startServer() {
  const port = Number(process.env.PORT || process.env.SERVER_PORT || 3000);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://localhost");

    if (url.pathname === "/api/health") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          ok: true,
          bot: client.isReady(),
          uptime: Math.floor(process.uptime()),
          guilds: client.guilds.cache.size,
        })
      );
      return;
    }

    if (url.pathname === "/") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end(`${BRAND.name} bot is running.`);
      return;
    }

    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (!relative.startsWith("assets/")) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    const file = path.resolve(PUBLIC_DIR, relative);
    if (!file.startsWith(PUBLIC_DIR + path.sep)) {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }

    fs.readFile(file, (error, data) => {
      if (error) {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end("Not found");
        return;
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
  return server;
}

async function main() {
  try { loadCommands(); } catch (error) { console.error("[bot] Failed to load commands:", error); }
  try { loadEvents(); } catch (error) { console.error("[bot] Failed to load events:", error); }

  const server = startServer();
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
    try {
      client.destroy();
    } catch (error) {
      logError("shutdown/client", error);
    }
    server.close(() => process.exit(0));
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch(error => {
  logError("main", error);
  process.exit(1);
});
