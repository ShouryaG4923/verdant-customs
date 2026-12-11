"use strict";

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} = require("discord.js");

const {
  BRAND,
  EMOJI,
  GUILD_ID,
  PRICE,
  PAYMENT_SPLIT,
  REVISIONS,
  SERVICES,
  SERVICE_STATUS,
  BUNDLES,
  ADDONS,
  SITE,
} = require("./config");

const V2_FLAGS = MessageFlags.IsComponentsV2;

function payload(container, extra = {}) {
  return {
    components: [container],
    flags: V2_FLAGS,
    allowedMentions: { parse: [] },
    ...extra,
  };
}

function ephemeral(container, extra = {}) {
  return {
    components: [container],
    flags: V2_FLAGS | MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
    ...extra,
  };
}

function asEphemeral(message) {
  return { ...message, flags: (message.flags || 0) | MessageFlags.Ephemeral };
}

function divider() {
  return new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
}

function text(content) {
  return new TextDisplayBuilder().setContent(content);
}

function row(...components) {
  return new ActionRowBuilder().addComponents(...components);
}

function button(customId, label, style = ButtonStyle.Secondary, opts = {}) {
  const builder = new ButtonBuilder()
    .setCustomId(customId)
    .setLabel(label)
    .setStyle(style);
  if (opts.emoji) builder.setEmoji(opts.emoji);
  if (opts.disabled) builder.setDisabled(true);
  return builder;
}

function linkButton(label, url, emoji) {
  const builder = new ButtonBuilder()
    .setLabel(label)
    .setStyle(ButtonStyle.Link)
    .setURL(url);
  if (emoji) builder.setEmoji(emoji);
  return builder;
}

function clean(value, max = 1000) {
  return String(value ?? "").replace(/```/g, "'''").slice(0, max);
}

function money(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value ?? "—");
  return number.toLocaleString("en-US");
}

function stars(rating) {
  const value = Math.max(0, Math.min(5, Number(rating) || 0));
  return "★".repeat(value) + "☆".repeat(5 - value);
}

function pad(number) {
  return String(Number(number) || 0).padStart(4, "0");
}

function timestamp(ms) {
  return `<t:${Math.floor(Number(ms) / 1000)}:f>`;
}

function channelUrl(guildId, channelId) {
  return `https://discord.com/channels/${guildId}/${channelId}`;
}

const STATUS = Object.freeze({
  pending: { label: "Pending", emoji: EMOJI.dot, color: BRAND.amber },
  claimed: { label: "Claimed", emoji: EMOJI.activity, color: BRAND.blue },
  in_progress: { label: "In Progress", emoji: EMOJI.fire, color: BRAND.amber },
  completed: { label: "Completed", emoji: EMOJI.check, color: BRAND.green },
  cancelled: { label: "Cancelled", emoji: EMOJI.cross, color: BRAND.red },
  closed: { label: "Closed", emoji: EMOJI.cross, color: BRAND.dark },
});

function statusMeta(status) {
  return STATUS[status] || STATUS.pending;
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

function section(content, accessory) {
  const builder = new SectionBuilder().addTextDisplayComponents(text(content));
  if (typeof accessory === "string") {
    builder.setThumbnailAccessory(new ThumbnailBuilder().setURL(accessory));
  } else if (accessory?.button) {
    builder.setButtonAccessory(accessory.button);
  } else if (accessory?.thumbnail) {
    builder.setThumbnailAccessory(new ThumbnailBuilder().setURL(accessory.thumbnail));
  }
  return builder;
}

function footer(extra) {
  return `-# ${BRAND.footer}${extra ? ` · ${extra}` : ""}`;
}

function sheetContainer({
  title,
  intro = [],
  sections = [],
  menu = null,
  actions = [],
  note = "",
  accent = BRAND.color,
  banner = true,
  gallery = true,
}) {
  const container = new ContainerBuilder().setAccentColor(accent);
  if (banner) container.addMediaGalleryComponents(bannerGallery());
  const head = [`## ${title}`, ...intro].filter(Boolean).join("\n");
  if (head) container.addTextDisplayComponents(text(head));
  for (const section of sections) {
    container.addSeparatorComponents(divider());
    const body = Array.isArray(section.body) ? section.body.join("\n") : section.body;
    container.addTextDisplayComponents(text(`### ${section.title}\n${body}`));
  }
  if (menu) {
    container.addActionRowComponents(
      menu instanceof ActionRowBuilder ? menu : row(menu)
    );
  }
  for (const actionRow of actions) {
    if (actionRow.length) container.addActionRowComponents(row(...actionRow));
  }
  container.addTextDisplayComponents(text(footer(note)));
  if (gallery) container.addMediaGalleryComponents(footerGallery());
  return container;
}

/**
 * Shared layout for every public panel:
 * banner → heading + intro → sections → menu → button rows → footer strip.
 */
function sheet(options) {
  return payload(sheetContainer(options));
}

/** One tidy line for a labelled block: "**Label** — what it means". */
function item(label, text) {
  return `**${label}** — ${text}`;
}

/**
 * Everything a customer can raise a ticket about. The key is stored on the
 * ticket so staff can see the topic before they even open the channel.
 */
const SUPPORT_CATEGORIES = Object.freeze([
  {
    key: "order",
    label: "Order help",
    description: "Changes, delivery or a problem with your order",
    emoji: EMOJI.orderstatus,
  },
  {
    key: "payment",
    label: "Payment or purchase",
    description: "A game pass that is not showing, refunds or receipts",
    emoji: EMOJI.ticket,
  },
  {
    key: "package",
    label: "Package or download",
    description: "Files, bundles or a download that will not open",
    emoji: EMOJI.plus,
  },
  {
    key: "account",
    label: "Account or verification",
    description: "Roblox linking, roles or account access",
    emoji: EMOJI.verified,
  },
  {
    key: "partnership",
    label: "Partnership",
    description: "Groups, collabs and sponsored work",
    emoji: EMOJI.staffteam,
  },
  {
    key: "report",
    label: "Report a concern",
    description: "Report a member, a designer or a bad experience",
    emoji: EMOJI.warning,
  },
  {
    key: "general",
    label: "General question",
    description: "Anything not covered above",
    emoji: EMOJI.info,
  },
]);

function supportCategory(key) {
  return SUPPORT_CATEGORIES.find(category => category.key === key) || null;
}

function supportMenu(customId = "sg:support:menu") {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(customId)
    .setPlaceholder("Choose a topic…")
    .setMinValues(1)
    .setMaxValues(1);
  for (const category of SUPPORT_CATEGORIES) {
    menu.addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel(category.label)
        .setDescription(category.description.slice(0, 100))
        .setValue(category.key)
        .setEmoji(category.emoji)
    );
  }
  return row(menu);
}

function serviceSelect(customId = "sg:order:service") {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(customId)
    .setPlaceholder("Browse our services…")
    .setMinValues(1)
    .setMaxValues(1);
  for (const service of SERVICES) {
    menu.addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel(service.label)
        .setDescription(service.description.slice(0, 100))
        .setValue(service.key)
        .setEmoji(service.emoji)
    );
  }
  return row(menu);
}

function statusLines(statusMap) {
  const icons = {
    open: EMOJI.active,
    delayed: EMOJI.warning,
    closed: EMOJI.cross,
  };
  return SERVICES.map(service => {
    const status = SERVICE_STATUS[statusMap[service.key]] || SERVICE_STATUS.open;
    return `${icons[statusMap[service.key]] || EMOJI.dot} **${service.label}** · ${status.label}`;
  }).join("\n");
}

/* ------------------------------------------------------------------ panels */

function dashboardPanel(layout, statusMap) {
  const infoMenu = new StringSelectMenuBuilder()
    .setCustomId("sg:home:info")
    .setPlaceholder("Server information")
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel("Guidelines")
        .setDescription("How we keep SG's Studios friendly")
        .setValue("guidelines")
        .setEmoji(EMOJI.news),
      new StringSelectMenuOptionBuilder()
        .setLabel("Purchase Terms")
        .setDescription("Payment, delivery and refunds")
        .setValue("terms")
        .setEmoji(EMOJI.ticket),
      new StringSelectMenuOptionBuilder()
        .setLabel("How to Order")
        .setDescription("Step-by-step ordering guide")
        .setValue("howto")
        .setEmoji(EMOJI.info),
      new StringSelectMenuOptionBuilder()
        .setLabel("Verification")
        .setDescription("Verify your Roblox account")
        .setValue("verify")
        .setEmoji(EMOJI.verified)
    );

  return sheet({
    title: `${EMOJI.founder} Home`,
    intro: [
      `Welcome to **${BRAND.name}** — a clothing design studio that works one order at a time.`,
      "Custom RP, race and staff uniforms, designed to your reference and standards.",
    ],
    sections: [
      {
        title: `${EMOJI.check} Start here`,
        body: [
          item("1", "Verify your Roblox account with **Link Roblox**."),
          item("2", "Open **Services** and pick a design."),
          item("3", "Send your brief and reference — a private ticket opens."),
        ],
      },
      {
        title: `${EMOJI.info} The basics`,
        body: [
          item("Pricing", `uniforms **${PRICE}**, tax on top.`),
          item("Payment", `${PAYMENT_SPLIT}. Tax is paid on top.`),
          item("Revisions", REVISIONS),
        ],
      },
    ],
    menu: infoMenu,
    actions: [
      [
        button("sg:order:start", "Start Order", ButtonStyle.Primary, { emoji: EMOJI.ticket }),
        button("sg:services", "Services", ButtonStyle.Secondary, { emoji: EMOJI.designer }),
        button("sg:support:start", "Support", ButtonStyle.Secondary, { emoji: EMOJI.support }),
      ],
      [
        button("sg:verify:start", "Link Roblox", ButtonStyle.Secondary, { emoji: EMOJI.verified }),
        button("sg:prices:view", "Pricing", ButtonStyle.Secondary, { emoji: EMOJI.orderstatus }),
        linkButton("Our Site", SITE, EMOJI.arrow),
      ],
    ],
    note: "Read the guidelines before ordering",
  });
}

