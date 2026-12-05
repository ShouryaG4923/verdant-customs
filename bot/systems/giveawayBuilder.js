"use strict";

/*
 * Executive giveaway builder.
 *
 * Flow:
 *   1. Pick a target channel (channel select).
 *   2. Fill in the prize details (modal).
 *   3. Choose requirements and the winner mode, then preview or post.
 *
 * The draft lives in memory for 20 minutes. Nothing is written to the database
 * until the executive presses Post.
 */

const {
  ActionRowBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require("discord.js");

const db = require("../db");
const { getSetting } = require("../config");
const {
  COLORS,
  brandEmbed,
  button,
  formatDuration,
  giveawayEmbed,
  giveawayPanel,
  isValidHttpUrl,
  parseDuration,
  respondError,
  respondSuccess,
  row,
} = require("../ui");
const { isExecutive, requireExecutive } = require("../permissions");
const giveaways = require("./giveaways");

const DRAFT_TTL = 20 * 60 * 1000;
const drafts = new Map();

function draftKey(interaction) {
  return `${interaction.guildId}:${interaction.user.id}`;
}

function getDraft(interaction) {
  const key = draftKey(interaction);
  const entry = drafts.get(key);
  if (!entry) return null;
  if (Date.now() - entry.updatedAt > DRAFT_TTL) {
    drafts.delete(key);
    return null;
  }
  return entry.draft;
}

function saveDraft(interaction, draft) {
  drafts.set(draftKey(interaction), { draft, updatedAt: Date.now() });
}

function clearDraft(interaction) {
  drafts.delete(draftKey(interaction));
}

function newDraft() {
  return {
    channelId: "",
    prize: "",
    robux: "",
    duration: 24 * 60 * 60 * 1000,
    winners: 1,
    banner: "",
    footer: "",
    requireVerified: false,
    requireMessages: 0,
    requireRobloxGroup: false,
    winnerMode: "random",
  };
}

function requirementText(draft) {
  const lines = [];
  if (draft.requireVerified) lines.push("Verified member");
  if (draft.requireMessages > 0) lines.push(`${draft.requireMessages}+ messages in general chat`);
  if (draft.requireRobloxGroup) lines.push("In the Verdant Customs Roblox group");
  return lines.length ? lines.map(line => `• ${line}`).join("\n") : "Everyone can enter";
}

function optionsPayload(draft) {
  const requirements = new StringSelectMenuBuilder()
    .setCustomId("giveaway:build:requirements")
    .setPlaceholder("Entry requirements")
    .setMinValues(0)
    .setMaxValues(3)
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel("Verified member")
        .setDescription("Must have the server verified role")
        .setValue("verified")
        .setDefault(draft.requireVerified),
      new StringSelectMenuOptionBuilder()
        .setLabel("50+ messages in general")
        .setDescription("Checked against tracked general chat activity")
        .setValue("messages")
        .setDefault(draft.requireMessages > 0),
      new StringSelectMenuOptionBuilder()
        .setLabel("Roblox group member")
        .setDescription("Must be in the Verdant Customs Roblox group")
        .setValue("group")
        .setDefault(draft.requireRobloxGroup)
    );

  const mode = new StringSelectMenuBuilder()
    .setCustomId("giveaway:build:mode")
    .setPlaceholder("Winner selection")
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel("Random draw")
        .setDescription("Random winners from everyone who entered")
        .setValue("random")
        .setDefault(draft.winnerMode !== "manual"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Host picks winners")
        .setDescription("Host chooses from the real entries after it ends")
        .setValue("manual")
        .setDefault(draft.winnerMode === "manual")
    );

  const embed = brandEmbed({
    title: "Create Giveaway · Step 2 of 2",
    description: [
      "Choose the entry requirements and how the winner is selected.",
      "Then preview the post or send it straight to the channel.",
    ].join("\n"),
    fields: [
      { name: "Channel", value: `<#${draft.channelId}>`, inline: true },
      { name: "Prize", value: draft.prize || "Not set", inline: true },
      { name: "Robux value", value: draft.robux || "Not set", inline: true },
      { name: "Duration", value: formatDuration(draft.duration), inline: true },
      { name: "Winners", value: String(draft.winners), inline: true },
      {
        name: "Winner mode",
        value: draft.winnerMode === "manual" ? "Host picks from real entries" : "Random draw",
        inline: true,
      },
      { name: "Banner", value: draft.banner || "Default giveaway banner", inline: false },
      { name: "Footer", value: draft.footer || "Default footer", inline: false },
      { name: "Requirements", value: requirementText(draft), inline: false },
    ],
    color: COLORS.deepGreen,
  });

  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder().addComponents(requirements),
      new ActionRowBuilder().addComponents(mode),
      row(
        button("giveaway:build:footer", "Edit Footer", ButtonStyle.Secondary, { emoji: "✏️" }),
        button("giveaway:build:preview", "Preview", ButtonStyle.Primary, { emoji: "👁️" }),
        button("giveaway:build:post", "Post Giveaway", ButtonStyle.Success, { emoji: "🎁" }),
        button("giveaway:build:cancel", "Cancel", ButtonStyle.Danger, { emoji: "✖️" })
      ),
    ],
  };
}

