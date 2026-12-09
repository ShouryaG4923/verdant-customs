"use strict";

/*
 * Standalone bot runner.
 *
 * The Render services sit behind an IP that Discord rate-limits globally, so the
 * in-process bot cannot reach the gateway there. This runner starts only the
 * Discord bot (no web server) so it can be hosted on any machine that can talk
 * to Discord.
 */
const fs = require("node:fs");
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

process.on("SIGINT", () => {
  bot.stop();
  process.exit(0);
});
process.on("SIGTERM", () => {
  bot.stop();
  process.exit(0);
});