function storePanel() {
  const menu = new StringSelectMenuBuilder()
    .setCustomId("sg:store:select")
    .setPlaceholder("View products…")
    .setMinValues(1)
    .setMaxValues(1);
  for (const service of SERVICES) {
    menu.addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel(`${service.label} · ${service.price}`.slice(0, 100))
        .setDescription(service.description.slice(0, 100))
        .setValue(service.key)
        .setEmoji(service.emoji)
    );
  }

  return sheet({
    title: `${EMOJI.ticket} Store`,
    intro: [
      "RP, race and staff uniforms plus bundles — designed to order, paid in Robux through the studio's profile.",
    ],
    sections: [
      {
        title: `${EMOJI.info} How it works`,
        body: [
          item("1", "Verify your Roblox account once with **Link Roblox**."),
          item("2", "Pick a service below and press **Start Order**."),
          item("3", "Pay the 50% deposit by game pass — we design and deliver in your ticket."),
        ],
      },
    ],
    menu,
    actions: [
      [
        button("sg:pay:mine", "My Purchases", ButtonStyle.Primary, { emoji: EMOJI.customer }),
        button("sg:order:start", "Start Order", ButtonStyle.Secondary, { emoji: EMOJI.ticket }),
        button("sg:prices:view", "Price Guide", ButtonStyle.Secondary, { emoji: EMOJI.orderstatus }),
      ],
      [
        button("sg:verify:start", "Link Roblox", ButtonStyle.Secondary, { emoji: EMOJI.verified }),
        linkButton("Our Site", SITE, EMOJI.designer),
      ],
    ],
    note: "One service per ticket · tax added on top",
  });
}

function statusBlocks(statusMap) {
  const map = statusMap || {};
  const icons = { open: EMOJI.active, delayed: EMOJI.warning, closed: EMOJI.cross };
  return SERVICES.map(service => {
    const key = map[service.key] || "open";
    const status = SERVICE_STATUS[key] || SERVICE_STATUS.open;
    return [
      `${service.emoji} **${service.label}** · ${icons[key] || EMOJI.dot} ${status.label}`,
      `-# ${service.description}`,
    ].join("\n");
  }).join("\n");
}

function orderPanel(layout, statusMap) {
  return sheet({
    title: `${EMOJI.designer} Services`,
    intro: [
      "Our uniforms are built to order — RP, race and staff sets, each one designed to your reference and standards.",
      "Pick a service below to begin. A private ticket opens with a designer, and nothing is charged until you approve the quote.",
    ],
    sections: [
      {
        title: `${EMOJI.orderstatus} Service Status`,
        body: statusBlocks(statusMap),
      },
      {
        title: `${EMOJI.info} Before Ordering`,
        body: [
          item("Payment upfront", "work starts once the 50% deposit clears."),
          item("Respect", "treat the team politely. Abusive tickets are closed."),
          item("Delays", "timings are estimates and can shift with the queue."),
        ],
      },
    ],
    menu: serviceSelect(),
    actions: [
      [
        button("sg:prices:view", "Pricing", ButtonStyle.Primary, { emoji: EMOJI.orderstatus }),
        button("sg:terms", "Terms", ButtonStyle.Secondary, { emoji: EMOJI.ticket }),
        button("sg:order:queue", "Queue", ButtonStyle.Secondary, { emoji: EMOJI.activity }),
      ],
    ],
    note: "By requesting a service you agree to the purchase terms",
  });
}

function supportersPanel(orders) {
  const recent = (orders || [])
    .filter(order => order.status === "completed")
    .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
    .slice(0, 10);

  return sheet({
    title: `${EMOJI.xmas_heart} Supporters`,
    intro: [
      "Thank you to every customer who has trusted SG's Studios with their clothing. Your support keeps the studio going.",
    ],
    sections: [
      {
        title: `${EMOJI.check} Recent supporters`,
        body: recent.length
          ? recent.map(
              order =>
                `${EMOJI.xmas_heart} <@${order.userId}> · **${clean(order.serviceLabel, 60)}** · ${timestamp(
                  order.updatedAt || order.createdAt
                )}`
            )
          : "No completed orders yet. Be the first to order and see your name here.",
      },
    ],
    note: "Completed orders only",
  });
}

function newsletterPanel() {
  return sheet({
    title: `${EMOJI.news} Newsletter`,
    intro: ["Studio news, theme updates and open positions — all in one place."],
    sections: [
      {
        title: `${EMOJI.xmas_snowflake} Holiday theme`,
        body: "SG's Studios is dressed for the season. Expect festive colours, snow and a warm welcome all December.",
      },
      {
        title: `${EMOJI.staff} Staff positions`,
        body: "We are looking for clothing designers to join the team. Open a ticket if you are interested — joining the team unlocks Robux bonuses for our highest-performing designers.",
      },
      {
        title: `${EMOJI.orderstatus} Order status`,
        body: `All uniforms are open · RP **150 R$** · Race **200 R$** · Staff **150 R$** (+ tax)`,
      },
    ],
    actions: [
      [
        button("sg:careers:apply", "Apply", ButtonStyle.Primary, { emoji: EMOJI.staff }),
        button("sg:order:start", "Start Order", ButtonStyle.Secondary, { emoji: EMOJI.ticket }),
      ],
    ],
  });
}

function guidelinesPanel() {
  return sheet({
    title: `${EMOJI.news} Guidelines`,
    intro: ["These rules keep SG's Studios a calm place to work and order. They apply to everyone."],
    sections: [
      {
        title: `${EMOJI.check} Behaviour`,
        body: [
          item("Respect", "no harassment, discrimination or drama."),
          item("No staff pings", "the team is notified when you open a ticket."),
          item("Patience", "no reply for 24 hours may close a ticket automatically."),
        ],
      },
      {
        title: `${EMOJI.ticket} Tickets`,
        body: [
          item("One order per ticket", "keep the conversation in one place."),
          item("Stay on topic", "off-topic tickets may be closed."),
          item("Consequences", "breaking these rules or the terms can close a ticket with no refund."),
        ],
      },
    ],
    actions: [
      [
        button("sg:terms", "Purchase Terms", ButtonStyle.Primary, { emoji: EMOJI.ticket }),
        button("sg:howto", "How to Order", ButtonStyle.Secondary, { emoji: EMOJI.info }),
      ],
    ],
  });
}

function termsPanel() {
  return sheet({
    title: `${EMOJI.ticket} Terms of Service`,
    intro: [
      "By ordering or buying from SG's Studios you agree to these terms. These are the main points — anything unclear can be confirmed in your ticket before you pay.",
    ],
    sections: [
      {
        title: `${EMOJI.ticket} Payment & refunds`,
        body: [
          item("Upfront", "payment is required before work begins. RP and Staff uniforms are **150 R$**, Race uniforms **200 R$**, tax on top."),
          item("Customer orders", "full refund until work starts, none after."),
          item("Packages", "refund only if the file is broken or wrong and we cannot fix it."),
          item("Chargebacks", "a chargeback ends in a permanent ban from the server."),
        ],
      },
      {
        title: `${EMOJI.check} Your order`,
        body: [
          item("Revisions", `${REVISIONS}. Changes to the request itself may cost extra.`),
          item("Delivery", "times are estimates, not guarantees."),
          item("Inactivity", "3 days without a reply and we may cancel the order."),
          item("References", "we match the reference you approve, not a later idea."),
        ],
      },
      {
        title: `${EMOJI.designer} Usage`,
        body: [
          item("Your work", "use, edit, share or resell the design you paid for."),
          item("Credit", "never claim that you made our work."),
          item("Resale", "do not resell SG's Studios designs as your own catalogue."),
        ],
      },
    ],
    actions: [
      [
        button("sg:guidelines", "Guidelines", ButtonStyle.Secondary, { emoji: EMOJI.news }),
        button("sg:howto", "How to Order", ButtonStyle.Secondary, { emoji: EMOJI.info }),
        button("sg:services", "Services", ButtonStyle.Primary, { emoji: EMOJI.designer }),
      ],
    ],
    note: "Terms apply to every order and package",
  });
}

