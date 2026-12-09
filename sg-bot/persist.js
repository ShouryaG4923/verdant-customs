"use strict";

/*
 * Remote snapshot storage.
 *
 * Render's free web services have an ephemeral disk, so the JSON file is wiped
 * on every deploy. When REDIS_URL points at a Render Key Value instance the
 * store keeps its file for local development and mirrors every save there.
 */
const KEY = process.env.SG_REDIS_KEY || "sg-bot:data";

async function connect() {
  const url = (process.env.REDIS_URL || "").trim();
  if (!url) return null;

  let createClient;
  try {
    ({ createClient } = require("redis"));
  } catch {
    console.error("[store] REDIS_URL is set but the redis package is not installed.");
    return null;
  }

  const client = createClient({
    url,
    socket: {
      reconnectStrategy: attempt => Math.min(5000, 250 * attempt),
      keepAlive: true,
      connectTimeout: 4000,
    },
  });
  client.on("error", error => console.error(`[store] redis: ${error.message}`));

  try {
    // Never block the bot on a datastore: a slow or blocked connection must
    // fall back to the local file instead of stopping the gateway from booting.
    await Promise.race([
      client.connect(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("connect timed out")), 6000).unref?.()
      ),
    ]);
  } catch (error) {
    console.error(`[store] redis connect failed: ${error.message} - using the local file.`);
    Promise.resolve()
      .then(() => client.disconnect())
      .catch(() => null);
    return null;
  }
  return client;
}

async function boot(store) {
  const client = await connect();
  if (!client) return null;

  try {
    const raw = await client.get(KEY);
    if (raw) {
      store.adoptRemote(JSON.parse(raw));
      const data = store.data;
      console.log(
        `[store] restored ${data.orders.length} order(s), ${data.payments.length} payment(s), ` +
          `${data.support.length} ticket(s) from Key Value.`
      );
    } else {
      console.log("[store] Key Value is empty - starting from the local snapshot.");
      store.save();
    }
  } catch (error) {
    console.error(`[store] restore failed: ${error.message}`);
  }

  store.attachRemote(payload => client.set(KEY, payload));
  return client;
}

async function close(client) {
  if (!client) return;
  try {
    await client.quit();
  } catch {
    /* already closed */
  }
}

module.exports = { boot, close, KEY };
