"use strict";

const db = require("../db");
const {
  isValidHttpUrl,
  portfolioControls,
  portfolioEmbed,
  respondError,
  respondSuccess,
} = require("../ui");
const { isStaff } = require("../permissions");

const PAGE_SIZE = 1;

async function addFromCommand(interaction, { title, category, imageUrl, description }) {
  if (!isStaff(interaction.member)) {
    return respondError(interaction, "Only staff can add portfolio pieces.");
  }

  const cleanTitle = String(title || "").trim();
  const cleanCategory = String(category || "").trim();
  const cleanImage = String(imageUrl || "").trim();
  const cleanDescription = String(description || "").trim();

  if (!cleanTitle || cleanTitle.length > 100) {
    return respondError(interaction, "The title must be between 1 and 100 characters.");
  }
  if (!cleanCategory || cleanCategory.length > 50) {
    return respondError(interaction, "The category must be between 1 and 50 characters.");
  }
  if (!isValidHttpUrl(cleanImage)) {
    return respondError(interaction, "The image URL must be a valid **http://** or **https://** link.");
  }
  if (cleanDescription.length > 1000) {
    return respondError(interaction, "The description must be 1,000 characters or fewer.");
  }

  db.portfolio.add({
    guildId: interaction.guildId,
    title: cleanTitle,
    category: cleanCategory,
    imageUrl: cleanImage,
    description: cleanDescription,
    createdBy: interaction.user.id,
  });

  await respondSuccess(
    interaction,
    `Added **${cleanTitle}** to the portfolio under **${cleanCategory}**.`
  );
}

function renderPage(guildId, category, page) {
  const total = db.portfolio.count(guildId, category);
  if (!total) return null;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const items = db.portfolio.page(guildId, category, PAGE_SIZE, (safePage - 1) * PAGE_SIZE);
  const item = items[0];
  if (!item) return null;
  return {
    total,
    totalPages,
    page: safePage,
    payload: {
      embeds: [portfolioEmbed(item, { page: safePage, totalPages, category })],
      components: [portfolioControls(safePage, totalPages)],
    },
  };
}

async function showFromCommand(interaction, categoryInput) {
  const category = String(categoryInput || "").trim() || null;
  const rendered = renderPage(interaction.guildId, category, 1);

  if (!rendered) {
    return respondError(
      interaction,
      category
        ? `There are no portfolio pieces in **${category}** yet.`
        : "The portfolio is empty. Staff can add pieces with `/portfolio add`."
    );
  }

  await interaction.reply(rendered.payload);
}

async function handleButton(interaction) {
  const page = Number.parseInt(interaction.customId.split(":")[2], 10);
  if (!Number.isFinite(page)) {
    return respondError(interaction, "That portfolio page is not valid.");
  }

  const viewing = interaction.message.embeds[0]?.fields?.find(field => field.name === "Viewing")?.value;
  const category = !viewing || viewing === "All categories" ? null : viewing;
  const rendered = renderPage(interaction.guildId, category, page);

  if (!rendered) {
    return respondError(interaction, "That portfolio page is no longer available.");
  }

  await interaction.update(rendered.payload);
}

module.exports = { addFromCommand, showFromCommand, handleButton };