function howToOrderPanel() {
  return sheet({
    title: `${EMOJI.info} How to Order`,
    intro: ["Seven steps from first message to finished files. Nothing is charged until you approve the quote."],
    sections: [
      {
        title: `${EMOJI.check} The steps`,
        body: [
          item("01", "Verify your Roblox username with **Link Roblox**."),
          item("02", "Pick a uniform — RP **150 R$**, Race **200 R$**, Staff **150 R$**, tax on top."),
          item("03", "Send your details and a clear reference image or link."),
          item("04", "Pay the **50% deposit** — work starts once it clears."),
          item("05", `Approve the design — **${REVISIONS}** are included.`),
          item("06", "Pay the remaining **50%** and receive your files."),
          item("07", "Leave a review in the feedback channel."),
        ],
      },
    ],
    actions: [
      [
        button("sg:verify:start", "Link Roblox", ButtonStyle.Primary, { emoji: EMOJI.verified }),
        button("sg:order:start", "Start Order", ButtonStyle.Secondary, { emoji: EMOJI.ticket }),
        button("sg:terms", "Terms", ButtonStyle.Secondary, { emoji: EMOJI.info }),
      ],
    ],
    note: "Keep one order per ticket",
  });
}

function queuePanel(orders) {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  const open = orders || [];
  container.addTextDisplayComponents(
    text(
      open.length
        ? [
            `## ${EMOJI.orderstatus} Order Queue · ${open.length}`,
            ...open.slice(0, 15).map(order => {
              const meta = statusMeta(order.status);
              return `${meta.emoji} **#${pad(order.number)}** · ${clean(
                order.serviceLabel,
                50
              )} · <@${order.userId}> · <#${order.channelId}>`;
            }),
          ].join("\n")
        : `## ${EMOJI.orderstatus} Order Queue\nThere are no open orders right now.`
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return payload(container);
}

function userInfoPanel(order, member, stats) {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  const joined = member?.joinedTimestamp ? timestamp(member.joinedTimestamp) : "Unknown";
  container.addSectionComponents(
    section(
      [
        `## ${EMOJI.customer} User Information`,
        `**Customer** · <@${order.userId}>`,
        `**User ID** · \`${order.userId}\``,
        `**Roblox** · \`${clean(order.roblox, 60)}\``,
        `**Joined** · ${joined}`,
        "",
        `**Orders** · ${stats?.orders ?? 1}`,
        `**Completed** · ${stats?.completed ?? 0}`,
        `**Reviews** · ${stats?.reviews ?? 0}`,
      ].join("\n"),
      order.avatar || BRAND.logo
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return payload(container);
}

function newsletterPost({ title, body, authorId }) {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addTextDisplayComponents(
    text(`## ${EMOJI.announcements} ${clean(title, 100)}\n${clean(body, 3000)}`)
  );
  container.addTextDisplayComponents(
    text(`-# Posted by <@${authorId}> · ${timestamp(Date.now())}`)
  );
  container.addMediaGalleryComponents(footerGallery());
  return payload(container, { allowedMentions: { parse: [] } });
}

function purchaseThanks(order) {
  return sheet({
    title: `${EMOJI.xmas_heart} Thanks For Purchasing — <@${order.userId}>`,
    intro: [
      `Thank you <@${order.userId}> for ordering **${clean(order.serviceLabel, 100)}**. We appreciate your purchase and hope you enjoy your design.`,
    ],
    accent: BRAND.green,
    gallery: true,
    note: "Your support keeps the studio going",
  });
}

function welcomeCard(member, layout) {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addSectionComponents(
    section(
      [
        `# ${EMOJI.member} Welcome in — ${member}`,
        `Welcome to **${BRAND.name}**, your go-to clothing design studio.`,
        "Take a look at the home channel, read the guidelines and verify your Roblox username to unlock orders.",
        "We are excited to have you here.",
      ].join("\n"),
      member.displayAvatarURL({ size: 256 })
    )
  );
  const homeChannel = layout?.channels?.home;
  if (homeChannel) {
    container.addActionRowComponents(
      row(linkButton("Home", channelUrl(GUILD_ID, homeChannel), EMOJI.arrow))
    );
  }
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container, { allowedMentions: { users: [member.id] } });
}

function statusBoard(statusMap) {
  return sheet({
    title: `${EMOJI.orderstatus} Order Status`,
    intro: ["Current availability for every SG's Studios service."],
    sections: [
      { title: `${EMOJI.info} Services`, body: statusBlocks(statusMap) },
      {
        title: `${EMOJI.support} Support`,
        body: "Need help? Open a support ticket and pick a topic — a private channel opens with the team.",
      },
    ],
    actions: [
      [
        button("sg:order:start", "Order", ButtonStyle.Primary, { emoji: EMOJI.ticket }),
        button("sg:support:start", "Support", ButtonStyle.Secondary, { emoji: EMOJI.support }),
        button("sg:services", "Services", ButtonStyle.Secondary, { emoji: EMOJI.designer }),
      ],
    ],
    note: `Updated ${timestamp(Date.now())} · /status changes it`,
  });
}

function verifyPanel(dockUrl = "") {
  const startButton = dockUrl
    ? linkButton("Verify with Dock", dockUrl, EMOJI.verified)
    : button("sg:verify:start", "Verify with Dock", ButtonStyle.Primary, { emoji: EMOJI.verified });

  return sheet({
    title: `${EMOJI.verified} Verification`,
    intro: [
      `All members verify their Roblox account before ordering. **${BRAND.name}** uses **Dock Systems** to link Discord and Roblox securely.`,
      "Verification takes about a minute and unlocks orders, tickets and reviews.",
    ],
    sections: [
      {
        title: `${EMOJI.check} What you need`,
        body: [
          item("A Roblox account", "the one you want orders delivered to."),
          item("Dock Systems", "the link opens in your browser and never asks for a password in Discord."),
        ],
      },
    ],
    actions: [
      [
        startButton,
        button("sg:verify:check", "Check Verification", ButtonStyle.Success, { emoji: EMOJI.check }),
        linkButton("Dock Account", "https://docksys.xyz/account", EMOJI.activity),
      ],
    ],
    note: "Never share your password or Roblox cookie",
  });
}

/** Dock's hosted verification page for this member. No password ever touches Discord. */
function verificationStart(url, note = "") {
  const container = new ContainerBuilder().setAccentColor(BRAND.green);
  container.addSectionComponents(
    section(
      [
        `## ${EMOJI.verified} Verify with Dock`,
        "Dock links your Discord account to Roblox on its own secure page.",
        "Open the link, finish the steps there, then press **Check Verification**.",
        note ? `\n${note}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      BRAND.logo
    )
  );
  container.addActionRowComponents(
    row(
      linkButton("Open Dock Verification", url, EMOJI.activity),
      button("sg:verify:check", "Check Verification", ButtonStyle.Success, { emoji: EMOJI.check })
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function verificationConfirm(user) {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addSectionComponents(
    section(
      [
        `## ${EMOJI.warning} Existing Linked Account`,
        `You're currently linked to **${user.displayName}** (${user.username}).`,
        "",
        `ID: ${user.id}`,
        "",
        "Starting a new verification will replace this link. Continue?",
      ].join("\n"),
      user.avatar
    )
  );
  container.addActionRowComponents(
    row(
      linkButton("Change Account", "https://docksys.xyz/account", EMOJI.activity),
      button(`sg:verify:continue:${user.id}`, "Continue", ButtonStyle.Success)
    )
  );
  return ephemeral(container);
}

function reviewPanel() {
  return sheet({
    title: `${EMOJI.xmas_star} Reviews`,
    intro: [
      "Ordered from SG's Studios? Share your experience with the community. Reviews help other customers and help us keep improving every order.",
    ],
    sections: [
      {
        title: `${EMOJI.news} How it works`,
        body: [
          item("1", "Press **Leave a Review**."),
          item("2", "Pick the completed order you want to review."),
          item("3", "Rate it from **1 to 5** and write a short review."),
        ],
      },
    ],
    actions: [
      [
        button("sg:review:start", "Leave a Review", ButtonStyle.Success, { emoji: EMOJI.xmas_star }),
        button("sg:portfolio:view", "Portfolio", ButtonStyle.Secondary, { emoji: EMOJI.designer }),
      ],
    ],
    accent: BRAND.amber,
    note: "Completed orders only · one review per order",
  });
}

function pricesPanel() {
  return sheet({
    title: `💰 Price Guide`,
    intro: ["Clothing pricing — Roblox tax is added on top. Bulk orders get a discount."],
    sections: [
      {
        title: `${EMOJI.orderstatus} Clothing`,
        body: SERVICES.map(service => `${service.emoji} **${service.label}** · ${service.price}`),
      },
      {
        title: `${EMOJI.ticket} Payment`,
        body: [item("Split", PAYMENT_SPLIT), item("Revisions", REVISIONS)],
      },
    ],
    actions: [
      [
        button("sg:order:start", "Start Order", ButtonStyle.Primary, { emoji: EMOJI.ticket }),
        button("sg:verify:start", "Verify", ButtonStyle.Secondary, { emoji: EMOJI.verified }),
        button("sg:pack:menu", "Packages", ButtonStyle.Secondary, { emoji: EMOJI.plus }),
      ],
    ],
    note: "Prices in Robux (R$) · custom quotes in your ticket",
  });
}

function servicePickerPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addTextDisplayComponents(
    text(`## ${EMOJI.ticket} Start an order\nPick the service you need — the next step asks for your brief.`)
  );
  container.addActionRowComponents(serviceSelect());
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function bundleByKey(key) {
  return BUNDLES.find(bundle => bundle.key === key) || null;
}

/** Marketplace catalogue: bundles, prices and add-ons. */
function packagesPanel() {
  const bundleSections = BUNDLES.map(bundle => ({
    title: `${bundle.emoji} ${bundle.label}${bundle.popular ? " · most popular" : ""}`,
    body: [
      `**${bundle.price}** · ${bundle.days} · ${bundle.revisions}`,
      `-# ${bundle.tagline}`,
    ],
  }));

  return sheet({
    title: `${EMOJI.ticket} Packages`,
    intro: [
      "Every bundle includes the design files, a private ticket with your designer and progress updates. Tax is added on top.",
    ],
    sections: [
      ...bundleSections,
      {
        title: `${EMOJI.plus} Add-ons`,
        body: ADDONS.map(addon => `${item(addon.label, `${addon.price} · ${addon.note}`)}`),
      },
    ],
    actions: [
      BUNDLES.map(bundle =>
        button(`sg:pack:view:${bundle.key}`, bundle.short, ButtonStyle.Secondary, {
          emoji: bundle.emoji,
        })
      ),
      [
        button("sg:order:start", "Order", ButtonStyle.Primary, { emoji: EMOJI.ticket }),
        button("sg:prices:view", "Price Guide", ButtonStyle.Secondary, { emoji: EMOJI.orderstatus }),
      ],
    ],
    note: "Prices in Robux (R$) · tax added on top",
  });
}

/** Detail card for one bundle, shown privately. */
function bundlePanel(bundle) {
  if (!bundle) return errorPanel("That bundle is no longer available.");
  const container = new ContainerBuilder().setAccentColor(bundle.popular ? BRAND.amber : BRAND.color);
  container.addTextDisplayComponents(
    text(
      [
        `## ${bundle.emoji} ${bundle.label}`,
        `**${bundle.price}** · ${bundle.days} · ${bundle.revisions}`,
        `-# ${bundle.tagline}`,
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(bundle.includes.map(line => `• ${line}`).join("\n"))
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(`-# ${PAYMENT_SPLIT} · Prices in Robux, tax on top.`)
  );
  container.addActionRowComponents(
    row(
      button(`sg:pack:order:${bundle.key}`, "Order this bundle", ButtonStyle.Success, {
        emoji: EMOJI.ticket,
      }),
      button("sg:pack:menu", "All packages", ButtonStyle.Secondary, { emoji: EMOJI.arrow })
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function reviewSelectPanel(orders) {
  const container = new ContainerBuilder().setAccentColor(BRAND.amber);
  container.addTextDisplayComponents(
    text(`## ${EMOJI.xmas_star} Choose an order\nPick the completed order you want to review.`)
  );
  const menu = new StringSelectMenuBuilder()
    .setCustomId("sg:review:select")
    .setPlaceholder("Choose a completed order…")
    .setMinValues(1)
    .setMaxValues(1);
  for (const order of orders.slice(0, 25)) {
    menu.addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel(`#${pad(order.number)} · ${clean(order.serviceLabel, 70)}`.slice(0, 100))
        .setDescription(`Completed ${timestamp(order.updatedAt || order.createdAt)}`.slice(0, 100))
        .setValue(order.id)
        .setEmoji(EMOJI.orderstatus)
    );
  }
  container.addActionRowComponents(row(menu));
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function taxPanel({ amount, pct, fee, net, grossUp, grossFee, grossNet }) {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.info} Roblox Tax Calculator`,
        `**Input amount** · ${money(amount)} R$`,
        `**Tax (${pct}%)** · ${money(fee)} R$`,
        `**You receive** · ${money(net)} R$`,
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `To receive exactly **${money(amount)} R$**, the buyer must pay **${money(grossUp)} R$**.`,
        `-# That covers ${money(grossFee)} R$ tax and leaves ${money(grossNet)} R$.`,
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer("Roblox marketplace fee")));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

/* ------------------------------------------------------------- order cards */

function orderButtons(order) {
  const id = order.id;
  const staff = [];
  const manage = [];
  if (order.status === "pending") {
    staff.push(button(`sg:order:claim:${id}`, "Claim Order", ButtonStyle.Success, { emoji: EMOJI.helper }));
    staff.push(button(`sg:order:cancel:${id}`, "Cancel", ButtonStyle.Danger, { emoji: EMOJI.cross }));
  } else if (order.status === "claimed") {
    staff.push(button(`sg:order:startwork:${id}`, "Start Work", ButtonStyle.Primary, { emoji: EMOJI.designer }));
    staff.push(button(`sg:order:complete:${id}`, "Complete", ButtonStyle.Success, { emoji: EMOJI.check }));
    staff.push(button(`sg:order:cancel:${id}`, "Cancel", ButtonStyle.Danger, { emoji: EMOJI.cross }));
  } else if (order.status === "in_progress") {
    staff.push(button(`sg:order:complete:${id}`, "Complete", ButtonStyle.Success, { emoji: EMOJI.check }));
    staff.push(button(`sg:order:cancel:${id}`, "Cancel", ButtonStyle.Danger, { emoji: EMOJI.cross }));
  } else if (order.status === "completed") {
    manage.push(
      button(
        `sg:order:review:${id}`,
        order.reviewed ? "Reviewed" : "Leave Review",
        order.reviewed ? ButtonStyle.Secondary : ButtonStyle.Success,
        { emoji: EMOJI.xmas_star, disabled: Boolean(order.reviewed) }
      )
    );
  }
  if (!["completed", "cancelled", "closed"].includes(order.status)) {
    manage.push(button(`sg:order:edit:${id}`, "Edit Details", ButtonStyle.Secondary, { emoji: EMOJI.news }));
  }
  manage.push(button(`sg:order:info:${id}`, "User Information", ButtonStyle.Secondary, { emoji: EMOJI.customer }));
  if (order.status !== "closed") {
    manage.push(button(`sg:order:close:${id}`, "Close", ButtonStyle.Danger, { emoji: EMOJI.muted }));
  }
  const rows = [];
  if (staff.length) rows.push(row(...staff));
  if (manage.length) rows.push(row(...manage));
  return rows;
}

function orderCard(order) {
  const meta = statusMeta(order.status);
  const container = new ContainerBuilder().setAccentColor(meta.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addSectionComponents(
    section(
      [
        `# ${EMOJI.ticket} Order — <@${order.userId}>`,
        "Your order is open. A designer will reply here shortly.",
        "Keep your details current with **Edit Details** below.",
      ].join("\n"),
      order.avatar || BRAND.logo
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `### ${EMOJI.news} Ticket Guidelines`,
        item("No pings", "staff are already notified."),
        item("Be patient", "one designer handles your ticket."),
        item("Stay active", "24 hours without a reply may close the ticket."),
        item("Terms", "breaking them may close the ticket with no refund."),
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  const details = [
    `### ${EMOJI.orderstatus} Order Details`,
    `**Order** · #${pad(order.number)}`,
    `**Status** · ${meta.emoji} ${meta.label}`,
    `**Service** · ${clean(order.serviceLabel, 100)}`,
    `**Rate** · ${clean(SERVICES.find(item => item.key === order.serviceKey)?.price || "Confirm in ticket", 40)}`,
    `**Payment** · ${PAYMENT_SPLIT}`,
    `**Revisions** · ${REVISIONS}`,
    `**Roblox** · \`${clean(order.roblox, 60)}\``,
    `**Budget** · ${clean(order.budget, 80)}`,
    `**Priority** · ${clean(order.priority || "No", 20)}`,
    `**Quantity** · ${clean(order.quantity || "1", 20)}`,
    `**Deadline** · ${clean(order.deadline || "Flexible", 80)}`,
  ];
  if (order.designerId) details.push(`**Designer** · <@${order.designerId}>`);
  details.push("", `**Details** · ${clean(order.description, 1200)}`);
  if (order.references) details.push(`**Reference** · ${clean(order.references, 400)}`);
  container.addTextDisplayComponents(text(details.join("\n")));
  if (order.status === "completed" && (order.finalPrice || order.note)) {
    container.addSeparatorComponents(divider());
    container.addTextDisplayComponents(
      text(
        [
          `### ${EMOJI.check} Delivery`,
          order.finalPrice ? `**Final price** · ${clean(order.finalPrice, 80)}` : "",
          order.note ? clean(order.note, 800) : "",
        ].filter(Boolean).join("\n")
      )
    );
  }
  if (order.status === "cancelled" && order.cancelReason) {
    container.addSeparatorComponents(divider());
    container.addTextDisplayComponents(
      text(`### ${EMOJI.cross} Cancelled\n${clean(order.cancelReason, 800)}`)
    );
  }
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(`-# Opened ${timestamp(order.createdAt)} · ${BRAND.short}`)
  );
  const rows = orderButtons(order);
  if (rows.length) container.addActionRowComponents(...rows);
  container.addMediaGalleryComponents(footerGallery());
  return payload(container, {
    allowedMentions: {
      parse: [],
      users: [order.userId, order.designerId].filter(Boolean),
    },
  });
}

function reviewCard(review) {
  const container = new ContainerBuilder().setAccentColor(BRAND.green);
  container.addSectionComponents(
    section(
      [
        `## ${stars(review.rating)} · ${review.rating}/5`,
        `“${clean(review.text, 1500)}”`,
        "",
        `**Product** · ${clean(review.product || review.serviceLabel, 100)}`,
        review.designerId ? `**Designer** · <@${review.designerId}>` : "",
        `**Customer** · <@${review.userId}>`,
      ].filter(Boolean).join("\n"),
      review.avatar || BRAND.logo
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(`-# ${timestamp(review.createdAt)} · ${BRAND.short}`)
  );
  container.addMediaGalleryComponents(footerGallery());
  return payload(container, {
    allowedMentions: { parse: [], users: review.userId ? [review.userId] : [] },
  });
}

/* --------------------------------------------------------------- messages */

function successPanel(title, body, extraButtons = []) {
  const container = new ContainerBuilder().setAccentColor(BRAND.green);
  container.addTextDisplayComponents(text(`## ${EMOJI.check} ${title}\n${body}`));
  if (extraButtons.length) container.addActionRowComponents(row(...extraButtons));
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function errorPanel(message) {
  const container = new ContainerBuilder().setAccentColor(BRAND.red);
  container.addTextDisplayComponents(text(`## ${EMOJI.warning} Something went wrong\n${clean(message, 1500)}`));
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

async function respondError(interaction, message) {
  const payload = errorPanel(message);
  if (interaction.deferred || interaction.replied) {
    return interaction.followUp(payload).catch(() => null);
  }
  return interaction.reply(payload).catch(() => null);
}

async function respondSuccess(interaction, title, body) {
  const payload = successPanel(title, body);
  if (interaction.deferred || interaction.replied) {
    return interaction.followUp(payload).catch(() => null);
  }
  return interaction.reply(payload).catch(() => null);
}

function verificationSuccess(verification) {
  const container = new ContainerBuilder().setAccentColor(BRAND.green);
  container.addSectionComponents(
    section(
      [
        `## ${EMOJI.verified} Verified`,
        `You are verified as **@${clean(verification.username, 60)}**.`,
        verification.displayName && verification.displayName !== verification.username
          ? `Display name · **${clean(verification.displayName, 60)}**`
          : "",
        "",
        "You now have the **Verified** role and can start an order.",
      ].filter(Boolean).join("\n"),
      verification.avatar || BRAND.logo
    )
  );
  container.addActionRowComponents(
    row(button("sg:order:start", "Start Order", ButtonStyle.Success, { emoji: EMOJI.ticket }))
  );
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function verificationConfirm(verification) {
  const profile = `https://www.roblox.com/users/${verification.id}/profile`;
  const container = new ContainerBuilder().setAccentColor(BRAND.blue);
  container.addSectionComponents(
    section(
      [
        `## ${EMOJI.verified} Roblox account found`,
        `You have **[${clean(verification.username, 60)}](${profile})** linked.`,
        "",
        "Continue to verify this account, or change it on Dock Systems.",
      ].join("\n"),
      verification.avatar || BRAND.logo
    )
  );
  container.addActionRowComponents(
    row(
      linkButton("Change Account", "https://docksys.xyz/account", EMOJI.activity),
      button(`sg:verify:continue:${verification.id}`, "Continue", ButtonStyle.Success, { emoji: EMOJI.verified })
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function orderCreated(order, channelId) {
  const container = new ContainerBuilder().setAccentColor(BRAND.green);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.check} Order #${pad(order.number)} created`,
        `Your **${clean(order.serviceLabel, 100)}** order is open in <#${channelId}>.`,
        "",
        "A designer will claim it soon. Keep an eye on the ticket for updates.",
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(linkButton("Open Ticket", channelUrl(order.guildId, channelId), EMOJI.ticket))
  );
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function reviewThanks(review, reviewsChannelId) {
  const container = new ContainerBuilder().setAccentColor(BRAND.green);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.xmas_star} Thanks for the review!`,
        `${stars(review.rating)} · **${review.rating}/5**`,
        "",
        reviewsChannelId
          ? `Your review is now live in <#${reviewsChannelId}>.`
          : "Your review has been saved.",
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function orderListPanel(orders) {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  if (!orders.length) {
    container.addTextDisplayComponents(
      text(`## ${EMOJI.orderstatus} Open Orders\nThere are no open orders right now.`)
    );
  } else {
    container.addTextDisplayComponents(
      text(
        [
          `## ${EMOJI.orderstatus} Open Orders · ${orders.length}`,
          ...orders.slice(0, 15).map(order => {
            const meta = statusMeta(order.status);
            return `${meta.emoji} **#${pad(order.number)}** · ${clean(order.serviceLabel, 60)} · <@${order.userId}> · <#${order.channelId}>`;
          }),
          orders.length > 15 ? `-# …and ${orders.length - 15} more` : "",
        ].filter(Boolean).join("\n")
      )
    );
  }
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function setupSummary({ roles, channels, panels, categories = [] }) {
  const container = new ContainerBuilder().setAccentColor(BRAND.green);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.check} SG's Studios is set up`,
        `**Roles** · ${roles.join(", ") || "none"}`,
        `**Categories** · ${categories.length ? categories.join(", ") : "ready"}`,
        `**Channels** · ${channels.length} ready`,
        `**Panels** · ${panels.join(", ") || "none"}`,
        "",
        "Every public channel now has its panel. Staff channels are hidden from members.",
        "Run `/panels` any time to refresh them.",
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function commandList() {
  return [
    `## ${EMOJI.bot} SG's Studios · Commands`,
    "**/dashboard** · post the home panel",
    "**/order-panel** · post the services panel",
    "**/verify-panel** · post the verification panel",
    "**/review-panel** · post the feedback panel",
    "**/panels** · re-post every panel",
    "**/setup** · create roles, channels and panels (admin)",
    "",
    "**/status** · set a service status (staff)",
    "**/orders** · list open orders (staff)",
    "**/sales** · revenue and designer breakdown (staff)",
    "**/payouts** · pay a designer for completed orders (staff)",
    "**/quota** · weekly design quota and leaderboard (staff)",
    "**/stats** · server, order and community totals",
    "**/say** · send a message as the bot (staff)",
    "**/pay** · request a 50% deposit or final payment (staff)",
    "**/payments** · list recent payments (staff)",
    "**/giveaway** · post the giveaway panel (staff)",
    "**/newsletter** · post a newsletter update (staff)",
    "",
    "**/tax** · Roblox tax calculator",
    "**/verify** · verify your Roblox username",
    "**/login** · get a one-time website login code",
    "**/support** · open a support ticket",
    "**/ai** · ask the studio assistant or summarise a ticket",
    "**/review** · review a completed order",
    "**/credit** · check your studio credit",
    "**/embed** · build a custom Components V2 panel (staff)",
    "**/help** · show this command list",
    "**/ping** · bot latency",
    "",
    "-# Uniforms 150–200 R$ + tax",
    "-# 50% deposit · 50% on completion · 3 changes included",
    "-# Everything is built with Discord Components V2.",
  ];
}

function commandSheet() {
  return {
    title: `${EMOJI.bot} Commands`,
    intro: ["Every command in one place. Staff commands only appear for staff."],
    sections: [
      {
        title: `${EMOJI.staff} Staff`,
        body: [
          item("/dashboard", "post the home panel"),
          item("/order-panel", "post the services panel"),
          item("/verify-panel", "post the verification panel"),
          item("/review-panel", "post the feedback panel"),
          item("/panels", "re-post every panel"),
          item("/status", "set a service status"),
          item("/orders", "list open orders"),
          item("/sales", "revenue and designer breakdown"),
          item("/payouts", "pay a designer"),
          item("/quota", "weekly quota and leaderboard"),
          item("/pay", "request a deposit or final payment"),
          item("/payments", "list recent payments"),
          item("/giveaway", "post a giveaway"),
          item("/say", "send a message as the bot"),
          item("/newsletter", "post an update"),
          item("/embed", "build a custom panel"),
        ],
      },
      {
        title: `${EMOJI.customer} Everyone`,
        body: [
          item("/ai", "ask the studio assistant or summarise a ticket"),
          item("/support", "open a support ticket"),
          item("/verify", "verify your Roblox username"),
          item("/review", "review a completed order"),
          item("/credit", "check your studio credit"),
          item("/tax", "Roblox tax calculator"),
          item("/login", "one-time website login code"),
          item("/stats", "server and order totals"),
          item("/help", "this list"),
          item("/ping", "bot latency"),
        ],
      },
    ],
    note: `Uniforms ${PRICE} · ${PAYMENT_SPLIT}`,
  };
}

function helpPanel() {
  return ephemeral(sheetContainer(commandSheet()));
}

function commandsPanel() {
  return sheet(commandSheet());
}

function communityPanel() {
  return sheet({
    title: `${EMOJI.bell} Community`,
    intro: [
      `Welcome to the **${BRAND.name}** community — studio news, shared designs and events land here.`,
    ],
    sections: [
      {
        title: `${EMOJI.xmas_star} Ways to earn roles`,
        body: [
          item("Supporter", "wear our server tag in your profile."),
          item("Booster", "boost the server for a permanent perk."),
          item("Verified", "verify your Roblox account from **Home**."),
          item("Customer", "opens automatically with your first order."),
        ],
      },
      {
        title: `${EMOJI.check} House rules`,
        body: [
          "Be respectful — no harassment, slurs or drama.",
          "Keep chat in English and on topic.",
          "No advertising, spam or DM selling.",
          "Credit designers when you share their work.",
          "Follow Discord's Terms of Service at all times.",
        ],
      },
    ],
    actions: [
      [
        button("sg:guidelines", "Full Guidelines", ButtonStyle.Secondary, { emoji: EMOJI.news }),
        button("sg:terms", "Purchase Terms", ButtonStyle.Secondary, { emoji: EMOJI.ticket }),
        linkButton("Invite Friends", BRAND.invite, EMOJI.plus),
      ],
    ],
    note: "Breaking the rules can remove access",
  });
}

function eventsPanel() {
  return sheet({
    title: `${EMOJI.xmas_gift} Events & Giveaways`,
    intro: ["Drops, giveaway rounds and seasonal events land here."],
    sections: [
      {
        title: `${EMOJI.xmas_star} How giveaways work`,
        body: [
          "Staff post a giveaway with its prize and end time.",
          "Press **Enter Giveaway** on the post to join — one entry per person.",
          "Winners are drawn automatically when the timer ends and are pinged here.",
          "Leaving before the draw removes your entry.",
        ],
      },
    ],
    actions: [
      [
        button("sg:events:giveaway", "Active Giveaway", ButtonStyle.Primary, { emoji: EMOJI.xmas_gift }),
        button("sg:support:start", "Ask a Question", ButtonStyle.Secondary, { emoji: EMOJI.support }),
      ],
    ],
    note: "Requirements are listed on each giveaway post",
  });
}

function careersPanel() {
  return sheet({
    title: `${EMOJI.staffteam} Careers`,
    intro: [
      "We are always looking for people who care about the details. Applications are reviewed by **Management** and answered by DM.",
    ],
    sections: [
      {
        title: `${EMOJI.staff} Open roles`,
        body: [
          item("Designer", "make the clothing sets our customers wear."),
          item("Support", "answer tickets and keep orders moving."),
          item("Packer", "deliver finished sets in-game."),
          item("Manager", "run the team and the queue."),
        ],
      },
      {
        title: `${EMOJI.check} What we look for`,
        body: [
          "Consistent activity and a clear timezone.",
          "Portfolio or proof of work for design roles.",
          "Professional, calm replies with customers.",
          "You follow the same rules everyone else does.",
        ],
      },
    ],
    actions: [
      [
        button("sg:careers:apply", "Apply Now", ButtonStyle.Primary, { emoji: EMOJI.staff }),
        linkButton("Our Work", BRAND.invite, EMOJI.designer),
      ],
    ],
    note: "One application at a time",
  });
}

function portfolioPanel() {
  return sheet({
    title: `${EMOJI.designer} Portfolio`,
    intro: [
      "Every set below was designed one order at a time by the studio team.",
      "Press **Open Gallery** to browse our recent work, or start an order and we will design something for you.",
    ],
    sections: [
      {
        title: `${EMOJI.check} What we design`,
        body: [
          item("RP uniform", "the everyday roleplay set."),
          item("Race uniform", "racing suit and matching livery."),
          item("Staff uniform", "the staff team outfit."),
        ],
      },
    ],
    actions: [
      [
        button("sg:portfolio:view", "Open Gallery", ButtonStyle.Primary, { emoji: EMOJI.designer }),
        button("sg:order:start", "Start Order", ButtonStyle.Secondary, { emoji: EMOJI.ticket }),
      ],
    ],
    note: "Designed to order, never copied",
  });
}

function coursePanel() {
  return sheet({
    title: `${EMOJI.clothingteacher || EMOJI.designer} Clothing Course`,
    intro: [
      `Learn to design Roblox clothing with **${BRAND.name}** — shading, templates, and the habits that make designs sell.`,
    ],
    sections: [
      {
        title: `${EMOJI.check} What you get`,
        body: [
          item("Walkthroughs", "shading and template lessons."),
          item("Feedback", "reviews of your work from studio designers."),
          item("A private channel", "with the full course material."),
          item("Lifetime access", "to every future lesson."),
        ],
      },
      {
        title: `${EMOJI.info} Pricing`,
        body: [
          item("Full course", "600 R$ + tax"),
          item("Single lesson", "60 R$ + tax"),
          item("Group session (3+)", "200 R$ each"),
        ],
      },
    ],
    actions: [
      [
        button("sg:course:apply", "Join the Course", ButtonStyle.Primary, {
          emoji: EMOJI.clothingteacher || EMOJI.designer,
        }),
        button("sg:support:start", "Ask First", ButtonStyle.Secondary, { emoji: EMOJI.support }),
      ],
    ],
    note: "Payment runs through a game pass, same as orders",
  });
}

function supportPanel() {
  return sheet({
    title: `${EMOJI.support} Support`,
    intro: [
      `Welcome to **${BRAND.name} Support** — the fastest way to reach the team. Whether it is an order, a payment or your Roblox account, pick a topic and we will open a **private ticket** for you.`,
      "-# Need the rules or prices first? They are linked at the bottom of this panel.",
    ],
    sections: [
      {
        title: `${EMOJI.info} How can we help?`,
        body: SUPPORT_CATEGORIES.map(
          category => `${category.emoji} **${category.label}** · ${category.description.toLowerCase()}`
        ),
      },
      {
        title: `${EMOJI.warning} Before you contact us`,
        body: [
          item("One issue per ticket", "keep the conversation in one place so nothing gets lost."),
          item("Stay active", "tickets with no reply for 24 hours may be closed automatically."),
          item("Stay safe", "never share your password, Roblox cookie or 2FA codes."),
        ],
      },
    ],
    menu: supportMenu(),
    actions: [
      [
        button("sg:support:help", "Get Assistance", ButtonStyle.Primary, { emoji: EMOJI.support }),
        button("sg:support:start", "Support Ticket", ButtonStyle.Secondary, { emoji: EMOJI.ticket }),
        button("sg:services", "Services", ButtonStyle.Secondary, { emoji: EMOJI.designer }),
      ],
      [
        button("sg:careers:apply", "Careers", ButtonStyle.Secondary, { emoji: EMOJI.staffteam }),
        button("sg:verify:start", "Link Roblox", ButtonStyle.Secondary, { emoji: EMOJI.verified }),
        button("sg:howto", "Get Set Up", ButtonStyle.Secondary, { emoji: EMOJI.arrow }),
      ],
    ],
    note: "We reply in the order tickets arrive",
  });
}

/** Private shortcut opened by "Get Assistance" — same topics, no scrolling. */
function supportAssistPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.support} Get Assistance`,
        "Pick the topic you need help with and we will open a private ticket.",
        "Not sure where it fits? Choose **General question** and tell us in the form.",
      ].join("\n")
    )
  );
  container.addActionRowComponents(supportMenu());
  container.addActionRowComponents(
    row(
      button("sg:support:start", "Open Ticket", ButtonStyle.Primary, { emoji: EMOJI.ticket }),
      button("sg:howto", "Get Set Up", ButtonStyle.Secondary, { emoji: EMOJI.arrow }),
      button("sg:help", "Commands", ButtonStyle.Secondary, { emoji: EMOJI.info })
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function staffPanel(summary = {}) {
  return sheet({
    title: `${EMOJI.staffteam} Staff Dashboard`,
    intro: ["Live numbers for the studio floor. Everything here is staff-only."],
    sections: [
      {
        title: `${EMOJI.orderstatus} Right now`,
        body: [
          item("Open orders", `${summary.openOrders ?? 0}`),
          item("Awaiting payment", `${summary.pendingPayments ?? 0}`),
          item("Open tickets", `${summary.openTickets ?? 0}`),
          item("Completed this week", `${summary.completedWeek ?? 0}`),
          item("Revenue this week", robux(summary.revenueWeek ?? 0)),
          item("Unpaid payouts", robux(summary.unpaidPayouts ?? 0)),
        ],
      },
      {
        title: `${EMOJI.staff} Quick actions`,
        body: [
          item("/orders", "list every open order"),
          item("/sales", "revenue and designer breakdown"),
          item("/payouts", "pay a designer for completed orders"),
          item("/status", "set a service to open, delayed or closed"),
          item("/pay", "request a deposit or final payment"),
          item("/payments", "recent payments"),
          item("/panels", "re-post every panel"),
        ],
      },
    ],
    actions: [
      [
        button("sg:order:queue", "Order Queue", ButtonStyle.Primary, { emoji: EMOJI.orderstatus }),
        button("sg:pay:list", "Payments", ButtonStyle.Secondary, { emoji: EMOJI.ticket }),
        button("sg:sales:view", "Sales", ButtonStyle.Secondary, { emoji: EMOJI.activity }),
      ],
    ],
    note: "Staff only",
  });
}

/* ------------------------------------------------------------------ money */

function robux(value) {
  return `R$ ${money(Math.round(Number(value) || 0))}`;
}

function salesPanel(stats = {}, { label = "All time" } = {}) {
  const services = Object.entries(stats.byService || {})
    .sort((a, b) => b[1].gross - a[1].gross)
    .slice(0, 5)
    .map(([key, item]) => `${EMOJI.dot} **${key}** · ${item.orders} order(s) · ${robux(item.gross)}`);
  const designers = Object.entries(stats.byDesigner || {})
    .sort((a, b) => b[1].payout - a[1].payout)
    .slice(0, 5)
    .map(
      ([id, item]) =>
        `${EMOJI.designer} <@${id}> · ${item.orders} order(s) · ${robux(item.payout)} share${
          item.unpaid ? ` · ${robux(item.unpaid)} unpaid` : ""
        }`
    );

  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.activity} Sales · ${label}`,
        `**Orders completed** · ${stats.orders ?? 0}`,
        `**Gross** · ${robux(stats.gross || 0)}`,
        `**Received after tax** · ${robux(stats.received || 0)}`,
        `**Designer payouts** · ${robux(stats.payouts || 0)}`,
        `**Studio cut** · ${robux(stats.serverCut || 0)}`,
        `**Average order** · ${robux(stats.average || 0)}`,
        "",
        "### By service",
        services.length ? services.join("\n") : "-# No completed orders yet.",
        "",
        "### By designer",
        designers.length ? designers.join("\n") : "-# Nobody has claimed an order yet.",
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return payload(container);
}

function payoutsPanel({ designer = null, rows = [], summary = {} } = {}) {
  const lines = rows.slice(0, 8).map(row => {
    const state = row.paid ? `${EMOJI.check} paid` : `${EMOJI.dot} unpaid`;
    return `**#${pad(row.number)}** · ${row.serviceLabel || row.serviceKey} · gross ${robux(
      row.gross
    )} → ${robux(row.amount)} share · ${state}`;
  });

  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.ticket} Payouts${designer ? ` · <@${designer}>` : ""}`,
        `**Unpaid** · ${robux(summary.unpaidTotal || 0)} across ${summary.unpaidCount || 0} order(s)`,
        `**Already paid** · ${robux(summary.paidTotal || 0)} across ${summary.paidCount || 0} order(s)`,
        "",
        lines.length ? lines.join("\n") : "-# No completed orders to pay out yet.",
        "",
        "-# Share is taken from the amount received after Roblox tax.",
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return payload(container);
}

function creditHistoryPanel({ user, balance = 0, history = [] } = {}) {
  const lines = history.slice(0, 10).map(entry => {
    const sign = entry.type === "remove" || entry.type === "spend" ? "−" : "+";
    return `${EMOJI.dot} ${sign}${robux(entry.amount)} · ${entry.type}${
      entry.reason ? ` · ${clean(entry.reason, 60)}` : ""
    } · ${timestamp(entry.at)}`;
  });
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.customer} Credit${user ? ` · ${user}` : ""}`,
        `**Balance** · ${robux(balance)}`,
        "",
        lines.length ? lines.join("\n") : "-# No credit activity yet.",
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return payload(container);
}

/* ------------------------------------------------------------------ quota */

function progressBar(done, target, width = 12) {
  if (target <= 0) return "∞";
  const filled = Math.max(0, Math.min(width, Math.round((done / target) * width)));
  return `${"█".repeat(filled)}${"░".repeat(width - filled)}`;
}

function quotaPanel({ designer, completed = 0, quota = 0, payout = 0, since = Date.now() }) {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.designer} Weekly Quota${designer ? ` · ${designer}` : ""}`,
        `\`${progressBar(completed, quota)}\` **${completed} / ${quota}** order(s)`,
        "",
        `**Payout this week** · R$ ${money(payout)}`,
        `**Week started** · ${timestamp(since)}`,
        "",
        "-# Quota counts completed orders. The same number drives payouts.",
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return payload(container);
}

function quotaBoard(entries = [], quota = 0, since = Date.now()) {
  const lines = entries.slice(0, 10).map(entry => {
    const medal = entry.completed >= quota && quota > 0 ? `${EMOJI.check} ` : "";
    return `${medal}<@${entry.designerId}> · **${entry.completed}**/${quota} · R$ ${money(entry.payout)}${
      entry.lastAt ? ` · last ${timestamp(entry.lastAt)}` : ""
    }`;
  });
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.activity} Designer Leaderboard`,
        `**Week started** · ${timestamp(since)}`,
        "",
        lines.length ? lines.join("\n") : "-# No designer has completed an order yet.",
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return payload(container);
}

function inactivityPanel(entries = [], since = Date.now()) {
  const lines = entries.map(entry => `${EMOJI.warning} ${entry.member} · 0 orders since ${timestamp(since)}`);
  const container = new ContainerBuilder().setAccentColor(BRAND.amber);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.warning} Inactive Designers`,
        `**Week started** · ${timestamp(since)}`,
        "",
        lines.length ? lines.join("\n") : `${EMOJI.check} Every designer has completed work this week.`,
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return payload(container);
}

function serverStatsPanel(stats = {}) {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.activity} Server Stats`,
        `**Members** · ${money(stats.members || 0)}`,
        `**Verified** · ${money(stats.verified || 0)}`,
        "",
        `### Orders`,
        `**Total** · ${money(stats.orders || 0)}`,
        `**Completed** · ${money(stats.completed || 0)}`,
        `**Open** · ${money(stats.open || 0)}`,
        `**Revenue** · R$ ${money(stats.revenue || 0)}`,
        "",
        `### Community`,
        `**Reviews** · ${money(stats.reviews || 0)} · average ${stats.average || 0}/5`,
        `**Open tickets** · ${money(stats.openTickets || 0)}`,
        `**Active giveaways** · ${money(stats.giveaways || 0)}`,
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return payload(container);
}

/* --------------------------------------------------------------- payments */

function stageLabel(stage) {
  if (stage === "final") return "Final 50%";
  if (stage === "full") return "Full payment";
  return "Deposit 50%";
}

function paymentInfoPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.ticket} Payments`,
        "All payments run through a **game pass** on the studio's profile. The bot checks ownership automatically.",
        "",
        `**RP & Staff uniform** · 150 R$ + tax`,
        `**Race uniform** · 200 R$ + tax`,
        `**Split** · ${PAYMENT_SPLIT}`,
        `**Revisions** · ${REVISIONS}`,
        "",
        `### ${EMOJI.info} How it works`,
        "**01** Open an order and confirm the quote with the designer.",
        "**02** The designer sends a game pass for the **50% deposit**.",
        "**03** Buy the game pass, then press **Check Payment**.",
        "**04** Work starts. Pay the remaining **50%** on completion.",
        "",
        "-# Roblox tax is added on top. Never send payment outside the game pass.",
      ].join("\n")
    )
  );
  const buttons = [
    button("sg:pay:mine", "My Payments", ButtonStyle.Primary, { emoji: EMOJI.ticket }),
    button("sg:order:start", "Start Order", ButtonStyle.Secondary, { emoji: EMOJI.plus }),
  ];
  if (SITE) buttons.push(linkButton("Payment Dashboard", `${SITE}/payments`, EMOJI.arrow));
  container.addActionRowComponents(row(...buttons));
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function paymentCard(payment) {
  const paid = payment.status === "paid";
  const container = new ContainerBuilder().setAccentColor(paid ? BRAND.green : BRAND.amber);
  container.addMediaGalleryComponents(bannerGallery());
  container.addSectionComponents(
    section(
      [
        `# ${paid ? EMOJI.check : EMOJI.ticket} Payment ${paid ? "Received" : "Request"} · ${money(payment.amount)} R$`,
        `**Customer** · <@${payment.userId}>`,
        `**Amount** · ${money(payment.amount)} R$ + Roblox tax`,
        `**Stage** · ${stageLabel(payment.stage)}`,
        `**For** · ${clean(payment.service || "Clothing design", 100)}`,
        payment.orderNumber ? `**Order** · #${pad(payment.orderNumber)}` : "",
        `**Status** · ${paid ? `${EMOJI.check} Paid` : `${EMOJI.dot} Waiting for payment`}`,
      ].filter(Boolean).join("\n"),
      BRAND.logo
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `### ${EMOJI.orderstatus} Game Pass`,
        `**Pass** · ${clean(payment.name || "Clothing payment", 100)}`,
        `**Roblox account** · \`${clean(payment.robloxUsername || "unknown", 60)}\``,
        payment.note ? `**Note** · ${clean(payment.note, 300)}` : "",
        "",
        paid
          ? "-# Payment confirmed. Thank you!"
          : "Buy the game pass, then press **Check Payment**. The bot checks your inventory automatically.",
      ].filter(Boolean).join("\n")
    )
  );
  const buttons = [];
  if (payment.gamepassUrl) {
    buttons.push(linkButton("Pay on Roblox", payment.gamepassUrl, EMOJI.ticket));
  }
  if (!paid) {
    buttons.push(button(`sg:pay:check:${payment.id}`, "Check Payment", ButtonStyle.Success, { emoji: EMOJI.check }));
    buttons.push(button(`sg:pay:cancel:${payment.id}`, "Cancel", ButtonStyle.Secondary, { emoji: EMOJI.cross }));
  }
  if (buttons.length) container.addActionRowComponents(row(...buttons));
  container.addTextDisplayComponents(text(footer(`Payment ${payment.id.slice(0, 8)}`)));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container, {
    allowedMentions: { parse: [], users: [payment.userId] },
  });
}

function paymentReceived(payment, order) {
  const container = new ContainerBuilder().setAccentColor(BRAND.green);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.check} Payment received — ${money(payment.amount)} R$`,
        `**${stageLabel(payment.stage)}** cleared for <@${payment.userId}>.`,
        payment.stage === "deposit"
          ? "The deposit is in. Work can start — the remaining **50%** is due on completion."
          : payment.stage === "final"
            ? "The final payment is in. Files can be delivered."
            : "The full payment is in. Work can start.",
        payment.orderNumber ? `**Order** · #${pad(payment.orderNumber)}` : "",
        payment.gamepassUrl ? `**Game pass** · ${payment.gamepassUrl}` : "",
      ].filter(Boolean).join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container, {
    allowedMentions: { parse: [], users: [payment.userId] },
  });
}

