"use strict";

const {
  ActionRowBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require("discord.js");
const store = require("../data");
const ui = require("../ui");
const { EMOJI } = require("../config");
const { isStaff } = require("../permissions");
const { logError, sendLog } = require("../logging");

const POSITIONS = ["Designer", "Support", "Packer", "Editor", "Manager"];

function reviewChannel(guild) {
  const layout = store.layout();
  return (
    (layout?.channels?.staffChat && guild.channels.cache.get(layout.channels.staffChat)) ||
    (layout?.channels?.orderLogs && guild.channels.cache.get(layout.channels.orderLogs)) ||
    null
  );
}

function applicationCard(application, applicant) {
  const container = new ContainerBuilder().setAccentColor(0xe81d1e);
  container.addTextDisplayComponents(
    ui.text(
      [
        `## ${EMOJI.staff} Application #${application.id}`,
        `**${applicant ? `${applicant.tag}` : `<@${application.userId}>`}** · ${application.position}`,
        "",
        `**Experience**\n${ui.clean(application.experience, 700)}`,
        "",
        `**Availability**\n${ui.clean(application.availability, 300)}`,
        application.portfolio ? `\n**Portfolio**\n${ui.clean(application.portfolio, 300)}` : "",
        "",
        `-# Submitted ${ui.timestamp(application.createdAt)} · <@${application.userId}>`,
      ].join("\n")
    )
  );
  if (application.status === "pending") {
    container.addActionRowComponents(
      ui.row(
        ui.button(`sg:careers:accept:${application.id}`, "Accept", ButtonStyle.Success, { emoji: "✅" }),
        ui.button(`sg:careers:deny:${application.id}`, "Deny", ButtonStyle.Danger, { emoji: "❌" })
      )
    );
  } else {
    container.addTextDisplayComponents(
      ui.text(`**Decision** · ${application.status === "accepted" ? "Accepted" : "Denied"}`)
    );
  }
  container.addTextDisplayComponents(ui.text(ui.footer()));
  return ui.payload(container);
}

async function openModal(interaction) {
  const modal = new ModalBuilder()
    .setCustomId("sg:careers:modal")
    .setTitle("Apply to SG's Studios")
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("position")
          .setLabel("Position")
          .setPlaceholder(`Designer, Support, Packer, Editor or Manager`)
          .setMaxLength(30)
          .setRequired(true)
          .setStyle(TextInputStyle.Short)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("experience")
          .setLabel("Experience")
          .setPlaceholder("What have you designed or supported before?")
          .setMaxLength(700)
          .setRequired(true)
          .setStyle(TextInputStyle.Paragraph)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("availability")
          .setLabel("Availability / timezone")
          .setPlaceholder("e.g. 4-8pm IST on weekdays")
          .setMaxLength(200)
          .setRequired(true)
          .setStyle(TextInputStyle.Short)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("portfolio")
          .setLabel("Portfolio link (optional)")
          .setMaxLength(200)
          .setRequired(false)
          .setStyle(TextInputStyle.Short)
      )
    );
  return interaction.showModal(modal);
}

async function handleModal(interaction) {
  const position = (interaction.fields.getTextInputValue("position") || "").trim();
  const experience = (interaction.fields.getTextInputValue("experience") || "").trim();
  const availability = (interaction.fields.getTextInputValue("availability") || "").trim();
  const portfolio = (interaction.fields.getTextInputValue("portfolio") || "").trim();

  if (!experience || !availability) {
    return ui.respondError(interaction, "Experience and availability are required.");
  }

  const existing = (store.data.careers || []).find(
    item => item.userId === interaction.user.id && item.status === "pending"
  );
  if (existing) {
    return ui.respondError(interaction, "You already have an application waiting for review.");
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });

  const application = {
    id: store.nextCareerId(),
    userId: interaction.user.id,
    guildId: interaction.guildId,
    position,
    experience,
    availability,
    portfolio,
    status: "pending",
    createdAt: Date.now(),
    reviewedBy: null,
    reviewedAt: null,
  };
  store.addCareer(application);

  const channel = reviewChannel(interaction.guild);
  let posted = null;
  if (channel?.isTextBased?.()) {
    posted = await channel
      .send(applicationCard(application, interaction.user))
      .catch(error => {
        logError("careers/post", error);
        return null;
      });
  }
  if (posted) await store.updateCareer(application.id, { reviewMessageId: posted.id, reviewChannelId: channel.id });

  return interaction.editReply(
    ui.ephemeral(
      new ContainerBuilder()
        .setAccentColor(0x22c55e)
        .addTextDisplayComponents(
          ui.text(
            `## ${EMOJI.check} Application received\nThanks for applying as **${ui.clean(
              position,
              40
            )}**. Our team reviews applications in the staff channel and will DM you with a decision.`
          )
        )
        .addTextDisplayComponents(ui.text(ui.footer()))
    )
  );
}

async function decide(interaction, accepted) {
  if (!isStaff(interaction.member)) {
    return ui.respondError(interaction, "Only staff can review applications.");
  }
  const id = Number(interaction.customId.split(":")[3]);
  const application = store.careerById(id);
  if (!application) return ui.respondError(interaction, "That application no longer exists.");
  if (application.status !== "pending") {
    return ui.respondError(interaction, "That application was already reviewed.");
  }

  const updated = await store.updateCareer(id, {
    status: accepted ? "accepted" : "denied",
    reviewedBy: interaction.user.id,
    reviewedAt: Date.now(),
  });

  let roleNote = "";
  if (accepted) {
    const layout = store.layout();
    const roleId = layout?.roles?.designer;
    const member = await interaction.guild.members.fetch(application.userId).catch(() => null);
    const role = roleId ? interaction.guild.roles.cache.get(roleId) : null;
    if (member && role) {
      const added = await member.roles.add(role, `Application #${id} accepted`).catch(error => {
        logError("careers/role", error);
        return null;
      });
      roleNote = added ? ` and gave them the **${role.name}** role` : "";
    }
  }

  const user = await interaction.client.users.fetch(application.userId).catch(() => null);
  if (user) {
    await user
      .send({
        content: accepted
          ? `🎉 Your application to **SG's Studios** as **${application.position}** was accepted. Welcome to the team!`
          : `Thank you for applying to **SG's Studios** as **${application.position}**. We are not taking you on this time — feel free to apply again later.`,
        allowedMentions: { parse: [] },
      })
      .catch(() => null);
  }

  await sendLog(
    interaction.guild,
    `Application #${id} ${updated.status}`,
    `<@${application.userId}> · ${application.position} · reviewed by <@${interaction.user.id}>`
  ).catch(() => null);

  const channelId = updated.reviewChannelId;
  const channel = channelId ? interaction.guild.channels.cache.get(channelId) : null;
  const message = channel && updated.reviewMessageId ? await channel.messages.fetch(updated.reviewMessageId).catch(() => null) : null;
  if (message) {
    await message
      .edit({ components: applicationCard(updated, null).components, allowedMentions: { parse: [] } })
      .catch(() => null);
  }

  return ui.respondSuccess(
    interaction,
    `${accepted ? "Accepted" : "Denied"} <@${application.userId}>${roleNote}.`
  );
}

async function handleButton(interaction) {
  const action = interaction.customId.split(":")[2];
  if (action === "apply") return openModal(interaction);
  if (action === "accept") return decide(interaction, true);
  if (action === "deny") return decide(interaction, false);
  return undefined;
}

module.exports = { handleButton, handleModal, applicationCard };
