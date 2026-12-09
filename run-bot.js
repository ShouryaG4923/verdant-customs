"use strict";

/*
 * Standalone bot runner.
 *
 * Runs only the Discord gateway (no storefront), so it can live on any host
 * that can reach Discord. On Render it also answers a tiny health endpoint so
 * the platform keeps the instance alive and so the gateway can be inspected
 * from outside the process.
 */
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const envFile = path.join(__dirname, ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    // Always prefer the project .env: the Windows user environment also has a
    // DISCORD_TOKEN for a different app, and inheriting it silently logs the
    // wrong bot in.
    process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
}

const bot = require("./bot");

bot.start();

// A web service has to answer on $PORT. Locally the gateway runs without it.
if (process.env.RENDER === "true" && process.env.PORT) {
  const port = Number(process.env.PORT);
  http
    .createServer((req, res) => {
      res.setHeader("content-type", "application/json");
      if (req.url === "/api/health") {
        return res.end(
          JSON.stringify({
            ok: true,
            bot: bot.client.isReady(),
            guilds: bot.client.guilds.cache.size,
            uptime: Math.round(process.uptime()),
          })
        );
      }
      if (req.url === "/api/diag/bot") {
        return res.end(JSON.stringify(bot.snapshot()));
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: "not found" }));
    })
    .listen(port, () => console.log(`[health] listening on ${port}`));

  // Render's free web services sleep after 15 minutes without inbound traffic,
  // which takes the gateway offline. Ping ourselves so we count as active.
  const publicUrl = process.env.RENDER_EXTERNAL_URL;
  if (publicUrl) {
    setInterval(() => {
      fetch(`${publicUrl}/api/health`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    }, 10 * 60 * 1000);
    console.log(`[health] keepalive enabled -> ${publicUrl}/api/health`);
  }
}

process.on("SIGINT", () => {
  bot.stop();
  process.exit(0);
});
process.on("SIGTERM", () => {
  bot.stop();
  process.exit(0);
});
