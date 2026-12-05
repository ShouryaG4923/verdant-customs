"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { SITE } = require("../config");
const ui = require("../ui");
const weblogin = require("../systems/weblogin");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("login")
    .setDescription("Get a one-time code to sign in to the SG's Studios website"),

  async execute(interaction) {
    const code = weblogin.issueCode(interaction.user);
    const url = SITE ? `${SITE}/login?code=${encodeURIComponent(code)}` : "";
    const body = [
      url ? `Open **[${SITE}/login](${url})** to sign in automatically.` : "Open the studio website and enter this code.",
      "",
      `**Code** · \`${code}\``,
      `**Expires** · <t:${Math.floor((Date.now() + weblogin.TTL) / 1000)}:R>`,
      "",
      "-# The code works once. Never share it.",
    ].join("\n");

    await interaction.reply(ui.successPanel("Website login", body));
  },
};