function paymentThanks(payment) {
  const container = new ContainerBuilder().setAccentColor(BRAND.green);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.xmas_heart} Thank you for your payment`,
        `<@${payment.userId}> paid **${money(payment.amount)} R$** for **${clean(payment.service, 80)}**.`,
        "Your support keeps SG's Studios going.",
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container, {
    allowedMentions: { parse: [], users: [payment.userId] },
  });
}

function myPaymentsPanel(payments) {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  if (!payments.length) {
    container.addTextDisplayComponents(
      text(`## ${EMOJI.ticket} My Payments\nYou have no payments yet. Open an order to get started.`)
    );
  } else {
    container.addTextDisplayComponents(
      text(
        [
          `## ${EMOJI.ticket} My Payments · ${payments.length}`,
          ...payments.slice(0, 10).map(payment => {
            const icon = payment.status === "paid" ? EMOJI.check : EMOJI.dot;
            return `${icon} **${money(payment.amount)} R$** · ${stageLabel(payment.stage)} · ${clean(
              payment.service,
              50
            )} · ${payment.status === "paid" ? "Paid" : "Pending"}`;
          }),
          "",
          "-# Open the payment card in your ticket to pay or check a pending payment.",
        ].join("\n")
      )
    );
  }
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function paymentListPanel(payments) {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  if (!payments.length) {
    container.addTextDisplayComponents(
      text(`## ${EMOJI.ticket} Payments\nThere are no payments yet.`)
    );
  } else {
    container.addTextDisplayComponents(
      text(
        [
          `## ${EMOJI.ticket} Payments · ${payments.length}`,
          ...payments.slice(0, 15).map(payment => {
            const icon = payment.status === "paid" ? EMOJI.check : EMOJI.dot;
            return `${icon} **${money(payment.amount)} R$** · ${stageLabel(payment.stage)} · <@${
              payment.userId
            }> · ${payment.status}${payment.orderNumber ? ` · #${pad(payment.orderNumber)}` : ""}`;
          }),
          "",
          "-# `/pay` creates a new payment request.",
        ].join("\n")
      )
    );
  }
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

/* ---------------------------------------------------------------- support */

function supportCard(ticket) {
  const category = supportCategory(ticket.category);
  const container = new ContainerBuilder().setAccentColor(BRAND.blue);
  container.addMediaGalleryComponents(bannerGallery());
  container.addSectionComponents(
    section(
      [
        `# ${EMOJI.support} Support — <@${ticket.userId}>`,
        `**Ticket** · #${pad(ticket.number)}`,
        `**Topic** · ${category ? `${category.emoji} ${category.label}` : `${EMOJI.info} General question`}`,
        `**Subject** · ${clean(ticket.subject, 100)}`,
        `**Status** · ${EMOJI.dot} Open`,
        "",
        "A staff member will reply here. Please keep your question in this ticket.",
      ].join("\n"),
      BRAND.logo
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(`### ${EMOJI.news} Details\n${clean(ticket.details, 1500)}`)
  );
  container.addActionRowComponents(
    row(
      button(`sg:support:ai:${ticket.id}`, "AI Assist", ButtonStyle.Secondary, {
        emoji: EMOJI.bot,
      }),
      button(`sg:support:close:${ticket.id}`, "Close Ticket", ButtonStyle.Danger, {
        emoji: EMOJI.cross,
      })
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container, {
    allowedMentions: { parse: [], users: [ticket.userId] },
  });
}

function supportThanks(ticket, channelId) {
  const container = new ContainerBuilder().setAccentColor(BRAND.green);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.check} Support ticket opened`,
        `**#${pad(ticket.number)}** · ${clean(ticket.subject, 100)}`,
        `Your ticket is open in <#${channelId}>.`,
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(linkButton("Open Ticket", channelUrl(ticket.guildId, channelId), EMOJI.support))
  );
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function supportAutoReply({ ticket, triage, roles = [] }) {
  const mentions = roles.map(role => `<@&${role.id}>`).join(" · ") || "the support team";
  const container = new ContainerBuilder().setAccentColor(BRAND.blue);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.bot} Automated Response`,
        `Hello <@${ticket.userId}>, this is **${BRAND.name}'s Automated Response System**. ${triage.greeting}`,
        "",
        `**Routed to** · ${mentions}`,
        `**Reason** · ${clean(triage.reason, 200)}`,
        `**Summary** · ${clean(triage.summary, 300)}`,
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(
    text(`-# We reply in the order tickets arrive. Please avoid repeated pings.`)
  );
  return payload(container, {
    allowedMentions: {
      parse: [],
      users: [ticket.userId],
      roles: roles.map(role => role.id),
    },
  });
}

function supportEscalation({ ticket, triage, roles = [], requestedBy }) {
  const mentions = roles.map(role => `<@&${role.id}>`).join(" · ") || "staff";
  const container = new ContainerBuilder().setAccentColor(BRAND.amber);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.warning} Escalated`,
        `${mentions} — you are needed in this ticket.`,
        "",
        `**Why** · ${clean(triage.reason, 200)}`,
        `**Summary** · ${clean(triage.summary, 300)}`,
        "",
        `-# Requested by <@${requestedBy || ticket.userId}>`,
      ].join("\n")
    )
  );
  return payload(container, {
    allowedMentions: {
      parse: [],
      roles: roles.map(role => role.id),
    },
  });
}

