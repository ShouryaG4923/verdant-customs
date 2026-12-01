"use strict";

const { InteractionContextType, SlashCommandBuilder } = require("discord.js");
const blacklist = require("../systems/blacklist");

const data = new SlashCommandBuilder()
  .setName("blacklist")
  .setDescription("Manage users who cannot open tickets or place orders.")
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub =>
    sub
      .setName("add")
      .setDescription("Blacklist a user.")
      .addUserOption(option =>
        option.setName("user").setDescription("User to blacklist").setRequired(true)
      )
      .addStringOption(option =>
        option.setName("reason").setDescription("Reason").setRequired(true).setMaxLength(500)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName("remove")
      .setDescription("Remove a user from the blacklist.")
      .addUserOption(option =>
        option.setName("user").setDescription("User to unblacklist").setRequired(true)
      )
      .addStringOption(option =>
        option
          .setName("reason")
          .setDescription("Reason for removing the blacklist (optional)")
          .setRequired(false)
          .setMaxLength(500)
      )
  );

async function execute(interaction) {
  const subcommand = interaction.options.getSubcommand();
  const user = interaction.options.getUser("user", true);
  const reason = interaction.options.getString("reason");

  if (subcommand === "add") return blacklist.add(interaction, user, reason);
  return blacklist.remove(interaction, user, reason);
}

module.exports = { data, execute };
