"use strict";

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  EmbedBuilder,
  MessageFlags,
  SeparatorBuilder,
  TextDisplayBuilder,
} = require("discord.js");

const db = require("./db");
const { getSetting } = require("./config");
const COLORS = { deepGreen: 0x0b3d2e, brightGreen: 0x3ddb5d };

function brandImageUrl() {
  const url = (getSetting("banner_url", "") || "").trim();
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function bannerUrl() {
  return brandImageUrl();
}

function footerLine() {
  return `🌿 Verdant Customs · Details That Defines Style`;
}

function newsletterContent() {
  const banner = bannerUrl();

  const introEmbed = new EmbedBuilder()
    .setTitle("🎉 Verdant Customs — Official Opening Announcement")
    .setDescription(
      "We are officially open! We know the server is not yet completed, but our **order**, **support**, and **verification** systems are fully operational.\n\n" +
      "We didn't want to delay this project any longer, so we have taken this step to start with a bit of an unfinished server. We are extremely sorry for that.\n\n" +
      "Our bot developer has assured us the server will be completed by this **weekend**."
    )
    .setColor(COLORS.deepGreen)
    .setTimestamp();

  if (banner) introEmbed.setImage(banner);

  const hiringEmbed = new EmbedBuilder()
    .setTitle("🚀 Mass Hiring — Open Now")
    .setDescription(
      "Verdant Customs is conducting a mass hiring! We are looking for talent in:\n" +
      "• Supervisor\n" +
      "• Client Relations\n" +
      "• Quality Control\n" +
      "• Creative Department\n\n" +
      "Applications open **next weekend**. Submit your application via ticket."
    )
    .setColor(COLORS.deepGreen);

  const eventsEmbed = new EmbedBuilder()
    .setTitle("🎄 Christmas Events & Giveaways")
    .setDescription(
      "Once the server is ready and operational on **Monday**:\n" +
      "• Giveaway: **10k Robux**\n" +
      "• **5 Uniform Courses** (I'll personally train them)\n" +
      "• **Nitro Premium** giveaway\n" +
      "• More big events coming soon for Christmas"
    )
    .setColor(COLORS.deepGreen);

  const ordersEmbed = new EmbedBuilder()
    .setTitle("🛒 Orders Until Christmas")
    .setDescription(
      "All orders placed until Christmas might get any kind of **freebie** with the order.\n" +
      "• **First 5 orders** get discounts ranging from **5% up to 50%** (decided by our bot).\n" +
      "• Each customer gets a random offer:\n" +
      "  - 5% → 90% chance\n" +
      "  - 10% → 9% chance\n" +
      "  - 50% → 0.0001% chance\n" +
      "• Every order also gets a **Christmas-themed freebie** (designer chooses your freebie)."
    )
    .setColor(COLORS.deepGreen);

  const coursesEmbed = new EmbedBuilder()
    .setTitle("📚 Design Courses")
    .setDescription(
      "Courses are launching soon — stay tuned for announcements."
    )
    .setColor(COLORS.deepGreen);

  const closingEmbed = new EmbedBuilder()
    .setDescription(
      "Thank you to everyone for sticking with us. We sincerely apologise for the continued delays and inconvenience caused.\n\n" +
      "Keep an eye out for upcoming announcements — we will be announcing a lot of positions once we see the order traffic.\n" +
      "Paid ads are going to start soon, so expect many members to join!\n\n" +
      "**Signed, Daze & SG.**"
    )
    .setColor(COLORS.brightGreen)
    .setTimestamp();

  const container = new ContainerBuilder().setAccentColor(COLORS.deepGreen);

  const divider = () => new SeparatorBuilder().setSpacing(2).setDivider(true);

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `## 🎉 Verdant Customs — Official Opening Announcement\n${introEmbed.data.description}`
    )
  );
  if (banner) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`![Verdant Customs banner](${banner})`)
    );
  }

  container.addSeparatorComponents(divider());

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `## 🚀 Mass Hiring — Open Now\n${hiringEmbed.data.description}`
    )
  );

  container.addSeparatorComponents(divider());

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `## 🎄 Christmas Events & Giveaways\n${eventsEmbed.data.description}`
    )
  );

  container.addSeparatorComponents(divider());

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `## 🛒 Orders Until Christmas\n${ordersEmbed.data.description}`
    )
  );

  container.addSeparatorComponents(divider());

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `## 📚 Design Courses\n${coursesEmbed.data.description}`
    )
  );

  container.addSeparatorComponents(divider());

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(closingEmbed.data.description)
  );

  container.addSeparatorComponents(divider());

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`-# ${footerLine()}`)
  );

  const components = [container];

  return {
    embeds: [
      introEmbed,
      hiringEmbed,
      eventsEmbed,
      ordersEmbed,
      coursesEmbed,
      closingEmbed,
    ],
    components,
  };
}

module.exports = {
  newsletterContent,
  footerLine,
};
