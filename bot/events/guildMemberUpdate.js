"use strict";

const { Events } = require("discord.js");
const { COLORS, brandEmbed, truncate } = require("../ui");
const { generalLog, logError } = require("../logging");

function listRoles(roles) {
  if (!roles.size) return "None";
  return truncate(
    [...roles.values()]
      .slice(0, 10)
      .map(role => `<@&${role.id}>`)
      .join(", "),
    1024
  );
}

module.exports = {
  name: Events.GuildMemberUpdate,
  async execute(oldMember, newMember) {
    if (!newMember.guild || newMember.user.bot) return;

    const added = newMember.roles.cache.filter(role => !oldMember.roles.cache.has(role.id));
    const removed = oldMember.roles.cache.filter(role => !newMember.roles.cache.has(role.id));
    if (!added.size && !removed.size) return;

    try {
      await generalLog(
        newMember.guild,
        brandEmbed({
          title: "Member Roles Updated",
          description: `${newMember} had their roles updated.`,
          thumbnail: newMember.user.displayAvatarURL({ size: 256 }),
          fields: [
            {
              name: "Member",
              value: `${newMember.user.tag} (${newMember.id})`,
              inline: true,
            },
            { name: "Roles added", value: listRoles(added), inline: false },
            { name: "Roles removed", value: listRoles(removed), inline: false },
          ],
          color: COLORS.deepGreen,
        })
      );
    } catch (error) {
      logError("events/guildMemberUpdate", error);
    }
  },
};
