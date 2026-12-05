"use strict";

const { MessageFlags } = require("discord.js");
const { GUILD_ID } = require("../config");
const store = require("../data");
const ui = require("../ui");
const { isStaff } = require("../permissions");
const { logError, sendLog } = require("../logging");

const GAMEPASS_API = "https://apis.roblox.com/game-passes/v1";
const INVENTORY_API = "https://apis.roblox.com/cloud/v2";

const STAGES = Object.freeze({
  deposit: "Deposit 50%",
  final: "Final 50%",
  full: "Full payment",
});

let poller = null;

function apiKey() {
  return (process.env.ROBLOX_API_KEY || "").trim();
}

function universeId() {
  return (process.env.ROBLOX_UNIVERSE_ID || "").trim();
}

function stageLabel(stage) {
  return STAGES[stage] || STAGES.deposit;
}

function gamepassUrl(id) {
  return `https://www.roblox.com/game-pass/${encodeURIComponent(id)}/`;
}

function parseGamepassId(input) {
  const value = String(input || "").trim();
  if (!value) return "";
  const urlMatch = /game-pass\/(\d+)/i.exec(value);
  if (urlMatch) return urlMatch[1];
  const digits = /^(\d{3,20})$/.exec(value);
  return digits ? digits[1] : "";
}

async function createGamePass({ name, description, price }) {
  const key = apiKey();
  const universe = universeId();
  if (!key || !universe) {
    throw new Error(
      "Automatic game-pass creation is not configured. Add ROBLOX_API_KEY and ROBLOX_UNIVERSE_ID, or pass an existing game-pass link to /pay."
    );
  }

  const form = new FormData();
  form.set("name", String(name).slice(0, 50));
  form.set("description", String(description || "").slice(0, 1000));
  form.set("price", String(Math.max(1, Math.floor(Number(price) || 1))));
  form.set("isForSale", "true");

  const response = await fetch(
    `${GAMEPASS_API}/universes/${encodeURIComponent(universe)}/game-passes`,
    {
      method: "POST",
      headers: { "x-api-key": key },
      body: form,
      signal: AbortSignal.timeout(15000),
    }
  ).catch(error => {
    throw new Error(`The Roblox API could not be reached (${error.message}).`);
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      body?.message ||
      body?.error?.message ||
      body?.errors?.[0]?.message ||
      `Roblox returned HTTP ${response.status}.`;
    throw new Error(message);
  }

  const id = String(body.gamePassId || body.id || "");
  if (!id) throw new Error("Roblox did not return a game pass ID.");

  return {
    id,
    name: body.name || name,
    price: Number(body.priceInformation?.defaultPriceInRobux || price),
  };
}

async function ownsGamePass(robloxUserId, gamepassId) {
  const key = apiKey();
  if (!key) {
    return {
      paid: null,
      error:
        "Automatic payment checks are not configured. Add ROBLOX_API_KEY with the user.inventory-item:read scope, or ask staff to mark it paid.",
    };
  }
  if (!robloxUserId || !gamepassId) {
    return { paid: null, error: "The payment is missing a Roblox account or game pass." };
  }

  const filter = encodeURIComponent(`gamePassIds=${gamepassId}`);
  const response = await fetch(
    `${INVENTORY_API}/users/${encodeURIComponent(robloxUserId)}/inventory-items?filter=${filter}`,
    {
      headers: { "x-api-key": key },
      signal: AbortSignal.timeout(12000),
    }
  ).catch(error => ({ ok: false, status: 0, error }));

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      return {
        paid: null,
        error:
          "The Roblox API key needs the **user.inventory-item:read** scope to check purchases.",
      };
    }
    return { paid: null, error: `Roblox returned HTTP ${response.status}.` };
  }

  const body = await response.json().catch(() => ({}));
  return {
    paid: Array.isArray(body.inventoryItems) && body.inventoryItems.length > 0,
    error: "",
  };
}