function detailsModal(draft = null) {
  const modal = new ModalBuilder()
    .setCustomId("giveaway:build:details")
    .setTitle("Giveaway details");

  const prize = new TextInputBuilder()
    .setCustomId("prize")
    .setLabel("Prize")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("What is the winner getting?")
    .setMaxLength(200)
    .setRequired(true);
  if (draft?.prize) prize.setValue(draft.prize);

  const robux = new TextInputBuilder()
    .setCustomId("robux")
    .setLabel("Robux value (optional)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. 1,000")
    .setMaxLength(40)
    .setRequired(false);
  if (draft?.robux) robux.setValue(draft.robux);

  const duration = new TextInputBuilder()
    .setCustomId("duration")
    .setLabel("Duration")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("30m, 2h, 1d, 1w")
    .setMaxLength(20)
    .setRequired(true);
  duration.setValue(draft ? `${Math.max(1, Math.round(draft.duration / 60000))}m` : "1d");

  const winners = new TextInputBuilder()
    .setCustomId("winners")
    .setLabel("Number of winners (1–20)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("1")
    .setMaxLength(2)
    .setRequired(true);
  winners.setValue(String(draft?.winners ?? 1));

  const banner = new TextInputBuilder()
    .setCustomId("banner")
    .setLabel("Banner URL (optional)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("Leave blank for the default banner")
    .setMaxLength(300)
    .setRequired(false);
  if (draft?.banner) banner.setValue(draft.banner);

  modal.addComponents(
    new ActionRowBuilder().addComponents(prize),
    new ActionRowBuilder().addComponents(robux),
    new ActionRowBuilder().addComponents(duration),
    new ActionRowBuilder().addComponents(winners),
    new ActionRowBuilder().addComponents(banner)
  );
  return modal;
}

function footerModal(draft) {
  const footer = new TextInputBuilder()
    .setCustomId("footer")
    .setLabel("Footer text (optional)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("Leave blank for the default footer")
    .setMaxLength(200)
    .setRequired(false);
  if (draft?.footer) footer.setValue(draft.footer);

  return new ModalBuilder()
    .setCustomId("giveaway:build:footer")
    .setTitle("Giveaway footer")
    .addComponents(new ActionRowBuilder().addComponents(footer));
}

function previewShape(interaction, draft) {
  return {
    id: 0,
    guild_id: interaction.guildId,
    channel_id: draft.channelId,
    message_id: null,
    prize: draft.prize,
    winners_count: draft.winners,
    required_role: null,
    host_id: interaction.user.id,
    status: "active",
    ends_at: Date.now() + draft.duration,
    winners: null,
    robux_amount: draft.robux || null,
    banner_url: draft.banner || null,
    footer: draft.footer || null,
    requirements: null,
    winner_mode: draft.winnerMode,
    require_verified: draft.requireVerified ? 1 : 0,
    require_messages: draft.requireMessages,
    require_roblox_group: draft.requireRobloxGroup ? 1 : 0,
  };
}

async function showStepOne(interaction) {
  const channelSelect = new ChannelSelectMenuBuilder()
    .setCustomId("giveaway:build:channel")
    .setPlaceholder("Choose the channel for this giveaway")
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);

  const payload = {
    embeds: [
      brandEmbed({
        title: "Create Giveaway · Step 1 of 2",
        description: [
          "Pick the channel the giveaway will be posted in.",
          "",
          "The bot must be able to **View Channel**, **Send Messages** and **Embed Links** there.",
        ].join("\n"),
        color: COLORS.deepGreen,
      }),
    ],
    components: [
      new ActionRowBuilder().addComponents(channelSelect),
      row(button("giveaway:build:cancel", "Cancel", ButtonStyle.Danger, { emoji: "✖️" })),
    ],
    flags: MessageFlags.Ephemeral,
  };

  if (interaction.replied || interaction.deferred) return interaction.editReply(payload);
  return interaction.reply(payload);
}

async function handlePanelButton(interaction) {
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can use the giveaway builder.");
  }

  const action = interaction.customId.split(":")[2];
  if (action === "help") {
    return interaction.reply({
      embeds: [
        brandEmbed({
          title: "How the giveaway builder works",
          description: [
            "**1.** Choose a target channel.",
            "**2.** Set the prize, Robux value, duration, winners and banner.",
            "**3.** Pick the requirements and whether the winner is drawn randomly or chosen by the host.",
            "**4.** Preview the post or send it.",
            "",
            "**Entries are real.** Every entry is stored in the database. A manual pick can only choose from people who actually entered.",
          ].join("\n"),
          color: COLORS.deepGreen,
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  }

  if (action === "active") {
    const open = db.giveaways.openForGuild(interaction.guildId);
    return interaction.reply({
      embeds: [
        brandEmbed({
          title: "Open Giveaways",
          description: open.length
            ? open
                .slice(0, 15)
                .map(
                  giveaway =>
                    `**#${giveaway.id}** · ${giveaway.prize}\n<#${giveaway.channel_id}> · ${
                      giveaway.status === "awaiting"
                        ? "choosing winner"
                        : `ends <t:${Math.floor(giveaway.ends_at / 1000)}:R>`
                    }`
                )
                .join("\n\n")
            : "No giveaways are open right now. Press **Create Giveaway** to start one.",
            color: COLORS.deepGreen,
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  }

  if (action === "create") {
    saveDraft(interaction, newDraft());
    return showStepOne(interaction);
  }

  return undefined;
}

async function handleChannelSelect(interaction) {
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can use the giveaway builder.");
  }
  const draft = getDraft(interaction);
  if (!draft) {
    return respondError(interaction, "That builder session expired. Press **Create Giveaway** again.");
  }

  const channel =
    interaction.guild.channels.cache.get(interaction.values[0]) ||
    (await interaction.guild.channels.fetch(interaction.values[0]).catch(() => null));
  if (!channel || !channel.isTextBased() || channel.isVoiceBased()) {
    return respondError(interaction, "Choose a normal text channel.");
  }

  const permissions = channel.permissionsFor(interaction.guild.members.me);
  if (
    !permissions?.has("ViewChannel") ||
    !permissions?.has("SendMessages") ||
    !permissions?.has("EmbedLinks")
  ) {
    return respondError(
      interaction,
      `I cannot post in <#${channel.id}>. Check my **View Channel**, **Send Messages** and **Embed Links** permissions.`
    );
  }

  draft.channelId = channel.id;
  saveDraft(interaction, draft);
  return interaction.showModal(detailsModal(draft));
}

async function handleDetailsModal(interaction) {
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can use the giveaway builder.");
  }
  const draft = getDraft(interaction);
  if (!draft || !draft.channelId) {
    return respondError(interaction, "That builder session expired. Press **Create Giveaway** again.");
  }

  const prize = interaction.fields.getTextInputValue("prize").trim();
  const robux = interaction.fields.getTextInputValue("robux").trim();
  const durationText = interaction.fields.getTextInputValue("duration").trim();
  const winnersText = interaction.fields.getTextInputValue("winners").trim();
  const banner = interaction.fields.getTextInputValue("banner").trim();

  const duration = parseDuration(durationText);
  if (!prize) return respondError(interaction, "The prize cannot be empty.");
  if (!duration) {
    return respondError(
      interaction,
      "That duration is not valid. Use `30m`, `2h`, `1d`, `1w`, or a combination such as `1d12h`."
    );
  }
  const winners = Number.parseInt(winnersText, 10);
  if (!Number.isInteger(winners) || winners < 1 || winners > 20) {
    return respondError(interaction, "Winners must be a whole number between **1** and **20**.");
  }
  if (banner && !isValidHttpUrl(banner)) {
    return respondError(interaction, "The banner must be a full `http://` or `https://` image URL, or left blank.");
  }

  draft.prize = prize;
  draft.robux = robux;
  draft.duration = duration;
  draft.winners = winners;
  draft.banner = banner;
  saveDraft(interaction, draft);

  return interaction.reply({ ...optionsPayload(draft), flags: MessageFlags.Ephemeral });
}

async function handleRequirementsSelect(interaction) {
  const draft = getDraft(interaction);
  if (!draft) return respondError(interaction, "That builder session expired. Press **Create Giveaway** again.");
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can use the giveaway builder.");
  }

  const selected = new Set(interaction.values);
  draft.requireVerified = selected.has("verified");
  draft.requireMessages = selected.has("messages") ? 50 : 0;
  draft.requireRobloxGroup = selected.has("group");
  saveDraft(interaction, draft);
  return interaction.update(optionsPayload(draft));
}

async function handleModeSelect(interaction) {
  const draft = getDraft(interaction);
  if (!draft) return respondError(interaction, "That builder session expired. Press **Create Giveaway** again.");
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can use the giveaway builder.");
  }

  draft.winnerMode = interaction.values[0] === "manual" ? "manual" : "random";
  saveDraft(interaction, draft);
  return interaction.update(optionsPayload(draft));
}

async function handleFooterButton(interaction) {
  const draft = getDraft(interaction);
  if (!draft) return respondError(interaction, "That builder session expired. Press **Create Giveaway** again.");
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can use the giveaway builder.");
  }
  return interaction.showModal(footerModal(draft));
}

async function handleFooterModal(interaction) {
  const draft = getDraft(interaction);
  if (!draft) return respondError(interaction, "That builder session expired. Press **Create Giveaway** again.");
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can use the giveaway builder.");
  }

  draft.footer = interaction.fields.getTextInputValue("footer").trim();
  saveDraft(interaction, draft);
  return interaction.update(optionsPayload(draft));
}

async function handlePreview(interaction) {
  const draft = getDraft(interaction);
  if (!draft) return respondError(interaction, "That builder session expired. Press **Create Giveaway** again.");
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can use the giveaway builder.");
  }

  const payload = giveawayEmbed(previewShape(interaction, draft), 0);
  return interaction.reply({
    content: "**Preview only.** Nothing has been posted yet — press **Post Giveaway** when you are happy with it.",
    ...payload,
    components: [
      ...payload.components,
      row(
        button("giveaway:build:post", "Post Giveaway", ButtonStyle.Success, { emoji: "🎁" }),
        button("giveaway:build:cancel", "Cancel", ButtonStyle.Danger, { emoji: "✖️" })
      ),
    ],
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
  });
}

async function handlePost(interaction) {
  const draft = getDraft(interaction);
  if (!draft) return respondError(interaction, "That builder session expired. Press **Create Giveaway** again.");
  if (!isExecutive(interaction.member)) {
    return respondError(interaction, "Only **Executive+** can use the giveaway builder.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const posted = await giveaways.createFromBuilder(interaction, draft);
  if (posted) clearDraft(interaction);
}

async function handleCancel(interaction) {
  clearDraft(interaction);
  return interaction.update({
    embeds: [
      brandEmbed({
        title: "Giveaway Cancelled",
        description: "Nothing was posted.",
        color: COLORS.deepGreen,
      }),
    ],
    components: [],
  });
}

async function handleInteraction(interaction) {
  if (interaction.isButton()) {
    if (interaction.customId.startsWith("giveaway:panel:")) return handlePanelButton(interaction);
    const action = interaction.customId.split(":")[2];
    if (interaction.customId.startsWith("giveaway:build:")) {
      if (!isExecutive(interaction.member)) {
        return respondError(interaction, "Only **Executive+** can use the giveaway builder.");
      }
      if (action === "footer") return handleFooterButton(interaction);
      if (action === "preview") return handlePreview(interaction);
      if (action === "post") return handlePost(interaction);
      if (action === "cancel") return handleCancel(interaction);
    }
    return undefined;
  }

  if (interaction.isAnySelectMenu()) {
    if (interaction.customId === "giveaway:build:channel") return handleChannelSelect(interaction);
    if (interaction.customId === "giveaway:build:requirements") return handleRequirementsSelect(interaction);
    if (interaction.customId === "giveaway:build:mode") return handleModeSelect(interaction);
    return undefined;
  }

  if (interaction.isModalSubmit()) {
    if (interaction.customId === "giveaway:build:details") return handleDetailsModal(interaction);
    if (interaction.customId === "giveaway:build:footer") return handleFooterModal(interaction);
    return undefined;
  }

  return undefined;
}

async function postPanel(interaction) {
  if (!(await requireExecutive(interaction))) return;
  if (!interaction.channel || !interaction.channel.isTextBased()) {
    return respondError(interaction, "Use this in a text channel.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    await interaction.channel.send(giveawayPanel());
  } catch (error) {
    return respondError(interaction, "The panel could not be posted. Check my channel permissions.");
  }
  return respondSuccess(interaction, "Giveaway panel posted.");
}

module.exports = {
  handleInteraction,
  postPanel,
  buildOptionsPayload: optionsPayload,
};
