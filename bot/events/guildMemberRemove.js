"use strict";

const { Events } = require("discord.js");
const welcome = require("../systems/welcome");

module.exports = {
  name: Events.GuildMemberRemove,
  execute(member) {
    return welcome.handleMemberRemove(member);
  },
};
