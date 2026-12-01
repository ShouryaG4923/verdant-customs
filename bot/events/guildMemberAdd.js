"use strict";

const { Events } = require("discord.js");
const welcome = require("../systems/welcome");

module.exports = {
  name: Events.GuildMemberAdd,
  execute(member) {
    return welcome.handleMemberAdd(member);
  },
};
