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
  PRICE_SINGLE,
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
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addSectionComponents(
    section(
      [
        `# ${EMOJI.founder} Home`,
        `Welcome to **${BRAND.name}** — your go-to clothing design studio.`,
        "We create custom uniforms, shirts, hoodies and full group sets, designed one order at a time.",
        "",
        "Use the menu below for guidelines and purchase terms, or press **Services** to see what we offer.",
      ].join("\n"),
      BRAND.logo
    )
  );
  container.addSeparatorComponents(divider());

  const infoMenu = new StringSelectMenuBuilder()
    .setCustomId("sg:home:info")
    .setPlaceholder("Server Information")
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
  container.addActionRowComponents(row(infoMenu));

  const servicesChannel = layout?.channels?.services;
  container.addActionRowComponents(
    row(
      button("sg:help", "Help", ButtonStyle.Primary, { emoji: EMOJI.support }),
      button("sg:support:start", "Support", ButtonStyle.Secondary, { emoji: EMOJI.support }),
      linkButton(BRAND.name, SITE, EMOJI.designer)
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function storePanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.ticket} Store`,
        "Clothing sets, bundles and add-ons — designed to order, paid in Robux through the studio's profile.",
        "",
        "### How it works",
        "**1** Verify your Roblox account once with **Link Roblox**.",
        "**2** Pick a service below and press **Start Order**.",
        "**3** Pay the 50% deposit by game pass — we design and deliver in your ticket.",
        "",
        "-# Refunds follow the purchase terms. Roblox tax is added on top of every price.",
      ].join("\n")
    )
  );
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
  container.addActionRowComponents(
    row(menu)
  );
  container.addActionRowComponents(
    row(
      button("sg:pay:mine", "My Purchases", ButtonStyle.Primary, { emoji: EMOJI.customer }),
      button("sg:order:start", "Start Order", ButtonStyle.Secondary, { emoji: EMOJI.ticket }),
      button("sg:prices:view", "Price Guide", ButtonStyle.Secondary, { emoji: EMOJI.orderstatus })
    )
  );
  container.addActionRowComponents(
    row(
      button("sg:verify:start", "Link Roblox", ButtonStyle.Secondary, { emoji: EMOJI.verified }),
      linkButton("Our Site", SITE, EMOJI.designer)
    )
  );
  container.addTextDisplayComponents(text(footer("Ordering one service per ticket")));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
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
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.designer} Services`,
        "Our services are built to order — uniforms, sets, hoodies and single pieces, each one designed to your reference and standards.",
        "",
        "Pick a service below to begin. A private ticket opens with a designer, and nothing is charged until you approve the quote.",
        "",
        "-# By requesting a service you agree to our purchase terms.",
      ].join("\n")
    )
  );
  container.addActionRowComponents(serviceSelect());
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `### ${EMOJI.orderstatus} Service Status`,
        statusBlocks(statusMap),
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `### ${EMOJI.info} Before Ordering`,
        `${EMOJI.check} **Payment upfront** · work starts once the 50% deposit clears.`,
        `${EMOJI.check} **Respect** · treat the team politely. Abusive tickets are closed.`,
        `${EMOJI.check} **Delays** · timings are estimates and can shift with the queue.`,
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(
      button("sg:prices:view", "Pricing", ButtonStyle.Primary, { emoji: EMOJI.orderstatus }),
      button("sg:terms", "Terms", ButtonStyle.Secondary, { emoji: EMOJI.ticket }),
      button("sg:order:queue", "Queue", ButtonStyle.Secondary, { emoji: EMOJI.activity })
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function supportersPanel(orders) {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.xmas_heart} Supporters`,
        "Thank you to every customer who has trusted SG's Studios with their clothing. Your support keeps the studio going.",
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  const recent = (orders || [])
    .filter(order => order.status === "completed")
    .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
    .slice(0, 10);
  container.addTextDisplayComponents(
    text(
      recent.length
        ? [
            `### ${EMOJI.check} Recent supporters`,
            ...recent.map(
              order =>
                `${EMOJI.xmas_heart} <@${order.userId}> · **${clean(order.serviceLabel, 60)}** · ${timestamp(
                  order.updatedAt || order.createdAt
                )}`
            ),
          ].join("\n")
        : `### ${EMOJI.info} No completed orders yet\nBe the first to order and see your name here.`
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function newsletterPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.news} Newsletter`,
        "Studio news, theme updates and open positions — all in one place.",
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `### ${EMOJI.xmas_snowflake} Holiday Theme`,
        "SG's Studios is dressed for the season. Expect festive colours, snow and a warm welcome all December.",
        "",
        `### ${EMOJI.staff} Staff Positions`,
        "We are looking for clothing designers to join the team. Open a ticket if you are interested — joining the team unlocks Robux bonuses for our highest-performing designers.",
        "",
        `### ${EMOJI.orderstatus} Order Status`,
        `All clothing services are open · sets **${PRICE}** · single shirt or pants **${PRICE_SINGLE}**`,
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function guidelinesPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addSectionComponents(
    section(
      [
        `## ${EMOJI.news} Guidelines`,
        "• Treat everyone with respect — no harassment, discrimination or drama.",
        "• Do not ping staff or designers — they are already notified when you open a ticket.",
        "• Remain patient and active in your ticket. No response for 24 hours may result in automatic closure.",
        "• Keep tickets on topic. One order per ticket.",
        "• Breaking these guidelines or the purchase terms may result in ticket closure with no refund.",
      ].join("\n"),
      BRAND.logo
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function termsPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.ticket} Terms of Service`,
        "By ordering or buying from SG's Studios you agree to these terms. These are the main points — anything unclear can be confirmed in your ticket before you pay.",
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `### ${EMOJI.ticket} Payment & refunds`,
        `**Upfront** — Payment is required before work begins. Sets are **${PRICE}**, a single piece **${PRICE_SINGLE}**.`,
        "**Customer orders** — Full refund until work starts, none after.",
        "**Packages** — Refund only if the file is broken or wrong and we cannot fix it.",
        "**Chargebacks** — A chargeback ends in a permanent ban from the server.",
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `### ${EMOJI.check} Your order`,
        `**Revisions** — ${REVISIONS}. Changes to the request itself may cost extra.`,
        "**Delivery** — Times are estimates, not guarantees.",
        "**Inactivity** — 3 days without a reply and we may cancel the order.",
        "**References** — We match the reference you approve, not a later idea.",
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `### ${EMOJI.designer} Usage`,
        "**Your work** — Use, edit, share or resell the design you paid for.",
        "**Credit** — Never claim that you made our work.",
        "**Resale** — Do not resell SG's Studios designs as your own catalogue.",
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(
      button("sg:guidelines", "Guidelines", ButtonStyle.Secondary, { emoji: EMOJI.news }),
      button("sg:howto", "How to Order", ButtonStyle.Secondary, { emoji: EMOJI.info }),
      button("sg:services", "Services", ButtonStyle.Primary, { emoji: EMOJI.designer })
    )
  );
  container.addTextDisplayComponents(text(footer("Terms apply to every order and package")));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function howToOrderPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addSectionComponents(
    section(
      [
        `## ${EMOJI.info} How to Order`,
        `**01** Verify your Roblox username in the verification channel.`,
        `**02** Pick a clothing service — sets are **${PRICE}**, single shirt or pants is **${PRICE_SINGLE}**.`,
        `**03** Send your details and a clear reference image or link.`,
        `**04** Pay the **50% deposit** — work starts once it clears.`,
        `**05** Approve the design — **${REVISIONS}** are included.`,
        `**06** Pay the remaining **50%** and receive your files.`,
        `**07** Leave a review in the feedback channel.`,
      ].join("\n"),
      BRAND.logo
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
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
  const container = new ContainerBuilder().setAccentColor(BRAND.green);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.xmas_heart} Thanks For Purchasing — <@${order.userId}>`,
        `Thank you <@${order.userId}> for ordering **${clean(order.serviceLabel, 100)}**. We appreciate your purchase and hope you enjoy your design.`,
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container, {
    allowedMentions: { parse: [], users: [order.userId] },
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
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.orderstatus} Order Status`,
        "Current availability for every SG's Studios service.",
        "",
        statusLines(statusMap),
        "",
        `## ${EMOJI.support} Support`,
        "Need help? Open a support ticket using the button below.",
        "",
        `-# Updated ${timestamp(Date.now())} · use \`/status\` to change it`,
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(
      button("sg:order:start", "Order", ButtonStyle.Primary, { emoji: EMOJI.ticket }),
      button("sg:support:start", "Support", ButtonStyle.Secondary, { emoji: EMOJI.support })
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function verifyPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(`## ${EMOJI.verified} Verification Panel`)
  );
  container.addTextDisplayComponents(
    text(
      `Welcome to **${BRAND.name}**. To access our full range of resources and services, all members must verify their Roblox account through **Dock Systems**.\n\nThis securely links your Discord and Roblox accounts, helping us keep the community organized and connected.`
    )
  );
  container.addSeparatorComponents(divider());
  container.addSectionComponents(
    section(
      [`Verify using the button here:`],
      BRAND.logo
    ),
    new ButtonBuilder()
      .setCustomId("sg:verify:start")
      .setLabel("Begin Verification")
      .setStyle(ButtonStyle.Secondary)
      .setEmoji(EMOJI.verified)
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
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
  const container = new ContainerBuilder().setAccentColor(BRAND.amber);
  container.addMediaGalleryComponents(bannerGallery());
  container.addSectionComponents(
    section(
      [
        `## ${EMOJI.xmas_star} Reviews`,
        "Ordered from SG's Studios? Share your experience with the community.",
        "",
        "Reviews help other customers and help us keep improving every order.",
      ].join("\n"),
      BRAND.logo
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `### ${EMOJI.news} How it works`,
        "**01** Click **Leave a Review**.",
        "**02** Pick the completed order you want to review.",
        "**03** Rate it from **1 to 5** and write a short review.",
        "",
        "-# Only completed orders can be reviewed · one review per order",
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(button("sg:review:start", "Leave a Review", ButtonStyle.Success, { emoji: EMOJI.xmas_star }))
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function pricesPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(
      [
        "## 💰 Price Guide",
        "Clothing pricing — Roblox tax is added on top. Bulk orders get a discount.",
        "",
        ...SERVICES.map(service => `${service.emoji} **${service.label}** · ${service.price}`),
        "",
        `**${PAYMENT_SPLIT}** · **${REVISIONS}**`,
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text("-# Prices are in Robux (R$). Ask in the ticket if you need a custom quote.")
  );
  container.addActionRowComponents(
    row(
      button("sg:order:start", "Start Order", ButtonStyle.Success, { emoji: EMOJI.ticket }),
      button("sg:verify:start", "Verify", ButtonStyle.Primary, { emoji: EMOJI.verified })
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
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
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.ticket} Packages`,
        "Every bundle includes the design files, a private ticket with your designer and progress updates.",
        "Roblox tax is added on top. Prices are in R$.",
      ].join("\n")
    )
  );

  for (const bundle of BUNDLES) {
    container.addSeparatorComponents(divider());
    container.addTextDisplayComponents(
      text(
        [
          `### ${bundle.emoji} ${bundle.label}${bundle.popular ? "  ·  most popular" : ""}`,
          `**${bundle.price}**  ·  ${bundle.days}  ·  ${bundle.revisions}`,
          `-# ${bundle.includes[0]} · ${bundle.includes[1]}`,
        ].join("\n")
      )
    );
  }

  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `### ${EMOJI.plus} Add-ons`,
        ...ADDONS.map(addon => `**${addon.label}** · ${addon.price} · -# ${addon.note}`),
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(
      ...BUNDLES.map(bundle =>
        button(`sg:pack:view:${bundle.key}`, bundle.short, ButtonStyle.Secondary, {
          emoji: bundle.emoji,
        })
      )
    )
  );
  container.addActionRowComponents(
    row(
      button("sg:order:start", "Start an order", ButtonStyle.Primary, { emoji: EMOJI.ticket }),
      button("sg:prices:view", "Full price guide", ButtonStyle.Secondary, { emoji: EMOJI.orderstatus })
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

/** Detail card for one bundle, shown privately. */
function bundlePanel(bundle) {
  if (!bundle) return errorPanel("That bundle is no longer available.");
  const container = new ContainerBuilder().setAccentColor(bundle.popular ? BRAND.amber : BRAND.color);
  container.addTextDisplayComponents(
    text(
      [
        `## ${bundle.emoji} ${bundle.label}`,
        `**${bundle.price}**  ·  ${bundle.days}  ·  ${bundle.revisions}`,
        `-# ${bundle.tagline}`,
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(bundle.includes.map(item => `• ${item}`).join("\n"))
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
        `**Order Opened By** · <@${order.userId}>`,
        "",
        "Hi, thanks for opening an order. We appreciate you taking the time to order with us. Our designers will be with you shortly. Please make sure your details are complete — you can update them with **Edit Details** below. Follow the ticket guidelines and purchase terms to avoid moderation or ticket closure.",
      ].join("\n"),
      order.avatar || BRAND.logo
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `### ${EMOJI.news} Ticket Guidelines`,
        "• Do not ping anyone — staff are already notified.",
        "• Remain respectful and patient.",
        "• Remain active within your ticket — no response for 24 hours may result in automatic closure.",
        "• Breaking the purchase terms or ticket guidelines may result in closure with no refund.",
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
    "-# Clothing sets 100–120 R$ + tax · single shirt or pants 85 R$ + tax",
    "-# 50% deposit · 50% on completion · 3 changes included",
    "-# Everything is built with Discord Components V2.",
  ];
}

function helpPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addTextDisplayComponents(text(commandList().join("\n")));
  container.addTextDisplayComponents(text(footer()));
  return ephemeral(container);
}

function commandsPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(text(commandList().join("\n")));
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function communityPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.bell} Community`,
        `Welcome to the **${BRAND.name}** community. This is where we post studio news, share designs and run events.`,
        "",
        "### Ways to earn roles",
        `${EMOJI.xmas_star} **Supporter** — wear our server tag in your profile.`,
        `${EMOJI.fire} **Booster** — boost the server for a permanent perk.`,
        `${EMOJI.verified} **Verified** — verify your Roblox account from **Home**.`,
        `${EMOJI.support} **Customer** — opens automatically with your first order.`,
        "",
        "### House rules",
        `${EMOJI.check} Be respectful — no harassment, slurs or drama.`,
        `${EMOJI.check} Keep chat in English and on topic.`,
        `${EMOJI.check} No advertising, spam or DM selling.`,
        `${EMOJI.check} Credit designers when you share their work.`,
        `${EMOJI.check} Follow Discord's Terms of Service at all times.`,
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(
      button("sg:guidelines", "Full Guidelines", ButtonStyle.Secondary, { emoji: EMOJI.news }),
      button("sg:terms", "Purchase Terms", ButtonStyle.Secondary, { emoji: EMOJI.ticket }),
      linkButton("Invite Friends", BRAND.invite, EMOJI.plus)
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function eventsPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.xmas_gift} Events & Giveaways`,
        "Drops, giveaway rounds and seasonal events land here.",
        "",
        `### ${EMOJI.xmas_star} How giveaways work`,
        `${EMOJI.dot} Staff post a giveaway with its prize and end time.`,
        `${EMOJI.dot} Press **Enter Giveaway** on the post to join — one entry per person.`,
        `${EMOJI.dot} Winners are drawn automatically when the timer ends and are pinged here.`,
        `${EMOJI.dot} Leaving before the draw removes your entry.`,
        "",
        "-# Giveaway requirements (account age, roles, verification) are listed on each post.",
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(
      button("sg:events:giveaway", "Active Giveaway", ButtonStyle.Primary, { emoji: EMOJI.xmas_gift }),
      button("sg:support:start", "Ask a Question", ButtonStyle.Secondary, { emoji: EMOJI.support })
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function careersPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.staffteam} Careers`,
        `We are always looking for people who care about the details. Applications are reviewed by **Management** and answered by DM.`,
        "",
        "### Open roles",
        `${EMOJI.designer} **Designer** — make the clothing sets our customers wear.`,
        `${EMOJI.support} **Support** — answer tickets and keep orders moving.`,
        `${EMOJI.staff} **Packer** — deliver finished sets in-game.`,
        `${EMOJI.manager} **Manager** — run the team and the queue.`,
        "",
        "### What we look for",
        `${EMOJI.check} Consistent activity and a clear timezone.`,
        `${EMOJI.check} Portfolio or proof of work for design roles.`,
        `${EMOJI.check} Professional, calm replies with customers.`,
        `${EMOJI.check} You follow the same rules everyone else does.`,
        "",
        "-# One application at a time. Applying again after a decision is fine.",
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(
      button("sg:careers:apply", "Apply Now", ButtonStyle.Primary, { emoji: EMOJI.staff }),
      linkButton("Our Work", BRAND.invite, EMOJI.designer)
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function portfolioPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.designer} Portfolio`,
        "Every set below was designed one order at a time by the studio team.",
        "",
        "Press **Open Gallery** to browse our recent work, or start an order and we will design something for you.",
        "",
        `### ${EMOJI.check} What we design`,
        `${EMOJI.dot} Uniforms and full group sets`,
        `${EMOJI.dot} Shirts, hoodies and layered tops`,
        `${EMOJI.dot} Pants, shorts and matching bottoms`,
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(
      button("sg:portfolio:view", "Open Gallery", ButtonStyle.Primary, { emoji: EMOJI.designer }),
      button("sg:order:start", "Start Order", ButtonStyle.Secondary, { emoji: EMOJI.ticket })
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function coursePanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addSectionComponents(
    section(
      [
        `# ${EMOJI.clothingteacher || EMOJI.designer} Clothing Course`,
        "Learn to design Roblox clothing with **SG's Studios** — shading, templates, and the habits that make designs sell.",
        "",
        "### What you get",
        `${EMOJI.check} Shading and template walkthroughs`,
        `${EMOJI.check} Feedback on your work from studio designers`,
        `${EMOJI.check} A private channel with the course material`,
        `${EMOJI.check} Lifetime access to every future lesson`,
      ].join("\n"),
      BRAND.logo
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `### ${EMOJI.info} Pricing`,
        "**Full course** · 250 R$ + tax",
        "**Single lesson** · 60 R$ + tax",
        "**Group session (3+)** · 200 R$ each",
        "",
        "-# Payment runs through a game pass, same as orders.",
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(
      button("sg:course:apply", "Join the Course", ButtonStyle.Primary, { emoji: EMOJI.clothingteacher || EMOJI.designer }),
      button("sg:support:start", "Ask First", ButtonStyle.Secondary, { emoji: EMOJI.support })
    )
  );
  container.addTextDisplayComponents(text(footer()));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
}

function supportPanel() {
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addMediaGalleryComponents(bannerGallery());
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.support} Support`,
        `Welcome to **${BRAND.name} Support** — the fastest way to reach the team. Whether it is an order, a payment or your Roblox account, pick a topic and we will open a **private ticket** for you.`,
        "",
        "-# Need the rules or prices first? They are linked at the bottom of this panel.",
      ].join("\n")
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `### ${EMOJI.info} How can we help?`,
        `${EMOJI.orderstatus} **Order help** · changes, delivery or a problem with your order`,
        `${EMOJI.ticket} **Payment or purchase** · a game pass that is not showing, refunds or receipts`,
        `${EMOJI.plus} **Package or download** · files, bundles or a download that will not open`,
        `${EMOJI.verified} **Account or verification** · Roblox linking, roles or account access`,
        `${EMOJI.staffteam} **Partnership** · groups, collabs and sponsored work`,
        `${EMOJI.warning} **Report a concern** · report a member, a designer or a bad experience`,
        `${EMOJI.info} **General question** · anything not covered above`,
      ].join("\n")
    )
  );
  container.addActionRowComponents(supportMenu());
  container.addActionRowComponents(
    row(
      button("sg:support:help", "Get Assistance", ButtonStyle.Primary, { emoji: EMOJI.support }),
      button("sg:support:start", "Support Ticket", ButtonStyle.Secondary, { emoji: EMOJI.ticket }),
      button("sg:services", "Services", ButtonStyle.Secondary, { emoji: EMOJI.designer })
    )
  );
  container.addActionRowComponents(
    row(
      button("sg:careers:apply", "Careers", ButtonStyle.Secondary, { emoji: EMOJI.staffteam }),
      button("sg:verify:start", "Link Roblox", ButtonStyle.Secondary, { emoji: EMOJI.verified }),
      button("sg:howto", "Get Set Up", ButtonStyle.Secondary, { emoji: EMOJI.arrow })
    )
  );
  container.addSeparatorComponents(divider());
  container.addTextDisplayComponents(
    text(
      [
        `### ${EMOJI.warning} Before you contact us`,
        `${EMOJI.check} **One issue per ticket** · keep the conversation in one place so nothing gets lost.`,
        `${EMOJI.check} **Stay active** · tickets with no reply for 24 hours may be closed automatically.`,
        `${EMOJI.check} **Stay safe** · never share your password, Roblox cookie or 2FA codes.`,
      ].join("\n")
    )
  );
  container.addTextDisplayComponents(text(footer("We reply in the order tickets arrive")));
  container.addMediaGalleryComponents(footerGallery());
  return payload(container);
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
  const container = new ContainerBuilder().setAccentColor(BRAND.color);
  container.addTextDisplayComponents(
    text(
      [
        `## ${EMOJI.staffteam} Staff Dashboard`,
        `**Open orders** · ${summary.openOrders ?? 0}`,
        `**Awaiting payment** · ${summary.pendingPayments ?? 0}`,
        `**Open tickets** · ${summary.openTickets ?? 0}`,
        `**Orders completed this week** · ${summary.completedWeek ?? 0}`,
        `**Revenue this week** · R$ ${money(summary.revenueWeek ?? 0)}`,
        `**Unpaid payouts** · R$ ${money(summary.unpaidPayouts ?? 0)}`,
        "",
        "### Quick actions",
        "**/orders** · list every open order",
        "**/sales** · revenue and designer breakdown",
        "**/payouts** · pay a designer for completed orders",
        "**/status** · set a service to open, delayed or closed",
        "**/pay** · request a deposit or final payment",
        "**/payments** · recent payments",
        "**/panels** · re-post every panel",
      ].join("\n")
    )
  );
  container.addActionRowComponents(
    row(
      button("sg:order:queue", "Order Queue", ButtonStyle.Primary, { emoji: EMOJI.orderstatus }),
      button("sg:pay:list", "Payments", ButtonStyle.Secondary, { emoji: EMOJI.ticket }),
      button("sg:sales:view", "Sales", ButtonStyle.Secondary, { emoji: EMOJI.activity })
    )
  );
  container.addTextDisplayComponents(text(footer()));
  return payload(container);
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
        `**Clothing sets** · ${PRICE}`,
        `**Single shirt or pants** · ${PRICE_SINGLE}`,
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
