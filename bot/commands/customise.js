"use strict";

const {
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
} = require("discord.js");
const customisation = require("../systems/customisation");
const { COLORS, brandEmbed, respond, respondError, respondSuccess } = require("../ui");
const { requireAdmin } = require("../permissions");

const data = new SlashCommandBuilder()
  .setName("customise")
  .setDescription("Change the bot's appearance, status and custom text.")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub
      .setName("avatar")
      .setDescription("Set the bot avatar from an image attachment.")
      .addAttachmentOption(option =>
        option.setName("image").setDescription("PNG, JPG, GIF or WEBP under 10 MB").setRequired(true)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName("banner")
      .setDescription("Set the bot banner, or store it for branded embeds.")
      .addAttachmentOption(option =>
        option.setName("image").setDescription("PNG, JPG, GIF or WEBP under 10 MB").setRequired(true)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName("description")
      .setDescription("Set the description shown on the dashboard.")
      .addStringOption(option =>
        option
          .setName("text")
          .setDescription("Up to 2,000 characters")
          .setRequired(true)
          .setMaxLength(2000)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName("tagline")
      .setDescription("Set the tagline used in embeds and branding.")
      .addStringOption(option =>
        option.setName("text").setDescription("Up to 100 characters").setRequired(true).setMaxLength(100)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName("status")
      .setDescription("Set the bot's activity status.")
      .addStringOption(option =>
        option
          .setName("type")
          .setDescription("Activity type")
          .setRequired(true)
          .addChoices(
            { name: "Playing", value: "playing" },
            { name: "Watching", value: "watching" },
            { name: "Listening", value: "listening" },
            { name: "Competing", value: "competing" },
            { name: "Custom", value: "custom" }
          )
      )
      .addStringOption(option =>
        option
          .setName("text")
          .setDescription("Status text, up to 128 characters")
          .setRequired(true)
          .setMaxLength(128)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName("welcome")
      .setDescription("Set the join message. Supports {user}, {server} and {membercount}.")
      .addStringOption(option =>
        option
          .setName("message")
          .setDescription("Up to 1,500 characters")
          .setRequired(true)
          .setMaxLength(1500)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName("welcome-dm")
      .setDescription("Enable or disable the welcome DM and optionally change its text.")
      .addBooleanOption(option =>
        option.setName("enabled").setDescription("Send a DM on join").setRequired(true)
      )
      .addStringOption(option =>
        option
          .setName("message")
          .setDescription("Optional new DM text (placeholders supported)")
          .setRequired(false)
          .setMaxLength(1500)
      )
  )
  .addSubcommand(sub => sub.setName("view").setDescription("Show the current customisation."));

async function execute(interaction, client) {
  if (!(await requireAdmin(interaction))) return;

  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "avatar") {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      await customisation.setAvatar(client, interaction.options.getAttachment("image", true));
      return respondSuccess(interaction, "Avatar updated.");
    } catch (error) {
      return respondError(interaction, error.message || "The avatar could not be updated.");
    }
  }

  if (subcommand === "banner") {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const result = await customisation.setBanner(
        client,
        interaction.options.getAttachment("image", true)
      );
      return respondSuccess(
        interaction,
        result.applied
          ? "Banner applied through Discord and saved for embeds."
          : `Discord did not apply the banner (${result.reason}). It was saved and will be used on branded embeds instead.`
      );
    } catch (error) {
      return respondError(interaction, error.message || "The banner could not be updated.");
    }
  }

  if (subcommand === "description") {
    try {
      customisation.setDescription(interaction.options.getString("text", true));
      return respondSuccess(interaction, "Dashboard description updated.");
    } catch (error) {
      return respondError(interaction, error.message);
    }
  }

  if (subcommand === "tagline") {
    try {
      const value = customisation.setTagline(interaction.options.getString("text", true));
      return respondSuccess(interaction, `Tagline updated to **${value}**.`);
    } catch (error) {
      return respondError(interaction, error.message);
    }
  }

  if (subcommand === "status") {
    try {
      const status = customisation.setStatus(
        client,
        interaction.options.getString("type", true),
        interaction.options.getString("text", true)
      );
      return respondSuccess(
        interaction,
        `Status updated to **${status.type} ${status.text}**.`
      );
    } catch (error) {
      return respondError(interaction, error.message);
    }
  }

  if (subcommand === "welcome") {
    try {
      customisation.setWelcomeMessage(interaction.options.getString("message", true));
      return respondSuccess(interaction, "Join message updated.");
    } catch (error) {
      return respondError(interaction, error.message);
    }
  }

  if (subcommand === "welcome-dm") {
    try {
      const enabled = customisation.setWelcomeDm(
        interaction.options.getBoolean("enabled", true),
        interaction.options.getString("message")
      );
      return respondSuccess(
        interaction,
        `Welcome DM is now **${enabled ? "enabled" : "disabled"}**${interaction.options.getString("message") ? " and the message was updated" : ""}.`
      );
    } catch (error) {
      return respondError(interaction, error.message);
    }
  }

  const summary = customisation.summary();
  const embed = brandEmbed({
    title: "Customisation",
    thumbnail: client.user.displayAvatarURL({ size: 256 }),
    fields: [
      { name: "Tagline", value: summary.tagline, inline: false },
      { name: "Description", value: summary.description || "Not set", inline: false },
      {
        name: "Status",
        value: `${summary.statusType} ${summary.statusText}`,
        inline: false,
      },
      {
        name: "Welcome DM",
        value: summary.welcomeDmEnabled ? "Enabled" : "Disabled",
        inline: true,
      },
      { name: "Banner", value: summary.bannerUrl || "Not stored", inline: false },
      {
        name: "Welcome message",
        value: summary.welcomeMessage || "Not set",
        inline: false,
      },
    ],
    color: COLORS.deepGreen,
  });

  return respond(interaction, embed);
}

module.exports = { data, execute };
