"use strict";

const { Events } = require("discord.js");
const store = require("../data");
const ui = require("../ui");
const { logError } = require("../logging");

module.exports = {
  name: Events.GuildMemberAdd,

  async execute(member) {
    try {
      if (member.user.bot) return;
      const layout = store.layout();
      const customerRoleId = layout?.roles?.customer;
      if (customerRoleId) {
        const role = member.guild.roles.cache.get(customerRoleId);
        if (role) await member.roles.add(role, "Automatic customer role").catch(() => null);
      }

      const channelId = layout?.channels?.chat || layout?.channels?.community;
      if (!channelId) return;
      const channel = await member.guild.channels.fetch(channelId).catch(() => null);
      if (!channel?.isTextBased()) return;

      await channel.send(ui.welcomeCard(member, layout));
    } catch (error) {
      logError("guildMemberAdd", error);
    }
  },
};
