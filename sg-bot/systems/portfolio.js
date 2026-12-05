"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  TextDisplayBuilder,
} = require("discord.js");
const { BRAND, EMOJI, SITE } = require("../config");

const WORK_DIR = path.join(__dirname, "../public/assets/work");
const MAX_MEDIA_ITEMS = 10; // Discord limit per media gallery component

function loadWorkImages() {
  try {
    if (!fs.existsSync(WORK_DIR)) return [];
    return fs
      .readdirSync(WORK_DIR)
      .filter(f => /\.(png|jpg|jpeg|webp)$/i.test(f))
      .sort();
  } catch {
    return [];
  }
}

function portfolioPanel() {
  const images = loadWorkImages();
  const container = new ContainerBuilder().setAccentColor(BRAND.color);

  container.addMediaGalleryComponents(bannerGallery());

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `## ${EMOJI.designer} Portfolio\nHere is our past clothing work. More designs are live on our website.`
    )
  );

  if (images.length > 0) {
    const gallery = new MediaGalleryBuilder();
    const shown = images.slice(0, MAX_MEDIA_ITEMS);
    for (const file of shown) {
      gallery.addItems(
        new MediaGalleryItemBuilder().setURL(`${SITE}/assets/work/${file}`)
      );
    }
    container.addMediaGalleryComponents(gallery);

    if (images.length > MAX_MEDIA_ITEMS) {
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `…and ${images.length - MAX_MEDIA_ITEMS} more designs live on our website.`
        )
      );
    }
  } else {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent("No portfolio images loaded yet.")
    );
  }

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`-# ${BRAND.footer}`)
  );
  container.addMediaGalleryComponents(footerGallery());

  return {
    components: [container],
    flags: MessageFlags.Ephemeral,
  };
}

function bannerGallery() {
  return new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL(BRAND.banner)
  );
}

function footerGallery() {
  return new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL(BRAND.footerImage)
  );
}

module.exports = {
  portfolioPanel,
  handleButton(interaction) {
    if (interaction.customId === "sg:portfolio:view") {
      return interaction.reply(portfolioPanel());
    }
  },
};