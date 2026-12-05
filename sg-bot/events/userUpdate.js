"use strict";

const { ContainerBuilder, Events } = require("discord.js");
const { BRAND } = require("../config");
const store = require("../data");
const ui = require("../ui");
const { logError } = require("../logging");

module.exports = {
  name: Events.UserUpdate,

  async execute(oldUser, newUser, client) {
    try {
      if (newUser.bot) return;
      const primary = newUser.primaryGuild;
      if (!primary?.identityEnabled || !primary.identityGuildId) return;

      const before = oldUser.primaryGuild;
      if (before?.identityEnabled && before.identityGuildId === primary.identityGuildId) return;

      const guild = client.guilds.cache.get(primary.identityGuildId);
      if (!guild) return;

      const member = await guild.members.fetch(newUser.id).catch(() => null);
      if (!member) return;

      const layout = store.layout();
      const channel =
        guild.systemChannel ||
        (layout?.channels?.newsletter
          ? guild.channels.cache.get(layout.channels.newsletter)
          : null) ||
        (layout?.channels?.chat ? guild.channels.cache.get(layout.channels.chat) : null);
      if (!channel?.isTextBased()) return;

      const container = new ContainerBuilder().setAccentColor(BRAND.color);
      container.addTextDisplayComponents(
        ui.text(
          `## Thank you for wearing our tag\n${newUser} is now repping **${guild.name}**. We appreciate the support!`
        )
      );
      container.addTextDisplayComponents(ui.text(ui.footer()));
      container.addMediaGalleryComponents(ui.footerGallery());

      await channel.send(
        ui.payload(container, {
          allowedMentions: { users: [newUser.id] },
        })
      );
    } catch (error) {
      logError("userUpdate", error);
    }
  },
};
