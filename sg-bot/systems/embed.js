"use strict";

const { MessageFlags, PermissionFlagsBits } = require("discord.js");
const ui = require("../ui");
const { logError } = require("../logging");

function extractMessage(json) {
  if (json?.messages && Array.isArray(json.messages)) {
    return json.messages[0]?.data || json.messages[0];
  }
  if (json?.data?.messages && Array.isArray(json.data.messages)) {
    return json.data.messages[0]?.data || json.data.messages[0];
  }
  if (json?.data && typeof json.data === "object") return json.data;
  return json;
}

async function fetchDiscohook(url) {
  const parsed = new URL(url);
  const hosts = new Set(["discohook.app", "share.discohook.app", "discohook.org"]);
  if (!hosts.has(parsed.hostname)) return null;

  if (parsed.hostname === "share.discohook.app") {
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10000) });
    const location = response.headers.get("location");
    if (!location) throw new Error("That Discohook share link did not redirect.");
    return fetchDiscohook(location);
  }

  const data = parsed.searchParams.get("data");
  if (data) {
    const decoded = Buffer.from(data + "===", "base64url").toString("utf8");
    return extractMessage(JSON.parse(decoded));
  }

  const share = parsed.searchParams.get("share");
  if (share) {
    const response = await fetch(`https://discohook.app/api/v1/share/${encodeURIComponent(share)}`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Discohook returned ${response.status}.`);
    return extractMessage(await response.json());
  }

  throw new Error("That Discohook link has no message data.");
}

function buildPayload(message) {
  if (!message || typeof message !== "object") {
    throw new Error("That source is not a message object.");
  }

  const components = Array.isArray(message.components) ? message.components : [];
  const embeds = Array.isArray(message.embeds) ? message.embeds : [];
  const flags = Number(message.flags) || 0;
  const isV2 =
    (flags & MessageFlags.IsComponentsV2) !== 0 ||
    components.some(component => component?.type === 17);

  if (isV2) {
    if (!components.length) throw new Error("That Components V2 message has no components.");
    return {
      isV2: true,
      skippedLegacy: Boolean(message.content || embeds.length),
      payload: {
        components,
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { parse: [] },
      },
    };
  }

  const payload = {
    components,
    embeds,
    allowedMentions: { parse: [] },
  };
  if (typeof message.content === "string" && message.content.length) {
    payload.content = message.content;
  }
  if (!payload.content && !payload.embeds.length && !payload.components.length) {
    throw new Error("That message has no content, embeds or components.");
  }
  return { isV2: false, skippedLegacy: false, payload };
}

async function handleCommand(interaction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
    return interaction.reply(ui.errorPanel("You need **Manage Messages** to use `/embed`."));
  }
  if (!interaction.channel?.isTextBased()) {
    return interaction.reply(ui.errorPanel("This command only works in a text channel."));
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });

  try {
    const attachment = interaction.options.getAttachment("file");
    let source = interaction.options.getString("source") || "";

    if (attachment) {
      if (attachment.size > 1024 * 1024) {
        throw new Error("That file is larger than 1 MB.");
      }
      const response = await fetch(attachment.url, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error(`Could not download the attachment (${response.status}).`);
      source = await response.text();
    }

    source = source
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();

    if (!source) {
      throw new Error("Attach a JSON file or paste a Discohook link / JSON source.");
    }

    let message;
    if (/^https?:\/\//i.test(source)) {
      message = await fetchDiscohook(source);
      if (!message) throw new Error("That link is not a Discohook share link.");
    } else {
      message = extractMessage(JSON.parse(source));
    }

    const { payload, isV2, skippedLegacy } = buildPayload(message);
    await interaction.channel.send(payload);

    await interaction.editReply(
      ui.successPanel(
        "Message sent",
        isV2
          ? `Components V2 message posted.${skippedLegacy ? " Legacy content/embeds were skipped." : ""}`
          : "Message posted."
      )
    );
  } catch (error) {
    logError("embed", error);
    await interaction.editReply(ui.errorPanel(`Could not send that message: ${error.message}`));
  }
}

module.exports = {
  handleCommand,
  buildPayload,
  fetchDiscohook,
  extractMessage,
};
