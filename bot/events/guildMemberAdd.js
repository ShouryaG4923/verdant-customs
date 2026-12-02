"use strict";

const { Events } = require("discord.js");
const welcome = require("../systems/welcome");
const { applyJoinRoles } = require("../systems/joinroles");

module.exports = {
  name: Events.GuildMemberAdd,
  async execute(member) {
    await applyJoinRoles(member);
    return welcome.handleMemberAdd(member);
  },
};
