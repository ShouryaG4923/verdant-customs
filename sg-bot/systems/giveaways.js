"use strict";

const { ContainerBuilder, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle, TextDisplayBuilder, TextComponent } = require("discord.js");
const { BRAND, EMOJI } = require("../config");

class Giveaway {
  constructor(id, prize, duration, channel, interaction) {
    this.id = id;
    this.prize = prize;
    this.duration = duration;
    this.channel = channel;
    this.interaction = interaction;
    this.createdAt = Date.now();
    this.expiresAt = Date.now() + (duration * 24 * 60 * 60 * 1000);
    this.winner = null;
    this.participants = new Set();
  }

  async start() {
    // Create the initial giveaway embed
    const embed = this.createEmbed();
    
    // Send it to the channel
    if (this.channel) {
      await this.channel.send({ embeds: [embed] });
    }
  }

  createEmbed() {
    const builder = new ContainerBuilder().setAccentColor(BRAND.color);
    
    builder.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `🎁 **${this.prize} R$ Giveaway**\n\n` +
        `Duration: ${this.duration} days\n\n` +
        `✅ **Rules:**\n` +
        `• Must have 50+ valid messages (not spam)\n` +
        `• Must be in Verdant Customs server\n` +
        `• Must have 3+ friends in server\n\n` +
        `🏆 Winner announced in <#${this.channel?.id ?? 'general'}>`
      )
    );

    builder.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `• Must have sent 50+ valid messages (not spam) in whole server\n` +
        `• Must be part of https://www.roblox.com/communities/44727467/Verdant-Customs#!/about\n` +
        `• Must have invited 3+ friends to the server (manual verification)` +
        `• Winner decided by staff at backend`
      )
    );

    return builder.toJSON();
  }
}

module.exports = { Giveaway };