async function markPaid(client, payment, confirmedBy = "Roblox") {
  const current = store.paymentById(payment.id);
  if (!current) return null;
  if (current.status === "paid") return current;

  const updated = await store.updatePayment(payment.id, {
    status: "paid",
    paidAt: Date.now(),
    updatedAt: Date.now(),
    confirmedBy,
  });

  if (updated.orderId) {
    const order = store.orderById(updated.orderId);
    if (order) {
      const patch = {
        updatedAt: Date.now(),
        paymentId: updated.id,
        paid: true,
        paidAt: Date.now(),
      };
      if (updated.stage === "deposit") patch.depositPaid = true;
      if (updated.stage === "final" || updated.stage === "full") patch.finalPaid = true;
      await store.updateOrder(order.id, patch);
    }
  }

  const guild = client?.guilds?.cache?.get(GUILD_ID);
  if (guild && updated.channelId && updated.messageId) {
    const channel = await guild.channels.fetch(updated.channelId).catch(() => null);
    const message = channel
      ? await channel.messages.fetch(updated.messageId).catch(() => null)
      : null;
    if (message) {
      const order = updated.orderId ? store.orderById(updated.orderId) : null;
      await message.edit(ui.paymentReceived(updated, order)).catch(error =>
        logError("payments/edit-card", error)
      );
    }
  }

  if (guild) {
    const order = updated.orderId ? store.orderById(updated.orderId) : null;
    if (order?.channelId && order.channelId !== updated.channelId) {
      const channel = await guild.channels.fetch(order.channelId).catch(() => null);
      if (channel?.isTextBased()) {
        await channel.send(ui.paymentReceived(updated, order)).catch(error =>
          logError("payments/order-notice", error)
        );
      }
    }

    const supportersId = store.layout()?.channels?.supporters;
    if (supportersId) {
      const channel = await guild.channels.fetch(supportersId).catch(() => null);
      if (channel?.isTextBased()) {
        await channel.send(ui.paymentThanks(updated)).catch(error =>
          logError("payments/thanks", error)
        );
      }
    }

    await sendLog(
      guild,
      "Payment Received",
      `<@${updated.userId}> paid **${updated.amount} R$** (${stageLabel(
        updated.stage
      )}) for **${updated.service}**.\\nConfirmed by: ${confirmedBy}`
    );
  }

  return updated;
}

async function checkPayment(client, payment, confirmedBy = "Roblox") {
  if (payment.status === "paid") return { paid: true, payment, error: "" };
  const result = await ownsGamePass(payment.robloxUserId, payment.gamepassId);
  if (result.paid) {
    const updated = await markPaid(client, payment, confirmedBy);
    return { paid: true, payment: updated, error: "" };
  }
  return { paid: false, payment, error: result.error };
}

async function createPaymentForCustomer({
  guild,
  customer,
  member,
  amount,
  service = "Clothing design",
  gamepassId = "",
  orderId = null,
  note = "",
  stage = "deposit",
  createdBy,
  channel = null,
}) {
  const verification = store.verification(customer.id);
  if (!verification?.id) {
    throw new Error(
      "That customer has not verified a Roblox account yet. Ask them to verify first so payments can be checked automatically."
    );
  }

  const price = Math.max(1, Math.floor(Number(amount) || 0));
  if (!price) throw new Error("Add a valid payment amount in Robux.");

  const order = orderId ? store.orderById(orderId) : null;
  if (orderId && !order) throw new Error("That order number does not exist.");
  if (order && order.userId !== customer.id) {
    throw new Error("That order belongs to a different customer.");
  }

  const label = `${service}${order ? ` · Order #${ui.pad(order.number)}` : ""}`.slice(0, 50);
  let gamepass = { id: "", name: label, price };
  const existingId = parseGamepassId(gamepassId);

  if (existingId) {
    gamepass = { id: existingId, name: label, price };
  } else {
    gamepass = await createGamePass({
      name: label,
      description: `SG's Studios ${stageLabel(stage).toLowerCase()} for ${customer.username}. ${note}`.slice(
        0,
        1000
      ),
      price,
    });
  }

  const payment = {
    id: store.newId(),
    userId: customer.id,
    customerName: member?.displayName || customer.globalName || customer.username,
    robloxUserId: String(verification.id),
    robloxUsername: verification.username,
    amount: price,
    name: label,
    service,
    stage,
    gamepassId: gamepass.id,
    gamepassUrl: gamepassUrl(gamepass.id),
    orderId: order?.id || null,
    orderNumber: order?.number || null,
    channelId: null,
    messageId: null,
    status: "pending",
    note: String(note || "").slice(0, 300),
    createdBy: createdBy || null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    paidAt: null,
    confirmedBy: null,
  };

  store.addPayment(payment);

  if (channel?.isTextBased()) {
    const message = await channel.send(ui.paymentCard(payment)).catch(error => {
      logError("payments/post-card", error);
      return null;
    });
    if (message) {
      await store.updatePayment(payment.id, {
        channelId: channel.id,
        messageId: message.id,
      });
      payment.channelId = channel.id;
      payment.messageId = message.id;
    }
  }

  return payment;
}

