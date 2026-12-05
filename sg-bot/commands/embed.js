"use strict";

const { PermissionFlagsBits, SlashCommandBuilder } = require("discord.js");
const embed = require("../systems/embed");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("embed")
    .setDescription("Send a Discohook or Components V2 JSON message")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption(option =>
      option
        .setName("source")
        .setDescription("Discohook share link, raw JSON, or a fenced JSON block")
        .setRequired(false)
    )
    .addAttachmentOption(option =>
      option
        .setName("file")
        .setDescription("A .json file containing the message")
        .setRequired(false)
    ),

  async execute(interaction) {
    return embed.handleCommand(interaction);
  },
};
