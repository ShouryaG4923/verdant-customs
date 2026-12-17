"use strict";

const { Events } = require("discord.js");
const music = require("../systems/music");

module.exports = {
  name: Events.VoiceStateUpdate,
  execute(oldState, newState, client) {
    music.handleVoiceStateUpdate(oldState, newState, client);
  },
};
