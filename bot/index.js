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
    GatewayIntentBits.GuildVoiceStates,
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
let reconnectTimer = null;
let loginBusy = false;

const { diag, noteShard } = require("./diag");

/*
 * Discord can drop the gateway while the website process keeps running (the
 * Render service stays "up", but the bot goes silent and every interaction then
 * fails with "didn't respond in time"). discord.js reconnects dropped shards on
 * its own, but if the initial login ever failed or the session was invalidated
 * there is nothing retrying. These helpers re-authenticate until the client is
 * ready again, so the giveaway buttons keep answering.
 */
const LOGIN_TIMEOUT_MS = 90_000;

/*
 * `client.login()` resolves on READY, so a stalled gateway handshake never
 * settles and the bot stays offline forever. Bound it, tear the half-open
 * client down, and let the retry loop try again.
 */
function loginWithTimeout() {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        client.destroy();
      } catch (error) {
        logError("bot/login-timeout-destroy", error);
      }
      reject(new Error("Discord gateway handshake timed out"));
    }, LOGIN_TIMEOUT_MS);
    if (typeof timer.unref === "function") timer.unref();

    client.login(env.token).then(
      value => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      error => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/*
 * Discord answers `429 You are being blocked from accessing our API
 * temporarily` when the token (or the host's IP) has been hammered. Retrying
 * every 30s keeps the block alive, so back off exponentially instead: a block
 * like this clears in minutes to hours, not seconds.
 */
const RECONNECT_BASE_MS = 60_000;
// Capped at 5 minutes so the bot comes back within a few minutes of a block
// clearing, instead of sleeping through it.
const RECONNECT_MAX_MS = 5 * 60 * 1000;
let reconnectAttempts = 0;

function nextReconnectDelay() {
  const delay = Math.min(RECONNECT_BASE_MS * 2 ** reconnectAttempts, RECONNECT_MAX_MS);
  reconnectAttempts = Math.min(reconnectAttempts + 1, 5);
  return delay;
}

/*
 * Cheap pre-flight: if Discord has blocked the token (HTTP 429), logging in
 * only deepens the block. Read the advertised retry-after and come back then.
 */
async function rateLimitRemainingMs() {
  try {
    const res = await fetch("https://discord.com/api/v10/gateway/bot", {
      headers: { Authorization: `Bot ${env.token}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status !== 429) return 0;
    const retry = Number(res.headers.get("retry-after"));
    return Number.isFinite(retry) && retry > 0 ? retry * 1000 : 60_000;
  } catch (error) {
    return 0;
  }
}

async function tryLogin(context) {
  if (stopped || loginBusy || client.isReady() || !env.token) return;
  loginBusy = true;
  try {
    const blockedFor = await rateLimitRemainingMs();
    if (blockedFor > 0) {
      console.warn(
        `[bot] Discord still rate-limiting this token (~${Math.ceil(blockedFor / 1000)}s). Not logging in yet.`
      );
      scheduleReconnect(Math.min(blockedFor + 5_000, 30 * 60 * 1000));
      return;
    }
    await loginWithTimeout();
    reconnectAttempts = 0;
    diag.logins += 1;
    console.log(`[bot] Reconnected to Discord (${context}).`);
  } catch (error) {
    diag.loginFailures += 1;
    console.error(`[bot] Discord login failed (${context}): ${error.message}`);
    scheduleReconnect();
  } finally {
    loginBusy = false;
  }
}

function snapshot() {
  const ws = client.ws;
  return {
    ...diag,
    ready: client.isReady(),
    readyAt: client.readyAt ? client.readyAt.toISOString() : null,
    wsStatus: ws ? ws.status : null,
    wsPing: ws ? ws.ping : null,
    guilds: client.guilds?.cache?.size ?? 0,
    uptimeSeconds: Math.round((Date.now() - diag.startedAt) / 1000),
    processUptimeSeconds: Math.round(process.uptime()),
  };
}

function scheduleReconnect(delay) {
  if (stopped || reconnectTimer) return;
  const wait = Number.isFinite(delay) ? delay : nextReconnectDelay();
  console.warn(`[bot] Retrying Discord login in ${Math.round(wait / 1000)}s.`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!client.isReady()) tryLogin("scheduled");
  }, wait);
  if (typeof reconnectTimer.unref === "function") reconnectTimer.unref();
}

function installHealthWatch() {
  client.on(Events.Invalidated, () => {
    console.warn("[bot] Gateway session invalidated — scheduling re-login.");
    noteShard("invalidated");
    scheduleReconnect(5_000);
  });
  client.on(Events.ShardDisconnect, (_event, id) => {
    console.warn(`[bot] Shard ${id} disconnected — will retry if it stays down.`);
    noteShard("disconnect", String(id));
    scheduleReconnect(30_000);
  });
  client.on(Events.ShardReady, id => {
    console.log(`[bot] Shard ${id} ready.`);
    noteShard("ready", String(id));
  });
  client.on(Events.ShardResume, (id, replayed) => {
    console.log(`[bot] Shard ${id} resumed (${replayed} event(s) replayed).`);
    noteShard("resume", `${id}:${replayed}`);
  });
  client.on(Events.ShardReconnecting, id => {
    console.warn(`[bot] Shard ${id} reconnecting.`);
    noteShard("reconnecting", String(id));
  });
  client.on(Events.ShardError, (error, id) => {
    console.error(`[bot] Shard ${id} error: ${error?.message || error}`);
    noteShard("error", `${id}:${error?.message || error}`);
  });

  const timer = setInterval(() => {
    if (client.isReady()) {
      // ping === -1 means no heartbeat ACK: the socket is open but dead, so
      // events stop arriving while Discord still shows the bot online.
      if (client.ws?.ping < 0) {
        console.warn("[bot] Gateway heartbeat is dead — reconnecting.");
        try {
          client.destroy();
        } catch (error) {
          logError("bot/dead-heartbeat-destroy", error);
        }
        scheduleReconnect(5_000);
      }
      return;
    }
    console.warn("[bot] Gateway not ready — attempting a fresh login.");
    tryLogin("healthcheck");
  }, 3 * 60 * 1000);
  if (typeof timer.unref === "function") timer.unref();
}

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

    const listener = (...args) => {
      diag.lastEventAt = Date.now();
      diag.lastEventName = event.name;
      return Promise.resolve()
        .then(() => event.execute(...args, client))
        .catch(error => logError(`event/${file}`, error));
    };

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
  if (process.env.BOT_DISABLED === "1") {
    // Set on the web host whose IP Discord rate-limits: a second gateway
    // session with the same token makes both bots reconnect forever.
    console.log("[bot] BOT_DISABLED=1 — this instance stays offline by design.");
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

  installHealthWatch();

  loginBusy = true;
  try {
    const blockedFor = await rateLimitRemainingMs();
    if (blockedFor > 0) {
      console.warn(
        `[bot] Discord is rate-limiting this token (~${Math.ceil(blockedFor / 1000)}s). Waiting it out.`
      );
      scheduleReconnect(Math.min(blockedFor + 5_000, 30 * 60 * 1000));
      return client;
    }
    await loginWithTimeout();
  } catch (error) {
    console.error(`[bot] Discord login failed: ${error.message}`);
    if (/\b429\b|rate limit/i.test(error.message)) {
      console.error(
        "[bot] Discord is rate-limiting this bot's token/IP. No code change fixes that — waiting it out."
      );
    } else {
      console.error(
        "[bot] Check DISCORD_TOKEN and that Server Members + Message Content intents are enabled in the Developer Portal."
      );
    }
    // Keep the process alive and retry instead of staying offline until the
    // next Render restart — an offline bot is what makes interactions time out.
    scheduleReconnect();
    return client;
  } finally {
    loginBusy = false;
  }

  return client;
}

function stop() {
  if (stopped) return;
  stopped = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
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

module.exports = { client, start, stop, snapshot };
