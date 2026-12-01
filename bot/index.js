"use strict";

/*
 * Verdant Customs Discord bot — embedded entry point.
 *
 * The bot runs inside the website process so both share one free Render
 * service. Render's free plan only covers 750 instance-hours per workspace per
 * month, so two always-on services would be suspended mid-month; one process
 * keeps the site and the bot online together under a single keep-awake ping.
 *
 * `start()` is a no-op when DISCORD_TOKEN is absent, and it never throws into
 * the caller — a Discord problem must not take the website down.
 */

const fs = require("node:fs");
const path = require("node:path");
const {
  Client,
  Collection,
  Events,
  GatewayIntentBits,
  Partials,
} = require("discord.js");

const { env, BRAND } = require("./config");
const { db } = require("./db");
const { logError } = require("./logging");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
  ],
  partials: [
    Partials.Channel,
    Partials.GuildMember,
    Partials.Message,
    Partials.User,
  ],
});

client.commands = new Collection();

let started = false;
let stopped = false;

function loadCommands() {
  const dir = path.join(__dirname, "commands");
  const files = fs.readdirSync(dir).filter(file => file.endsWith(".js")).sort();

  for (const file of files) {
    const command = require(path.join(dir, file));
    if (!command.data || typeof command.execute !== "function") {
      throw new Error(`Command file ${file} must export data and execute.`);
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
      throw new Error(`Event file ${file} must export name and execute.`);
    }

    const listener = (...args) =>
      Promise.resolve()
        .then(() => event.execute(...args, client))
        .catch(error => logError(`event/${file}`, error));

    if (event.once) client.once(event.name, listener);
    else client.on(event.name, listener);
  }

  console.log(`[bot] Loaded ${files.length} gateway event handler(s).`);
}

async function start() {
  if (started) return client;
  started = true;

  if (!env.token) {
    console.log("[bot] DISCORD_TOKEN not set — Discord bot disabled.");
    return null;
  }
  if (!/^\d{17,20}$/.test(env.clientId)) {
    console.error("[bot] CLIENT_ID missing or invalid — Discord bot disabled.");
    return null;
  }
  if (env.guildId && !/^\d{17,20}$/.test(env.guildId)) {
    console.error("[bot] GUILD_ID invalid — Discord bot disabled.");
    return null;
  }

  try {
    loadCommands();
    loadEvents();
  } catch (error) {
    console.error(`[bot] Failed to load commands/events: ${error.message}`);
    return null;
  }

  client.on(Events.Error, error => logError("client/error", error));
  client.on(Events.Warn, message => console.warn(`[client/warn] ${message}`));

  console.log("");
  console.log(`  ${BRAND.name} bot`);
  console.log(`  ${BRAND.tagline}`);
  console.log("");

  try {
    await client.login(env.token);
  } catch (error) {
    console.error(`[bot] Discord login failed: ${error.message}`);
    console.error(
      "[bot] Check DISCORD_TOKEN and that Server Members + Message Content intents are enabled in the Developer Portal."
    );
    return null;
  }

  return client;
}

function stop() {
  if (stopped) return;
  stopped = true;
  try {
    client.destroy();
  } catch (error) {
    logError("bot/stop", error);
  }
  try {
    db.close();
  } catch (error) {
    logError("bot/stop-db", error);
  }
}

module.exports = { client, start, stop };
