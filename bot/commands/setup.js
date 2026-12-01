"use strict";

const {
  ChannelType,
  InteractionContextType,
  SlashCommandBuilder,
} = require("discord.js");
const {
  CHANNEL_SETTINGS,
  CATEGORY_SETTINGS,
  ROLE_SETTINGS,
  getSetting,
  setSetting,
  setEnabled,
  isEnabled,
  getTagline,
  getDescription,
  getPaymentMethods,
} = require("../config");
const { COLORS, brandEmbed, respond, respondError, respondSuccess } = require("../ui");
const { requireAdmin } = require("../permissions");

const channelChoices = Object.entries(CHANNEL_SETTINGS).map(([value, meta]) => ({
  name: meta.label,
  value,
}));
const categoryChoices = Object.entries(CATEGORY_SETTINGS).map(([value, meta]) => ({
  name: meta.label,
  value,
}));
const roleChoices = Object.entries(ROLE_SETTINGS).map(([value, meta]) => ({
  name: meta.label,
  value,
}));

const data = new SlashCommandBuilder()
  .setName("setup")
  .setDescription("Configure Verdant Customs channels, categories and roles.")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub
      .setName("channel")
      .setDescription("Set a channel the bot should post to.")
      .addStringOption(option =>
        option
          .setName("type")
          .setDescription("Which channel to configure")
          .setRequired(true)
          .addChoices(...channelChoices)
      )
      .addChannelOption(option =>
        option
          .setName("channel")
          .setDescription("The text channel to use")
          .setRequired(true)
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName("category")
      .setDescription("Set the category used for tickets or orders.")
      .addStringOption(option =>
        option
          .setName("type")
          .setDescription("Which category to configure")
          .setRequired(true)
          .addChoices(...categoryChoices)
      )
      .addChannelOption(option =>
        option
          .setName("category")
          .setDescription("The category channel to use")
          .setRequired(true)
          .addChannelTypes(ChannelType.GuildCategory)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName("role")
      .setDescription("Set a role used by the bot.")
      .addStringOption(option =>
        option
          .setName("type")
          .setDescription("Which role to configure")
          .setRequired(true)
          .addChoices(...roleChoices)
      )
      .addRoleOption(option =>
        option.setName("role").setDescription("The role to use").setRequired(true)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName("logging")
      .setDescription("Turn general event logging on or off.")
      .addBooleanOption(option =>
        option.setName("enabled").setDescription("Enable general logging").setRequired(true)
      )
  )
  .addSubcommand(sub => sub.setName("view").setDescription("Show the current server configuration."));

async function execute(interaction) {
  if (!(await requireAdmin(interaction))) return;

  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "channel") {
    const type = interaction.options.getString("type", true);
    const channel = interaction.options.getChannel("channel", true);
    const target = CHANNEL_SETTINGS[type];
    if (!target) return respondError(interaction, "That channel type is not recognised.");

    setSetting(target.key, channel.id);
    return respondSuccess(
      interaction,
      `**${target.label}** will now use <#${channel.id}>.`
    );
  }

  if (subcommand === "category") {
    const type = interaction.options.getString("type", true);
    const category = interaction.options.getChannel("category", true);
    const target = CATEGORY_SETTINGS[type];
    if (!target) return respondError(interaction, "That category type is not recognised.");

    setSetting(target.key, category.id);
    return respondSuccess(interaction, `**${target.label}** will now use **${category.name}**.`);
  }

  if (subcommand === "role") {
    const type = interaction.options.getString("type", true);
    const role = interaction.options.getRole("role", true);
    const target = ROLE_SETTINGS[type];
    if (!target) return respondError(interaction, "That role type is not recognised.");
    if (role.id === interaction.guild.roles.everyone.id) {
      return respondError(interaction, "The @everyone role cannot be used here.");
    }

    setSetting(target.key, role.id);
    const warning = role.managed
      ? "\n\n⚠️ This role is managed by an integration, so the bot may not be able to assign it."
      : "";
    return respondSuccess(interaction, `**${target.label}** will now use ${role}.${warning}`);
  }

  if (subcommand === "logging") {
    const enabled = interaction.options.getBoolean("enabled", true);
    setEnabled("logging_enabled", enabled);
    return respondSuccess(interaction, `General event logging is now **${enabled ? "enabled" : "disabled"}**.`);
  }

  const fields = [];

  for (const meta of Object.values(CHANNEL_SETTINGS)) {
    const id = getSetting(meta.key, "");
    fields.push({
      name: meta.label,
      value: id ? `<#${id}>` : "Not set",
      inline: true,
    });
  }
  for (const meta of Object.values(CATEGORY_SETTINGS)) {
    const id = getSetting(meta.key, "");
    fields.push({
      name: meta.label,
      value: id ? `<#${id}>` : "Not set",
      inline: true,
    });
  }
  for (const meta of Object.values(ROLE_SETTINGS)) {
    const id = getSetting(meta.key, "");
    fields.push({
      name: `${meta.label} role`,
      value: id ? `<@&${id}>` : "Not set",
      inline: true,
    });
  }

  fields.push({
    name: "General logging",
    value: isEnabled("logging_enabled", true) ? "Enabled" : "Disabled",
    inline: true,
  });
  fields.push({
    name: "Payment methods",
    value: String(getPaymentMethods().length),
    inline: true,
  });

  const embed = brandEmbed({
    title: "Server Setup",
    description: [
      `**Tagline:** ${getTagline()}`,
      `**Description:** ${getDescription() || "Not set"}`,
      "",
      "Use `/setup` to change channels, categories and roles. Use `/customise` for appearance and text.",
    ].join("\n"),
    fields,
    color: COLORS.deepGreen,
  });

  return respond(interaction, embed);
}

module.exports = { data, execute };
