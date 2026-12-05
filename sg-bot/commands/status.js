"use strict";

const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { SERVICES, SERVICE_STATUS } = require("../config");
const { requireStaff } = require("../permissions");
const store = require("../data");
const ui = require("../ui");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("status")
    .setDescription("Set the availability of a service")
    .addStringOption(option =>
      option
        .setName("service")
        .setDescription("Which service to update")
        .setRequired(true)
        .addChoices(...SERVICES.map(service => ({ name: service.label, value: service.key })))
    )
    .addStringOption(option =>
      option
        .setName("status")
        .setDescription("New status")
        .setRequired(true)
        .addChoices(
          ...Object.entries(SERVICE_STATUS).map(([value, meta]) => ({
            name: `${meta.emoji} ${meta.label}`,
            value,
          }))
        )
    ),

  async execute(interaction) {
    if (!(await requireStaff(interaction))) return;
    const serviceKey = interaction.options.getString("service", true);
    const status = interaction.options.getString("status", true);
    const service = SERVICES.find(item => item.key === serviceKey);

    store.setServiceStatus(serviceKey, status);

    const panel = store.panel("status");
    if (panel?.channelId && panel?.messageId) {
      const channel = await interaction.guild.channels.fetch(panel.channelId).catch(() => null);
      const message = channel
        ? await channel.messages.fetch(panel.messageId).catch(() => null)
        : null;
      if (message) {
        const payload = ui.statusBoard(store.serviceStatus());
        await message
          .edit({ components: payload.components, allowedMentions: payload.allowedMentions })
          .catch(() => null);
      }
    }

    await interaction.reply(
      ui.successPanel(
        "Status updated",
        `**${service?.label || serviceKey}** is now **${SERVICE_STATUS[status]?.label || status}**.`
      )
    );
  },
};
