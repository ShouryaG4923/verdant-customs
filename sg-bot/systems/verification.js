"use strict";

const {
  ActionRowBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require("discord.js");
const { ROLE_NAMES } = require("../config");
const store = require("../data");
const ui = require("../ui");
const { lookupUsername, lookupDockStatus, createDockSession, avatarUrl } = require("../roblox");
const { botCanManageRole } = require("../permissions");
const { logError, sendLog } = require("../logging");

function findVerifiedRole(guild) {
  const roleId = store.layout()?.roles?.verified;
  if (roleId) {
    const role = guild.roles.cache.get(roleId);
    if (role) return role;
  }
  return guild.roles.cache.find(role => role.name === ROLE_NAMES.verified) || null;
}

async function showModal(interaction) {
  const modal = new ModalBuilder()
    .setCustomId("sg:verify:submit")
    .setTitle("Verify Roblox");

  const username = new TextInputBuilder()
    .setCustomId("username")
    .setLabel("Roblox username")
    .setPlaceholder("Your exact Roblox username")
    .setStyle(TextInputStyle.Short)
    .setMinLength(3)
    .setMaxLength(50)
    .setRequired(true);

  const existing = store.verification(interaction.user.id);
  if (existing?.username) username.setValue(existing.username);

  modal.addComponents(new ActionRowBuilder().addComponents(username));
  return interaction.showModal(modal);
}

async function verifyMember(guild, member, robloxUser) {
  const role = findVerifiedRole(guild);
  if (!role) {
    return { error: "The **Verified** role is not configured. Ask an administrator to run `/setup`." };
  }
  if (!botCanManageRole(guild, role)) {
    return {
      error:
        "I cannot assign the **Verified** role. Please move my bot role above the Verified role and try again.",
    };
  }
  if (!member) {
    return { error: "I could not find your member record in this server." };
  }

  if (!member.roles.cache.has(role.id)) {
    try {
      await member.roles.add(role, "Verified through SG's Studios");
    } catch (error) {
      logError("verification/add-role", error);
      return { error: "I could not give you the Verified role. Please contact staff." };
    }
  }

  const avatar = robloxUser.avatar || (await avatarUrl(robloxUser.id));
  const verification = {
    id: robloxUser.id,
    username: robloxUser.username,
    displayName: robloxUser.displayName || robloxUser.username,
    avatar,
    verifiedAt: Date.now(),
  };
  store.setVerification(member.id, verification);

  return { verification, role };
}

async function applyVerification(interaction, robloxUser) {
  const guild = interaction.guild;
  const member = await guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member) {
    return { error: "I could not find your member record in this server." };
  }
  return verifyMember(guild, member, robloxUser);
}

function dockKey() {
  return (process.env.DOCK_API_KEY || process.env.DOCKSYS_API_KEY || "").trim();
}

async function start(interaction) {
  if (!interaction.inGuild() || !interaction.guild) {
    return interaction.reply(ui.errorPanel("Verification is only available inside the server."));
  }
  if (!dockKey()) {
    return interaction.reply(
      ui.errorPanel(
        "Dock verification is not connected yet. Ask an administrator to add the Dock API key, then try again."
      )
    );
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });

  const { user: dock } = await lookupDockStatus(interaction.user.id, interaction.guild.id);
  if (dock) {
    const avatar = await avatarUrl(dock.id);
    return interaction.editReply(ui.verificationConfirm({ ...dock, avatar }));
  }

  const session = await createDockSession(interaction.user.id, interaction.guild.id);
  if (!session.url) {
    return interaction.editReply(
      ui.errorPanel(session.error || "Dock could not start a verification session. Try again in a moment.")
    );
  }
  return interaction.editReply(ui.verificationStart(session.url));
}

async function check(interaction) {
  if (!interaction.inGuild() || !interaction.guild) {
    return interaction.reply(ui.errorPanel("Verification is only available inside the server."));
  }
  if (!dockKey()) {
    return interaction.reply(
      ui.errorPanel(
        "Dock verification is not connected yet. Ask an administrator to add the Dock API key, then try again."
      )
    );
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
  const { user: dock, error } = await lookupDockStatus(interaction.user.id, interaction.guild.id);
  if (!dock) {
    const session = await createDockSession(interaction.user.id, interaction.guild.id);
    if (session.url) {
      return interaction.editReply(
        ui.verificationStart(
          session.url,
          error || "No linked Roblox account was found yet. Finish the Dock steps, then press **Check Verification** again."
        )
      );
    }
    return interaction.editReply(
      ui.errorPanel(error || session.error || "No linked Roblox account was found yet.")
    );
  }

  const avatar = await avatarUrl(dock.id);
  const result = await applyVerification(interaction, { ...dock, avatar });
  if (result.error) return interaction.editReply(ui.errorPanel(result.error));

  await interaction.editReply(ui.verificationSuccess(result.verification));
  await sendLog(
    interaction.guild,
    "Member Verified",
    `<@${interaction.user.id}> verified as **${result.verification.username}** (${result.verification.id}) through Dock.`
  );
}

async function continueDock(interaction) {
  await interaction.deferUpdate();

  const { user: dock, error } = await lookupDockStatus(interaction.user.id, interaction.guild.id);
  if (!dock) {
    return interaction.editReply(
      ui.errorPanel(
        error || "I could not find your linked Roblox account anymore. Try the Dock link again."
      )
    );
  }

  const avatar = await avatarUrl(dock.id);
  const result = await applyVerification(interaction, { ...dock, avatar });
  if (result.error) {
    return interaction.editReply(ui.errorPanel(result.error));
  }

  await interaction.editReply(ui.verificationSuccess(result.verification));
  await sendLog(
    interaction.guild,
    "Member Verified",
    `<@${interaction.user.id}> verified as **${result.verification.username}** (${result.verification.id}).`
  );
}

async function handleModal(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });

  const username = interaction.fields.getTextInputValue("username").trim();
  const robloxUser = await lookupUsername(username);
  if (!robloxUser) {
    return interaction.editReply(
      ui.errorPanel("I could not find that Roblox username. Check the spelling and try again.")
    );
  }

  const avatar = await avatarUrl(robloxUser.id);
  const result = await applyVerification(interaction, { ...robloxUser, avatar });
  if (result.error) {
    return interaction.editReply(ui.errorPanel(result.error));
  }

  await interaction.editReply(ui.verificationSuccess(result.verification));
  await sendLog(
    interaction.guild,
    "Member Verified",
    `<@${interaction.user.id}> verified as **${result.verification.username}** (${result.verification.id}).`
  );
}

async function handleButton(interaction) {
  if (interaction.customId === "sg:verify:start") return start(interaction);
  if (interaction.customId === "sg:verify:check") return check(interaction);
  if (interaction.customId.startsWith("sg:verify:continue:")) return continueDock(interaction);
  return null;
}

module.exports = {
  start,
  showModal,
  handleButton,
  handleModal,
  verifyMember,
  findVerifiedRole,
};
