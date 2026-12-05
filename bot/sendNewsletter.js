"use strict";

/*
 * Sends the V2 newsletter (Components V2) to the HR channel.
 * Brand: Verdant Customs.
 */
const fs = require("node:fs");
const path = require("node:path");

const envPath = path.join(__dirname, "..", ".env");
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, "utf8").split(/\r?\n/).forEach((l) => {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i.exec(l);
    if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  });
}

const { Client, GatewayIntentBits } = require("discord.js");

const TOKEN = process.env.DISCORD_TOKEN;
const HR_CHANNEL_ID = "1566878348620341399";

if (!TOKEN) {
  console.error("DISCORD_TOKEN missing");
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
});

client.once("ready", async () => {
  try {
    const ch = await client.channels.fetch(HR_CHANNEL_ID);

    const FOOTER = "🌿 Verdant Customs · Details That Defines Style";
    const C = (text) => ({ type: 10, content: text });
    const SEP = () => ({ type: 14, divider: true, spacing: 2 });

    const container = {
      type: 17,
      accent_color: 0x0b3d2e,
      components: [
        C(`🤖 **Newsletter awaiting approval.** Review below, then Approve & Publish or Reject.`),
        SEP(),
        C(`## 🎉 Verdant Customs — Official Opening Announcement\nWe are officially open! We know the server is not yet completed, but our **order**, **support**, and **verification** systems are fully operational.\n\nWe didn't want to delay this project any longer, so we have taken this step to start with a bit of an unfinished server. We are extremely sorry for that.\n\nOur bot developer has assured us the server will be completed by this **weekend**.`),
        SEP(),
        C(`## 🚀 Mass Hiring — Open Now\nVerdant Customs is conducting a mass hiring! We are looking for talent in:\n• Supervisor\n• Client Relations\n• Quality Control\n• Creative Department\n\nApplications open **next weekend**. Submit your application via ticket.`),
        SEP(),
        C(`## 🎄 Christmas Events & Giveaways\nOnce the server is ready and operational on **Monday**:\n• Giveaway: **10k Robux**\n• **5 Uniform Courses** (I'll personally train them)\n• **Nitro Premium** giveaway\n• More big events coming soon for Christmas`),
        SEP(),
        C(`## 🛒 Orders Until Christmas\nAll orders placed until Christmas might get any kind of **freebie** with the order.\n• **First 5 orders** get discounts ranging from **5% up to 50%** (decided by our bot).\n• Each customer gets a random offer:\n  - 5% → 90% chance\n  - 10% → 9% chance\n  - 50% → 0.0001% chance\n• Every order also gets a **Christmas-themed freebie** (designer chooses your freebie).`),
        SEP(),
        C(`## 📚 Design Courses\nCourses are launching soon — stay tuned for announcements.`),
        SEP(),
        C(`Thank you to everyone for sticking with us. We sincerely apologise for the continued delays and inconvenience caused.\n\nKeep an eye out for upcoming announcements — we will be announcing a lot of positions once we see the order traffic.\nPaid ads are going to start soon, so expect many members to join!\n\n**Signed, Daze & SG.**`),
        SEP(),
        C(`-# ${FOOTER}`),
      ],
    };

    const buttons = {
      type: 1,
      components: [
        { type: 2, style: 1, label: "Approve & Publish", emoji: { name: "✅" }, custom_id: "newsletter:approve" },
        { type: 2, style: 4, label: "Reject", emoji: { name: "❌" }, custom_id: "newsletter:reject" },
      ],
    };

    await ch.send({
      components: [container, buttons],
      flags: 32768,
      allowed_mentions: { parse: [] },
    });

    console.log("✅ Sent to HR channel.");
  } catch (e) {
    console.error("Error:", e);
  } finally {
    client.destroy();
    process.exit(0);
  }
});

client.login(TOKEN);