function supportAnswer({ text: body }) {
  const container = new ContainerBuilder().setAccentColor(BRAND.blue);
  container.addTextDisplayComponents(text(`## ${EMOJI.bot} Response\n${clean(body, 900)}`));
  container.addTextDisplayComponents(text(footer("Automated · a staff member can follow up")));
  return payload(container);
}

function supportClosed(ticket) {
  const container = new ContainerBuilder().setAccentColor(BRAND.green);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.check} Ticket closed`,
        `**#${pad(ticket.number)}** · ${clean(ticket.subject, 100)}`,
        "Thanks for reaching out. This channel will be removed shortly.",
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

const homePanel = dashboardPanel;

module.exports = {
  V2_FLAGS,
  payload,
  ephemeral,
  asEphemeral,
  divider,
  text,
  row,
  button,
  linkButton,
  footer,
  footerGallery,
  clean,
  money,
  stars,
  pad,
  timestamp,
  channelUrl,
  statusMeta,
  dashboardPanel,
  homePanel,
  storePanel,
  orderPanel,
  supportersPanel,
  newsletterPanel,
  guidelinesPanel,
  termsPanel,
  howToOrderPanel,
  queuePanel,
  userInfoPanel,
  newsletterPost,
  purchaseThanks,
  welcomeCard,
  statusBoard,
  verifyPanel,
  verificationStart,
  reviewPanel,
  pricesPanel,
  servicePickerPanel,
  packagesPanel,
  bundlePanel,
  bundleByKey,
  reviewSelectPanel,
  taxPanel,
  orderCard,
  reviewCard,
  successPanel,
  errorPanel,
  respondError,
  respondSuccess,
  verificationSuccess,
  verificationConfirm,
  orderCreated,
  reviewThanks,
  orderListPanel,
  setupSummary,
  helpPanel,
  commandsPanel,
  communityPanel,
  eventsPanel,
  portfolioPanel,
  careersPanel,
  coursePanel,
  supportPanel,
  supportAssistPanel,
  SUPPORT_CATEGORIES,
  supportCategory,
  supportMenu,
  staffPanel,
  salesPanel,
  payoutsPanel,
  creditHistoryPanel,
  quotaPanel,
  quotaBoard,
  inactivityPanel,
  serverStatsPanel,
  paymentInfoPanel,
  paymentCard,
  paymentReceived,
  paymentThanks,
  myPaymentsPanel,
  paymentListPanel,
  supportCard,
  supportThanks,
  supportAutoReply,
  supportEscalation,
  supportAnswer,
  supportClosed,
};
