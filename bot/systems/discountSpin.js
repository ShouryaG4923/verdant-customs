"use strict";

/*
 * Community discount spin.
 *
 * - Staff post the panel with /spin panel.
 * - Only members with the Community Member role can spin.
 * - One try per member, enforced by a unique index in the database.
 * - Odds: 5% → 90%, 10% → 9%, 50% → 0.0001%, no discount → 0.9999%.
 * - Every order still gets a Christmas-themed freebie.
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
const { hasRole, requireStaff } = require("../permissions");
const { resolveRole, FALLBACK } = require("./joinroles");
const { logError } = require("../logging");

const E = Object.freeze({
  tree: "<:xmas_tree:1577577994052968560>",
  gift: "<:xmas_gift:1577577812989050900>",
  giftBullet: "<:xmas_gift_bullet:1577935375911882893>",
  star: "<:xmas_star:1577577981251944508>",
  starBullet: "<:xmas_star_bullet:1577935447307591803>",
  candy: "<:xmas_candy:1577577784040103936>",
  ornament: "<:xmas_ornament:1577577915749638204>",
  snowflake: "<:xmas_snowflake:1577577962755072102>",
  snowflakeBullet: "<:xmas_snowflake_bullet:1577935438331510934>",
  bell: "<:xmas_bell:1577577760581353515>",
  sparkle: "<:xmas_sparkle:1577577976474763264>",
  member: "<:member:1577592952883253270>",
  calendar: "<:xmas_calendar:1577577775144116224>",
  wreath: "<:xmas_wreath:1577577998117507082>",
});

const OUTCOMES = Object.freeze([
  { discount: 5, weight: 90 },
  { discount: 10, weight: 9 },
  { discount: 50, weight: 0.0001 },
  { discount: 0, weight: 0.9999 },
]);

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

function communityRole(guild) {
  if (!guild) return null;
  return resolveRole(guild, "community_role", FALLBACK.community);
}

function spinningEmbed(value) {
  return brandEmbed({
    title: `${E.tree} Spinning the wheel…`,
    description: `${E.snowflake} The wheel is turning… **${value}%**\n\n-# ${E.sparkle} Hold tight, Verdant Customs`,
    color: COLORS.deepGreen,
    timestamp: false,
  });
}

function resultEmbed(userId, discount) {
  const won = discount > 0;
  return brandEmbed({
    title: won ? `${E.tree} Discount Unlocked!` : `${E.tree} No Discount This Time`,
    description: won
      ? `<@${userId}> spun **${discount}% off**! ${E.sparkle}`
      : `<@${userId}>, the wheel landed on no discount this time — but your Christmas freebie still applies. ${E.snowflake}`,
    fields: [
      {
        name: `${E.ornament} Discount`,
        value: won ? `**${discount}% off**` : "No discount",
        inline: true,
      },
      {
        name: `${E.member} Your try`,
        value: "Used",
        inline: true,
      },
      {
        name: `${E.gift} Christmas freebie`,
        value: `${freebieText()}\nGiven at the end of your order.`,
        inline: false,
      },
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
    await interaction.channel.send(discountSpinPanel());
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

  const role = communityRole(interaction.guild);
  if (!role) {
    return respondError(
      interaction,
      "The Community Member role could not be found. Ask an administrator to set it up."
    );
  }
  if (!hasRole(interaction.member, role.id)) {
    return respondError(
      interaction,
      `Only <@&${role.id}> members can spin the wheel.`
    );
  }

  const already = db.discountSpins.forUser(interaction.guildId, interaction.user.id);
  if (already) {
    return respondError(
      interaction,
      `You already used your one spin and won **${already.discount}% off**. One try per member.`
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
        discount,
      });
    } catch (error) {
      logError("discount-spin/save", error);
      const existing = db.discountSpins.forUser(interaction.guildId, interaction.user.id);
      if (existing) {
        return respondError(
          interaction,
          `You already used your one spin and won **${existing.discount}% off**. One try per member.`
        );
      }
      return respondError(
        interaction,
        "The spin could not be saved. Please try again in a moment."
      );
    }

    await interaction.editReply({ embeds: [resultEmbed(interaction.user.id, spin.discount)] });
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
        title: `${E.star} No Spin Yet`,
        description: `${E.snowflake} You have not spun the wheel yet. Tap **Spin the Wheel** to use your one try.`,
        color: COLORS.deepGreen,
      })
    );
  }

  return respond(
    interaction,
    brandEmbed({
      title: `${E.star} Your Spin`,
      description: `You won **${spin.discount}% off**.`,
      fields: [
        {
          name: `${E.ornament} Discount`,
          value: spin.discount > 0 ? `**${spin.discount}% off**` : "No discount",
          inline: true,
        },
        {
          name: `${E.gift} Christmas freebie`,
          value: `${freebieText()}\nGiven at the end of your order.`,
          inline: false,
        },
      ],
      color: COLORS.brightGreen,
    })
  );
}

async function handleStatus(interaction) {
  if (!(await requireStaff(interaction))) return;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const used = db.discountSpins.count(interaction.guildId);
  const recent = db.discountSpins.recent(interaction.guildId, 10);

  const lines = recent.length
    ? recent
        .map(spin => {
          const label = spin.discount > 0 ? `**${spin.discount}%**` : "no discount";
          return `${E.giftBullet} <@${spin.user_id}> · ${label}`;
        })
        .join("\n")
    : "No spins yet.";

  return respond(
    interaction,
    brandEmbed({
      title: `${E.tree} Discount Spin Status`,
      description: `**${used}** community spin${used === 1 ? "" : "s"} claimed.`,
      fields: [
        { name: `${E.member} One try per member`, value: "Enforced automatically", inline: true },
        {
          name: `${E.gift} Christmas freebie`,
          value: `${freebieText()}\nGiven at the end of the order.`,
          inline: false,
        },
        { name: `${E.snowflake} Recent spins`, value: lines, inline: false },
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
};
