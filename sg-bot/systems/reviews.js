"use strict";

const {
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
} = require("discord.js");
const store = require("../data");
const ui = require("../ui");
const { EMOJI } = require("../config");
const { isStaff } = require("../permissions");
const { logError, sendLog } = require("../logging");

function reviewRoleIds() {
  const layout = store.layout();
  return [layout?.roles?.customer, layout?.roles?.verified].filter(Boolean);
}

function canReview(member) {
  if (!member) return false;
  if (isStaff(member)) return true;
  const ids = reviewRoleIds();
  if (!ids.length) return true;
  return ids.some(id => member.roles.cache.has(id));
}

function buildReviewModal(order) {
  const modal = new ModalBuilder()
    .setCustomId(order ? `sg:review:modal:${order.id}` : "sg:review:modal")
    .setTitle("Submit Review");

  const designerMenu = new UserSelectMenuBuilder()
    .setCustomId("reviewdesigner")
    .setPlaceholder("Select the designer")
    .setRequired(true)
    .setMaxValues(1);
  if (order?.designerId && typeof designerMenu.setDefaultUsers === "function") {
    designerMenu.setDefaultUsers(order.designerId);
  }

  const productInput = new TextInputBuilder()
    .setCustomId("reviewProduct")
    .setPlaceholder("RP uniform, race uniform, staff uniform…")
    .setRequired(true)
    .setStyle(TextInputStyle.Short)
    .setMaxLength(100);
  if (order?.serviceLabel) productInput.setValue(order.serviceLabel.slice(0, 100));

  const ratingMenu = new StringSelectMenuBuilder()
    .setCustomId("reviewRating")
    .setPlaceholder("Select rating")
    .setRequired(true)
    .addOptions(
      ...[1, 2, 3, 4, 5].map(value =>
        new StringSelectMenuOptionBuilder()
          .setLabel(String(value))
          .setValue(String(value))
          .setEmoji(value >= 4 ? EMOJI.xmas_star : "☆")
      )
    );

  const feedbackInput = new TextInputBuilder()
    .setCustomId("reviewFeedback")
    .setPlaceholder("Your feedback about this designer")
    .setRequired(true)
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(1000);

  modal.addLabelComponents(
    label =>
      label
        .setLabel("Designer")
        .setUserSelectMenuComponent(designerMenu),
    label =>
      label
        .setLabel("Product")
        .setTextInputComponent(productInput),
    label =>
      label
        .setLabel("Rating")
        .setStringSelectMenuComponent(ratingMenu),
    label =>
      label
        .setLabel("Feedback")
        .setTextInputComponent(feedbackInput)
  );

  return modal;
}

async function startCommand(interaction) {
  if (!interaction.inGuild() || !interaction.guild) {
    return interaction.reply(ui.errorPanel("Reviews can only be submitted inside the server."));
  }
  if (!canReview(interaction.member)) {
    return interaction.reply(
      ui.errorPanel("You need the **Customer** role before leaving a review. Place an order first.")
    );
  }

  const orders = store.completedUnreviewed(interaction.user.id);
  if (!orders.length) {
    return interaction.reply(
      ui.errorPanel(
        "You have no completed orders waiting for a review. Once an order is completed, you can review it here."
      )
    );
  }
  if (orders.length === 1) {
    return interaction.showModal(buildReviewModal(orders[0]));
  }
  return interaction.reply(ui.reviewSelectPanel(orders));
}

async function handleOrderButton(interaction) {
  const orderId = interaction.customId.split(":")[3];
  const order = store.orderById(orderId);
  if (!order) {
    return interaction.reply(ui.errorPanel("That order no longer exists."));
  }
  if (order.userId !== interaction.user.id) {
    return interaction.reply(ui.errorPanel("You can only review your own order."));
  }
  if (order.status !== "completed") {
    return interaction.reply(ui.errorPanel("You can only review a completed order."));
  }
  if (order.reviewed) {
    return interaction.reply(ui.errorPanel("This order has already been reviewed."));
  }
  return interaction.showModal(buildReviewModal(order));
}

async function handleSelect(interaction) {
  const order = store.orderById(interaction.values[0]);
  if (!order || order.userId !== interaction.user.id) {
    return interaction.reply(ui.errorPanel("That order could not be found."));
  }
  if (order.status !== "completed" || order.reviewed) {
    return interaction.reply(ui.errorPanel("That order is not available for review."));
  }
  return interaction.showModal(buildReviewModal(order));
}

async function handleModal(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });

  const orderId = interaction.customId.split(":")[3] || null;
  const order = orderId ? store.orderById(orderId) : null;

  if (orderId) {
    if (!order) {
      return interaction.editReply(ui.errorPanel("That order no longer exists."));
    }
    if (order.userId !== interaction.user.id) {
      return interaction.editReply(ui.errorPanel("You can only review your own order."));
    }
    if (order.status !== "completed") {
      return interaction.editReply(ui.errorPanel("You can only review a completed order."));
    }
    if (order.reviewed) {
      return interaction.editReply(ui.errorPanel("This order has already been reviewed."));
    }
  }

  const designer =
    interaction.fields.getSelectedUsers("reviewdesigner")?.first() || null;
  const product = interaction.fields.getTextInputValue("reviewProduct").trim();
  const rawRating = interaction.fields.getStringSelectValues("reviewRating")[0];
  const rating = Math.min(Math.max(parseInt(rawRating, 10) || 1, 1), 5);
  const note = interaction.fields.getTextInputValue("reviewFeedback").trim();

  if (!product || note.length < 3) {
    return interaction.editReply(
      ui.errorPanel("Please add a product and a short review before submitting.")
    );
  }

  const review = {
    id: store.newId(),
    orderId: order?.id || null,
    userId: interaction.user.id,
    author: interaction.user.username,
    designerId: designer?.id || order?.designerId || null,
    product,
    serviceLabel: product,
    rating,
    text: note,
    createdAt: Date.now(),
    avatar: interaction.user.displayAvatarURL({ size: 256 }),
  };

  store.addReview(review);
  if (order) {
    await store.updateOrder(order.id, { reviewed: true, reviewId: review.id, updatedAt: Date.now() });
  }

  const reviewsChannelId = store.layout()?.channels?.feedback || "";
  if (reviewsChannelId) {
    const channel = await interaction.guild.channels.fetch(reviewsChannelId).catch(() => null);
    if (channel?.isTextBased()) {
      await channel.send(ui.reviewCard(review)).catch(error => logError("reviews/post", error));
    }
  }

  await interaction.editReply(ui.reviewThanks(review, reviewsChannelId));
  await sendLog(
    interaction.guild,
    "Review Submitted",
    `<@${review.userId}> rated **${rating}/5** for **${product}**${
      review.designerId ? ` · designer <@${review.designerId}>` : ""
    }.`
  );
}

async function handleButton(interaction) {
  if (interaction.customId === "sg:review:start") return startCommand(interaction);
  return null;
}

module.exports = {
  startCommand,
  handleButton,
  handleSelect,
  handleModal,
  handleOrderButton,
};