async function cancelPayment(paymentId, client) {
  const payment = store.paymentById(paymentId);
  if (!payment) return null;
  if (payment.status === "paid") return payment;
  const updated = await store.updatePayment(payment.id, {
    status: "cancelled",
    updatedAt: Date.now(),
  });
  if (client && updated.channelId && updated.messageId) {
    const guild = client.guilds.cache.get(GUILD_ID);
    const channel = guild ? await guild.channels.fetch(updated.channelId).catch(() => null) : null;
    const message = channel
      ? await channel.messages.fetch(updated.messageId).catch(() => null)
      : null;
    if (message) await message.edit(ui.paymentCard(updated)).catch(() => null);
  }
  return updated;
}

async function handleButton(interaction) {
  const parts = interaction.customId.split(":");
  const action = parts[2];
  const paymentId = parts[3];

  if (action === "info") {
    return interaction.reply({ ...ui.paymentInfoPanel(), flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
  }

  if (action === "mine") {
    return interaction.reply({
      ...ui.myPaymentsPanel(store.paymentsForUser(interaction.user.id)),
      flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
    });
  }

  const payment = store.paymentById(paymentId);
  if (!payment) {
    return interaction.reply(ui.errorPanel("That payment no longer exists."));
  }

  if (action === "check") {
    if (payment.userId !== interaction.user.id && !isStaff(interaction.member)) {
      return interaction.reply(ui.errorPanel("You can only check your own payment."));
    }
    if (payment.status === "paid") {
      return interaction.reply(ui.successPanel("Already paid", `This payment was confirmed by **${payment.confirmedBy || "staff"}**.`));
    }
    if (payment.status === "cancelled") {
      return interaction.reply(ui.errorPanel("This payment was cancelled. Ask staff for a new one."));
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
    const result = await checkPayment(interaction.client, payment, "Customer check");
    if (result.paid) {
      return interaction.editReply(
        ui.successPanel(
          "Payment received",
          `**${ui.money(payment.amount)} R$** has been confirmed. ${
            payment.stage === "deposit"
              ? "Your deposit is in — work can start."
              : "Your payment is complete."
          }`
        )
      );
    }
    return interaction.editReply(
      ui.errorPanel(
        result.error ||
          "I could not find that game pass in your inventory yet. Give it a minute after purchase, then press **Check Payment** again."
      )
    );
  }

  if (action === "cancel") {
    if (payment.userId !== interaction.user.id && !isStaff(interaction.member)) {
      return interaction.reply(ui.errorPanel("You can only cancel your own payment."));
    }
    if (payment.status === "paid") {
      return interaction.reply(ui.errorPanel("This payment is already paid and cannot be cancelled."));
    }
    const updated = await cancelPayment(payment.id, interaction.client);
    return interaction.reply(
      ui.successPanel("Payment cancelled", `Payment **${ui.money(updated.amount)} R$** is now cancelled.`)
    );
  }

  if (action === "mark") {
    if (!isStaff(interaction.member)) {
      return interaction.reply(ui.errorPanel("Only staff can mark a payment as paid."));
    }
    if (payment.status === "paid") {
      return interaction.reply(ui.errorPanel("This payment is already marked as paid."));
    }
    const updated = await markPaid(interaction.client, payment, `Staff · ${interaction.user.username}`);
    return interaction.reply(
      ui.successPanel(
        "Payment marked paid",
        `**${ui.money(updated.amount)} R$** confirmed for <@${updated.userId}>.`
      )
    );
  }

  return null;
}

async function startPaymentPoller(client) {
  if (poller) return poller;
  const run = async () => {
    if (!client?.isReady()) return;
    const pending = store.pendingPayments();
    if (!pending.length) return;
    let reported = false;
    for (const payment of pending) {
      const result = await checkPayment(client, payment, "Roblox API");
      if (result.error && !reported) {
        reported = true;
        logError("payments/poll", new Error(result.error));
      }
    }
  };
  poller = setInterval(() => run().catch(error => logError("payments/poll", error)), 90 * 1000);
  poller.unref?.();
  setTimeout(() => run().catch(error => logError("payments/poll", error)), 20 * 1000).unref?.();
  return poller;
}

function stopPaymentPoller() {
  if (poller) clearInterval(poller);
  poller = null;
}

module.exports = {
  STAGES,
  apiKey,
  universeId,
  stageLabel,
  gamepassUrl,
  parseGamepassId,
  createGamePass,
  ownsGamePass,
  checkPayment,
  markPaid,
  createPaymentForCustomer,
  cancelPayment,
  handleButton,
  startPaymentPoller,
  stopPaymentPoller,
};
