"use strict";

const { Events, REST, Routes } = require("discord.js");
const { env, BRAND } = require("../config");
const { applyPresence } = require("../systems/customisation");
const giveaways = require("../systems/giveaways");
const activity = require("../systems/activity");
const reminders = require("../systems/reminders");
const { logError } = require("../logging");

async function registerCommands(client) {
  const body = [...client.commands.values()].map(command => command.data.toJSON());
  if (!body.length) return;

  const rest = new REST({ version: "10" }).setToken(env.token);

  if (env.guildId) {
    try {
      await rest.put(Routes.applicationGuildCommands(client.user.id, env.guildId), { body });
      console.log(`[commands] Registered ${body.length} guild command(s) in ${env.guildId}.`);
      return;
    } catch (error) {
      console.error(`[commands] Guild registration failed: ${error.message}`);
      console.error("[commands] Falling back to global registration.");
    }
  }

  try {
    await rest.put(Routes.applicationCommands(client.user.id), { body });
    console.log(
      `[commands] Registered ${body.length} global command(s). Global commands can take up to an hour to appear.`
    );
  } catch (error) {
    console.error(`[commands] Global registration failed: ${error.message}`);
  }
}

async function execute(client) {
  console.log(`[ready] Logged in as ${client.user.tag} (${client.user.id}).`);
  console.log(`[ready] Serving ${client.guilds.cache.size} guild(s).`);
  if (env.clientId !== client.user.id) {
    console.warn(
      `[ready] CLIENT_ID (${env.clientId}) does not match the logged-in application (${client.user.id}). Check your .env file.`
    );
  }
  applyPresence(client);

  try {
    await registerCommands(client);
  } catch (error) {
    logError("ready/register-commands", error);
  }

  try {
    await giveaways.restore(client);
  } catch (error) {
    logError("ready/restore-giveaways", error);
  }

  try {
    reminders.restore(client);
  } catch (error) {
    logError("ready/restore-reminders", error);
  }

  activity.backfill(client).catch(error => logError("ready/activity-backfill", error));

  console.log(`[ready] ${BRAND.name} is online. ${BRAND.tagline}`);
}

module.exports = { name: Events.ClientReady, once: true, execute };
