"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { ContainerBuilder, MessageFlags } = require("discord.js");
const { BRAND, EMOJI } = require("../config");

function portfolioPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addTextDisplayComponents({
    content: `## ${EMOJI.designer} Portfolio\nHere is some of our best work. You can also view all items on our website.`
  });
  
  const workDir = path.join(__dirname, "../public/assets/work");
  try {
    if (fs.existsSync(workDir)) {
      const files = fs.readdirSync(workDir).filter(f => /\.(png|jpg|jpeg|webp)$/i.test(f));
      if (files.length > 0) {
        // Just show a note or list them
        container.addTextDisplayComponents({
          content: `We have ${files.length} portfolio items loaded on the web server.`
        });
      }
    }
  } catch (e) {}

  return {
    components: [container],
    flags: MessageFlags.Ephemeral
  };
}

module.exports = {
  portfolioPanel,
  handleButton(interaction) {
    if (interaction.customId === "sg:portfolio:view") {
      return interaction.reply(portfolioPanel());
    }
  }
};
