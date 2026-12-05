"use strict";

const { ContainerBuilder } = require("discord.js");
const { BRAND } = require("./config");
const store = require("./data");
const ui = require("./ui");

function logError(context, error) {
  console.error(`[${context}]`, error?.stack || error);
}

async function sendLog(guild, title, body, color = BRAND.color) {
  if (!guild) return;
  const channelId = store.layout()?.channels?.botLogs || store.layout()?.channels?.commands;
  if (!channelId) return;

  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased()) return;

  const container = new ContainerBuilder().setAccentColor(color);
  container.addTextDisplayComponents(ui.text(`## ${title}\n${body}`));
  container.addTextDisplayComponents(ui.text(ui.footer()));
  container.addMediaGalleryComponents(ui.footerGallery());

  await channel.send(ui.payload(container)).catch(error => logError("logging/send", error));
}

module.exports = { logError, sendLog };
