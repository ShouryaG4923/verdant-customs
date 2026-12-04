"use strict";

/*
 * Discount spin for orders.
 *
 * Only the first N orders (default 5) can spin. Each order gets exactly one
 * spin. Odds follow the Christmas announcement:
 *   5%  → 90%
 *   10% → 9%
 *   50% → 0.0001%
 * The remaining 0.9999% is "no discount" so the odds stay honest.
 *
 * Every order also receives a Christmas-themed freebie.
 */

const { MessageFlags } = require("discord.js");
const db = require("../db");
const { getSetting } = require("../config");
const {
  COLORS,
  brandEmbed,
  discountSpinPanel,
  respond,
  respondError,
  respondSuccess,
} = require("../ui");
const { isStaff, requireStaff } = require("../permissions");
const { logError } = require("../logging");

const OUTCOMES = Object.freeze([
  { discount: 5, weight: 90 },
  { discount: 10, weight: 9 },
  { discount: 50, weight: 0.0001 },
  { discount: 0, weight: 0.9999 },
]);

function slotLimit() {
  const parsed = Number.parseInt(getSetting("discount_spin_slots", "5"), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 5;
}

function freebieText() {
  return (
    getSetting("discount_spin_freebie", "") ||
    "Christmas-themed freebie (designer's choice)"
  );
}

function rollDiscount() {
  const total = OUTCOMES.reduce((sum, outcome) => sum + outcome.weight, 0);
  let roll = Math.random() * total;
  for (const outcome of OUTCOMES) {
    if (roll < outcome.weight) return outcome.discount;
    roll -= outcome.weight;
  }
  return 5;
}

function slotsLeft(guildId) {
  return Math.max(0, slotLimit() - db.discountSpins.count(guildId));
}

function spinningEmbed(value) {
  return brandEmbed({
    title: "🎡 Spinning the wheel…",
    description: `The wheel is turning… **${value}%**\n\n-# Hold tight, Verdant Customs`,
    color: COLORS.deepGreen,
    timestamp: false,
  });
}

function resultEmbed(userId, discount, order, left) {
  const won = discount > 0;
  return brandEmbed({
    title: won ? "🎡 Discount Unlocked!" : "🎡 No Discount This Time",
    description: won
      ? `<@${userId}> spun **${discount}% off** order **${order.ref}**!`
      : `<@${userId}>, the wheel landed on no discount this time — but your Christmas freebie still applies.`,
    fields: [
      { name: "Discount", value: won ? `**${discount}% off**` : "No discount", inline: true },
      { name: "Order", value: `**${order.ref}**`, inline: true },
      { name: "Spins left", value: String(left), inline: true },
      { name: "Christmas freebie", value: freebieText(), inline: false },
    ],
    color: won ? COLORS.brightGreen : COLORS.deepGreen,
  });
}

async function postPanel(interaction) {
  if (!(await requireStaff(interaction))) return;
  if (!interaction.channel || !interaction.channel.isTextBased()) {
    return respondError(interaction, "Use this in a text channel.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    await interaction.channel.send(discountSpinPanel(slotsLeft(interaction.guildId), slotLimit()));
  } catch (error) {
    logError("discount-spin/panel", error);
    return respondError(interaction, "The panel could not be posted. Check my channel permissions.");
  }
  return respondSuccess(interaction, "Discount spin panel posted.");
}

async function handleSpin(interaction) {
  if (!interaction.inGuild() || !interaction.guild) {
    return respondError(interaction, "The discount spin can only be used inside the server.");
  }

  const order = db.orders.latestFor(interaction.guildId, interaction.user.id);
  if (!order) {
    return respondError(
      interaction,
      "You need an order before you can spin. Open an order first, then come back."
    );
  }

  const already = db.discountSpins.forOrder(order.id);
  if (already) {
    return respondError(
      interaction,
      `Order **${order.ref}** already used its spin and won **${already.discount}% off**. One spin per order.`
    );
  }

  if (db.discountSpins.count(interaction.guildId) >= slotLimit()) {
    return respondError(
      interaction,
      `All **${slotLimit()}** discount spins have been claimed. The Christmas freebie still applies to every order.`
    );
  }

  await interaction.deferReply();

  try {
    for (const frame of [25, 10, 50, 5]) {
      await interaction.editReply({ embeds: [spinningEmbed(frame)] });
      await new Promise(resolve => setTimeout(resolve, 650));
    }

    const discount = rollDiscount();
    let spin;
    try {
      spin = db.discountSpins.create({
        guildId: interaction.guildId,
        userId: interaction.user.id,
        orderId: order.id,
        discount,
      });
    } catch (error) {
      logError("discount-spin/save", error);
      return respondError(
        interaction,
        "The spin could not be saved. Please try again in a moment."
      );
    }

    const left = slotsLeft(interaction.guildId);
    await interaction.editReply({ embeds: [resultEmbed(interaction.user.id, spin.discount, order, left)] });
  } catch (error) {
    logError("discount-spin/run", error);
    await respondError(interaction, "Something went wrong while spinning. Please try again.").catch(() => null);
  }
}

async function showMySpin(interaction) {
  if (!interaction.inGuild()) {
    return respondError(interaction, "The discount spin can only be used inside the server.");
  }

  const spin = db.discountSpins.forUser(interaction.guildId, interaction.user.id);
  if (!spin) {
    return respond(
      interaction,
      brandEmbed({
        title: "🎟️ No Spin Yet",
        description: "You have not spun the wheel yet. Place an order, then tap **Spin the Wheel**.",
        color: COLORS.deepGreen,
      })
    );
  }

  const order = db.orders.byId(spin.order_id);
  return respond(
    interaction,
    brandEmbed({
      title: "🎟️ Your Spin",
      description: `Order **${order ? order.ref : spin.order_id}** won **${spin.discount}% off**.`,
      fields: [
        { name: "Discount", value: spin.discount > 0 ? `**${spin.discount}% off**` : "No discount", inline: true },
        { name: "Christmas freebie", value: freebieText(), inline: false },
      ],
      color: COLORS.brightGreen,
    })
  );
}

async function handleStatus(interaction) {
  if (!(await requireStaff(interaction))) return;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const used = db.discountSpins.count(interaction.guildId);
  const limit = slotLimit();
  const recent = db.discountSpins.recent(interaction.guildId, 10);

  const lines = recent.length
    ? recent
        .map(spin => {
          const order = db.orders.byId(spin.order_id);
          const label = spin.discount > 0 ? `**${spin.discount}%**` : "no discount";
          return `• <@${spin.user_id}> · ${order ? `**${order.ref}**` : `order #${spin.order_id}`} · ${label}`;
        })
        .join("\n")
    : "No spins yet.";

  return respond(
    interaction,
    brandEmbed({
      title: "🎡 Discount Spin Status",
      description: `**${used} of ${limit}** spins used this event.`,
      fields: [
        { name: "Spins left", value: String(Math.max(0, limit - used)), inline: true },
        { name: "Christmas freebie", value: freebieText(), inline: false },
        { name: "Recent spins", value: lines, inline: false },
      ],
      color: COLORS.deepGreen,
    })
  );
}

async function handleButton(interaction) {
  const action = interaction.customId.split(":")[1];
  if (action === "start") return handleSpin(interaction);
  if (action === "status") return showMySpin(interaction);
  return undefined;
}

module.exports = {
  postPanel,
  handleButton,
  handleStatus,
  rollDiscount,
  slotsLeft,
};
