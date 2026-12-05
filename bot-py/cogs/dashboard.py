import io
import time

import discord
from discord import app_commands, ui
from discord.ext import commands

from cogs.orders import close_order, member_overwrite
from config import (
    APPLICATION_LOG_CHANNEL_ID, APPLICATION_PING_ROLE_ID, ARROW, CAREER_EMOJI, CREATIVE_REVIEWER_ROLE_ID, CROSS,
    CROSS_EMOJI, DENY, DESIGN_ACCEPT_ROLE_IDS, DONE, DONE_EMOJI, GUIDELINES_BANNER, GUIDELINE_EMOJIS, LOADING,
    MSG_EMOJI, NOTI, NO_PERMS, NO_PERMS_PANEL, PAPER_EMOJI, PARTY, ROBLOX_GROUP_ID, ROBLOX_GROUP_URL, SERVICES,
    STUDENT_EMOJI, SUPPORT_ACCEPT_ROLE_IDS, SUPPORT_BANNER, SUPPORT_CATEGORY_ID, SUPPORT_ROLE_ID, TERMS_BANNER,
    TERMS_URL, TOS_EMOJI, WARNING,
)
from roblox import format_account, get_roblox_account, is_in_group
from storage import store
from utils import (
    asset_banner, asset_files, big_separator, card_media, dashboard_banner, dashboard_files, download, footer,
    send_denied,
)


APPLICATION_TYPES = {
    "design": {"label": "Design", "team": "design team", "member": "designer", "reviewer_role": CREATIVE_REVIEWER_ROLE_ID},
    "support": {"label": "Support", "team": "support team", "member": "support member", "reviewer_role": SUPPORT_ROLE_ID},
}

ANSWER_MAX = 900
IMAGE_EXTENSIONS = (".png", ".jpg", ".jpeg", ".gif", ".webp")


def applications_open(kind: str) -> bool:
    return store.careers.get(kind, "open") == "open"


def closed_message(kind: str) -> str:
    return f"{CROSS} {APPLICATION_TYPES[kind]['label']} applications are currently **closed.**"


def _quote(text: str) -> str:
    return "\n".join(f"> {line}" for line in text.splitlines() or [""])


class DesignerApplicationModal(ui.Modal):
    def __init__(self):
        super().__init__(title="Designer Application")
        self.fields = ui.Select(
            placeholder="Select your fields",
            min_values=1,
            max_values=len(SERVICES),
            required=True,
            options=[discord.SelectOption(label=s["name"], value=key) for key, s in SERVICES.items()],
        )
        self.experience = ui.TextInput(style=discord.TextStyle.paragraph, required=True, max_length=ANSWER_MAX)
        self.why = ui.TextInput(style=discord.TextStyle.paragraph, required=True, max_length=ANSWER_MAX)
        self.portfolio_link = ui.TextInput(required=False, max_length=300)
        self.portfolio_files = ui.FileUpload(required=False, min_values=0, max_values=10)

        self.add_item(ui.Label(text="What fields would you like to apply for?", component=self.fields))
        self.add_item(ui.Label(text="What is your past experience?", component=self.experience))
        self.add_item(ui.Label(text="Why do you want to work at Verdant Customs?", component=self.why))
        self.add_item(ui.Label(text="Portfolio Link (optional)", component=self.portfolio_link))
        self.add_item(ui.Label(text="Portfolio Files (optional)", component=self.portfolio_files))

    async def on_submit(self, interaction: discord.Interaction):
        answers = [
            ("What is your past experience?", self.experience.value),
            ("Why do you want to work at Verdant Customs?", self.why.value),
        ]
        if self.portfolio_link.value:
            answers.append(("Portfolio Link", self.portfolio_link.value))
        await submit_application(interaction, "design", answers, self.fields.values, self.portfolio_files.values)


class SupportApplicationModal(ui.Modal):
    def __init__(self):
        super().__init__(title="Support Application")
        self.why = ui.TextInput(style=discord.TextStyle.paragraph, required=True, max_length=ANSWER_MAX)
        self.role = ui.TextInput(style=discord.TextStyle.paragraph, required=True, max_length=ANSWER_MAX)
        self.experience = ui.TextInput(style=discord.TextStyle.paragraph, required=True, max_length=ANSWER_MAX)
        self.activity = ui.TextInput(placeholder="1-10", required=True, max_length=2)

        self.add_item(ui.Label(text="Why do you want to work at Verdant Customs?", component=self.why))
        self.add_item(ui.Label(text="What's the role of support?", component=self.role))
        self.add_item(ui.Label(text="What is your past experience?", component=self.experience))
        self.add_item(ui.Label(text="What is your activity on a scale from 1-10?", component=self.activity))

    async def on_submit(self, interaction: discord.Interaction):
        answers = [
            ("Why do you want to work at Verdant Customs?", self.why.value),
            ("What's the role of support?", self.role.value),
            ("What is your past experience?", self.experience.value),
            ("What is your activity on a scale from 1-10?", self.activity.value),
        ]
        await submit_application(interaction, "support", answers, [], [])


async def submit_application(
    interaction: discord.Interaction,
    kind: str,
    answers: list[tuple[str, str]],
    fields: list[str],
    attachments: list[discord.Attachment],
):
    if not applications_open(kind):
        return await interaction.response.send_message(closed_message(kind), ephemeral=True)
    await interaction.response.defer(ephemeral=True, thinking=True)
    applicant = interaction.user

    account = await get_roblox_account(applicant.id, interaction.guild.id)
    in_group = await is_in_group(account["roblox_id"], ROBLOX_GROUP_ID) if account else None

    try:
        channel = interaction.client.get_channel(APPLICATION_LOG_CHANNEL_ID) or await interaction.client.fetch_channel(
            APPLICATION_LOG_CHANNEL_ID
        )
    except discord.HTTPException:
        return await interaction.followup.send(f"{CROSS} Applications aren't set up right now.", ephemeral=True)

    limit = channel.guild.filesize_limit if getattr(channel, "guild", None) else 10 * 1024 * 1024
    files, skipped, used = [], [], 0
    for a in attachments:
        if used + a.size <= limit:
            files.append(await a.to_file())
            used += a.size
        else:
            skipped.append(a.filename)

    app = {
        "user_id": applicant.id,
        "user_name": applicant.name,
        "roblox": format_account(account),
        "in_group": in_group,
        "kind": kind,
        "fields": fields,
        "answers": answers,
        "images": [f.filename for f in files if f.filename.lower().endswith(IMAGE_EXTENSIONS)],
        "others": [f.filename for f in files if not f.filename.lower().endswith(IMAGE_EXTENSIONS)],
        "skipped": skipped,
        "status": None,
        "decided_by": None,
        "submitted_at": int(time.time()),
    }
    message = await channel.send(
        view=ApplicationLogView(app), files=files, allowed_mentions=discord.AllowedMentions(users=False, roles=True)
    )
    store.applications[str(message.id)] = app
    store.save()
    await interaction.followup.send(f"{DONE} Your application has been submitted!", ephemeral=True)


class ApplicationLogView(ui.LayoutView):
    def __init__(self, app: dict | None = None):
        super().__init__(timeout=None)
        decided = bool(app and app.get("status"))
        accept_btn = ui.Button(
            custom_id="application:accept", style=discord.ButtonStyle.success, label="Accept", emoji=DONE_EMOJI,
            disabled=decided,
        )
        deny_btn = ui.Button(
            custom_id="application:deny", style=discord.ButtonStyle.danger, label="Deny", emoji=CROSS_EMOJI,
            disabled=decided,
        )
        accept_btn.callback = self.accept
        deny_btn.callback = self.deny
        buttons = ui.ActionRow(accept_btn, deny_btn)

        if app is None:
            self.add_item(buttons)
            return

        info = APPLICATION_TYPES[app["kind"]]
        if app["in_group"] is None:
            group_text = "Not verified" if app["roblox"] == "Not verified" else "Unknown"
        else:
            group_text = "Yes" if app["in_group"] else "No"
        info_lines = [
            f"{ARROW} **User:** <@{app['user_id']}> - {app['user_name']} - {app['user_id']}",
            f"{ARROW} **Roblox Profile:** {app['roblox']}",
            f"{ARROW} **In Group:** {group_text}",
            f"{ARROW} **Type:** {info['label']}",
        ]
        if app["fields"]:
            info_lines.append(f"{ARROW} **Fields:** {', '.join(SERVICES[f]['name'] for f in app['fields'])}")
        info_lines.append(f"{ARROW} **Ping:** <@&{APPLICATION_PING_ROLE_ID}>")

        qa = "\n".join(f"**{question}**\n{_quote(answer)}" for question, answer in app["answers"])

        children = [
            ui.TextDisplay("# Application log\nA new application has been submitted, look below to see the details."),
            ui.Separator(),
            ui.TextDisplay("**Information:**\n" + "\n".join(info_lines)),
            ui.Separator(),
            ui.TextDisplay(f"**Questions & Answers**\n\n{qa}"),
        ]

        if app["images"] or app["others"] or app["skipped"]:
            children += [ui.Separator(), ui.TextDisplay("**Portfolio Files**")]
            if app["images"]:
                children.append(ui.MediaGallery(*(discord.MediaGalleryItem(f"attachment://{n}") for n in app["images"])))
            children += [ui.File(f"attachment://{n}") for n in app["others"]]
            if app["skipped"]:
                children.append(ui.TextDisplay("-# Too large to attach: " + ", ".join(app["skipped"])))

        children.append(ui.Separator())
        if decided:
            verdict = f"{DONE} Accepted" if app["status"] == "accepted" else f"{CROSS} Denied"
            children.append(ui.TextDisplay(f"{verdict} by <@{app['decided_by']}>"))
        children.append(buttons)
        self.add_item(ui.Container(*children))

    @staticmethod
    async def _reupload_portfolio(interaction: discord.Interaction, app: dict) -> list[discord.File]:
        names = app["images"] + app["others"]
        if not names:
            return []
        message = await interaction.channel.fetch_message(interaction.message.id)
        by_name = {a.filename: a for a in message.attachments}
        media = await card_media(message)
        files = []
        for i, name in enumerate(names):
            attachment = by_name.get(name) or (message.attachments[i] if i < len(message.attachments) else None)
            if attachment is None and name in media:
                data = await download(media[name])
                if data:
                    files.append(discord.File(io.BytesIO(data), name))
                    continue
            if attachment is None:
                (app["images"] if name in app["images"] else app["others"]).remove(name)
                continue
            files.append(await attachment.to_file(filename=name))
        return files

    async def accept(self, interaction: discord.Interaction):
        await self._decide(interaction, accepted=True)

    async def deny(self, interaction: discord.Interaction):
        await self._decide(interaction, accepted=False)

    async def _decide(self, interaction: discord.Interaction, accepted: bool):
        app = store.applications.get(str(interaction.message.id))
        if app is None:
            return await interaction.response.send_message("This application no longer exists.", ephemeral=True)
        info = APPLICATION_TYPES[app["kind"]]
        if not any(r.id == info["reviewer_role"] for r in interaction.user.roles):
            return await interaction.response.send_message(NO_PERMS, ephemeral=True)
        if app["status"]:
            return await interaction.response.send_message(
                f"{CROSS} This application was already {app['status']} by <@{app['decided_by']}>.", ephemeral=True
            )

        app["status"] = "accepted" if accepted else "denied"
        app["decided_by"] = interaction.user.id
        store.save()
        await interaction.response.defer()

        redrawn = False
        if "answers" in app:
            try:
                files = await self._reupload_portfolio(interaction, app)
                await interaction.edit_original_response(
                    view=ApplicationLogView(app), attachments=files, allowed_mentions=discord.AllowedMentions.none()
                )
                redrawn = True
            except discord.HTTPException as e:
                print(f"Couldn't redraw application {interaction.message.id}: {e}")
        if not redrawn:
            verdict = f"{DONE} Accepted" if accepted else f"{CROSS} Denied"
            await interaction.message.reply(
                f"{verdict} by {interaction.user.mention}", allowed_mentions=discord.AllowedMentions.none()
            )

        member = interaction.guild.get_member(app["user_id"]) if interaction.guild else None
        problems = []
        if accepted:
            if app["kind"] == "design":
                role_ids = DESIGN_ACCEPT_ROLE_IDS + [SERVICES[f]["role"] for f in app["fields"]]
            else:
                role_ids = SUPPORT_ACCEPT_ROLE_IDS
            roles = [r for r in (interaction.guild.get_role(i) for i in role_ids) if r]
            if member is None:
                problems.append("They're no longer in the server, so no roles were given.")
            else:
                try:
                    await member.add_roles(*roles, reason=f"{info['label']} application accepted by {interaction.user}")
                except discord.HTTPException:
                    problems.append("I couldn't give them their roles, check my role position.")
            dm = (
                f"{PARTY} Congratulations! You are now officially a {info['member']} here at Verdant Customs! "
                "If you have any questions please create a support ticket."
            )
        else:
            dm = (
                f"{DENY} Unfortunately your application for the {info['team']} did not get accepted, "
                "feel free to reapply!"
            )

        try:
            user = member or await interaction.client.fetch_user(app["user_id"])
            await user.send(dm)
        except discord.HTTPException:
            problems.append("Their DMs are closed, so they weren't messaged.")

        if problems:
            await interaction.followup.send(f"{CROSS} " + " ".join(problems), ephemeral=True)


def is_support(member: discord.Member) -> bool:
    return any(r.id == SUPPORT_ROLE_ID for r in member.roles)


class SupportModal(ui.Modal):
    def __init__(self):
        super().__init__(title="Open a Support Ticket")
        self.reason = ui.TextInput(style=discord.TextStyle.paragraph, required=True, max_length=1500)
        self.add_item(ui.Label(
            text="Reason for opening this ticket",
            description="Please be as descriptive as possible",
            component=self.reason,
        ))
        self.add_item(ui.TextDisplay(f"{WARNING} Do not ping staff after submitting, please wait patiently for a response."))

    async def on_submit(self, interaction: discord.Interaction):
        await interaction.response.send_message(f"{LOADING} Loading your ticket...", ephemeral=True)
        guild = interaction.guild
        opener = interaction.user
        category = guild.get_channel(SUPPORT_CATEGORY_ID)
        support_role = guild.get_role(SUPPORT_ROLE_ID)

        overwrites = {
            guild.default_role: discord.PermissionOverwrite(view_channel=False),
            opener: member_overwrite(),
            guild.me: discord.PermissionOverwrite(
                view_channel=True, send_messages=True, attach_files=True, embed_links=True,
                read_message_history=True, manage_channels=True,
            ),
        }
        if support_role:
            overwrites[support_role] = member_overwrite()

        channel = await guild.create_text_channel(
            name=f"support-{opener.name}",
            category=category if isinstance(category, discord.CategoryChannel) else None,
            overwrites=overwrites,
            reason=f"Support ticket opened by {opener}",
        )
        ticket = {
            "opener_id": opener.id,
            "opener_name": opener.name,
            "claimer_id": None,
            "opened_at": int(time.time()),
            "reason": self.reason.value,
            "roblox": format_account(await get_roblox_account(opener.id, guild.id)),
        }
        store.support_tickets[str(channel.id)] = ticket
        store.save()

        await channel.send(
            view=SupportTicketView(ticket),
            files=asset_files(SUPPORT_BANNER),
            allowed_mentions=discord.AllowedMentions(users=True, roles=True),
        )
        await interaction.edit_original_response(content=f"{DONE} Ticket created, {channel.mention}")


class SupportTicketView(ui.LayoutView):
    def __init__(self, ticket: dict | None = None):
        super().__init__(timeout=None)
        claimed = bool(ticket and ticket.get("claimer_id"))
        claim_btn = ui.Button(
            custom_id="support:claim",
            style=discord.ButtonStyle.danger if claimed else discord.ButtonStyle.success,
            label="Unclaim" if claimed else "Claim",
            emoji=CROSS_EMOJI if claimed else DONE_EMOJI,
        )
        close_btn = ui.Button(custom_id="support:close", style=discord.ButtonStyle.danger, label="Close", emoji=CROSS_EMOJI)
        claim_btn.callback = self.toggle_claim
        close_btn.callback = self.close
        buttons = ui.ActionRow(claim_btn, close_btn)

        if ticket is None:
            self.add_item(buttons)
            return

        self.add_item(ui.Container(
            asset_banner(SUPPORT_BANNER),
            big_separator(),
            ui.TextDisplay(
                f"-# <@{ticket['opener_id']}> | <@&{SUPPORT_ROLE_ID}>\n\n"
                f"{NOTI} A new support ticket has been opened. Ensure to assist the user with their inquiry.\n\n"
                "**Ticket Guidelines**\n"
                f"{ARROW} Do not ping anyone; our team has already been notified of your ticket. \n"
                f"{ARROW} Remain respectful & patient. \n"
                f"{ARROW} Remain active to avoid ticket closure.\n\n"
                "**Ticket Details**\n"
                f"**Username:** {ticket['opener_name']} - {ticket['opener_id']}\n"
                f"**Roblox Username:** {ticket['roblox']}\n"
                f"**Ticket Inquiry:** {ticket['reason']}"
            ),
            buttons,
            big_separator(),
            footer(),
        ))

    async def toggle_claim(self, interaction: discord.Interaction):
        ticket = store.support_tickets.get(str(interaction.channel_id))
        if ticket is None:
            return await interaction.response.send_message("This ticket no longer exists.", ephemeral=True)
        if not is_support(interaction.user):
            return await interaction.response.send_message(NO_PERMS, ephemeral=True)

        claimer_id = ticket.get("claimer_id")
        if claimer_id is None:
            ticket["claimer_id"] = interaction.user.id
            notice = f"{DONE} {interaction.user.mention} has claimed this ticket."
        elif claimer_id == interaction.user.id:
            ticket["claimer_id"] = None
            notice = f"{CROSS} {interaction.user.mention} has unclaimed this ticket, staff will be with you shortly."
        else:
            return await interaction.response.send_message(
                f"{CROSS} This ticket is already claimed by <@{claimer_id}>.", ephemeral=True
            )
        await interaction.response.defer()
        store.save()

        await interaction.edit_original_response(
            view=SupportTicketView(ticket), attachments=asset_files(SUPPORT_BANNER),
            allowed_mentions=discord.AllowedMentions.none(),
        )
        await interaction.channel.send(notice)

    async def close(self, interaction: discord.Interaction):
        ticket = store.support_tickets.get(str(interaction.channel_id))
        if ticket is None:
            return await interaction.response.send_message("This ticket no longer exists.", ephemeral=True)
        if not is_support(interaction.user):
            return await interaction.response.send_message(NO_PERMS, ephemeral=True)
        await close_order(interaction, ticket, "support")


class InfoSelect(ui.Select):
    def __init__(self):
        super().__init__(
            custom_id="dashboard:info",
            placeholder="Information Index",
            options=[
                discord.SelectOption(
                    label="Guidelines", value="guidelines", description="View our server guidelines.", emoji=PAPER_EMOJI
                ),
                discord.SelectOption(
                    label="Terms of Service", value="terms", description="View our Terms of Service.", emoji=TOS_EMOJI
                ),
            ],
        )

    async def callback(self, interaction: discord.Interaction):
        if self.values[0] == "guidelines":
            view, files = GuidelinesView(), asset_files(GUIDELINES_BANNER)
        else:
            view, files = TermsView(), asset_files(TERMS_BANNER)
        await interaction.response.send_message(view=view, files=files, ephemeral=True)


class DashboardView(ui.LayoutView):
    def __init__(self, founded_ts: int = 0):
        super().__init__(timeout=None)
        support_btn = ui.Button(
            custom_id="dashboard:support", style=discord.ButtonStyle.primary, label="Contact Support", emoji=MSG_EMOJI
        )
        careers_btn = ui.Button(
            custom_id="dashboard:careers", style=discord.ButtonStyle.secondary, label="Careers", emoji=CAREER_EMOJI
        )
        support_btn.callback = self.contact_support
        careers_btn.callback = self.careers

        self.add_item(ui.Container(
            dashboard_banner(),
            big_separator(),
            ui.TextDisplay(
                "# Dashboard\n"
                f"Welcome to Verdant Customs. We were founded on the <t:{founded_ts}:D> we aim to provide "
                "high-quality, affordable products for all clients. Not only orders but fun events and giveaways "
                "for all of our community!"
            ),
            ui.ActionRow(support_btn, careers_btn, ui.Button(label="Roblox Group", url=ROBLOX_GROUP_URL)),
            ui.ActionRow(InfoSelect()),
            big_separator(),
            footer(),
        ))

    async def contact_support(self, interaction: discord.Interaction):
        await interaction.response.send_modal(SupportModal())

    async def careers(self, interaction: discord.Interaction):
        await interaction.response.send_message(view=CareersView(), files=dashboard_files(), ephemeral=True)


class CareersView(ui.LayoutView):
    def __init__(self):
        super().__init__(timeout=None)
        designer_btn = ui.Button(
            custom_id="careers:designer", style=discord.ButtonStyle.secondary, label="Designer Application",
            emoji=STUDENT_EMOJI, disabled=not applications_open("design"),
        )
        support_btn = ui.Button(
            custom_id="careers:support", style=discord.ButtonStyle.secondary, label="Support Department",
            emoji=MSG_EMOJI, disabled=not applications_open("support"),
        )
        designer_btn.callback = self.designer
        support_btn.callback = self.support

        self.add_item(ui.Container(
            dashboard_banner(),
            big_separator(),
            ui.TextDisplay(
                "# Careers\nWelcome to Verdant Customs careers. You're able to apply for two different positions, "
                "please note they both have strict requirements when applying. You're able to apply for our "
                "Creative Department and our Support Department when open.\n"
                "# Requirements\n"
                "- Professionalism & activity.\n"
                "- 13 years of age minimum.\n"
                f"- Member of our [Roblox community]({ROBLOX_GROUP_URL}) in order to be paid.\n\n"
                "Clicking on one of our applications will prompt an application on your screen."
            ),
            ui.ActionRow(designer_btn, support_btn),
            big_separator(),
            footer(),
        ))

    async def designer(self, interaction: discord.Interaction):
        if not applications_open("design"):
            return await interaction.response.send_message(closed_message("design"), ephemeral=True)
        await interaction.response.send_modal(DesignerApplicationModal())

    async def support(self, interaction: discord.Interaction):
        if not applications_open("support"):
            return await interaction.response.send_message(closed_message("support"), ephemeral=True)
        await interaction.response.send_modal(SupportApplicationModal())


class GuidelinesView(ui.LayoutView):
    def __init__(self):
        super().__init__()
        e = GUIDELINE_EMOJIS
        self.add_item(ui.Container(
            asset_banner(GUIDELINES_BANNER),
            big_separator(),
            ui.TextDisplay(
                f"{e['ppl']} **Respect**\nShow respect to all members and value their perspectives. Harassment, "
                "discrimination, or offensive behavior has no place here. \n\n"
                f"{e['context']} **Maintain Relevance**\nKeep discussions relevant to the design community and its' "
                "objectives. Utilize designated channels for specific topics to ensure clarity and organization.\n\n"
                f"{e['personn']} **Safe for Work**\nEnsure all content is appropriate for all users by avoiding "
                "explicit or offensive material. Refrain from sharing suspicious links or unsafe content. \n\n"
                f"{e['bulb']} **Common Sense**\nYou reserve the right to be moderated under any occasion, regardless "
                "if listed here or not. Exercise good judgement, think before speaking, and maintain a considerate "
                "attitude. \n\n"
                f"{WARNING} We recommend adhering to [Discord's terms](https://discord.com/terms) & "
                "[guidelines](https://discord.com/guidelines) at all times to avoid moderation. "
            ),
            big_separator(),
            footer(),
        ))


class TermsView(ui.LayoutView):
    def __init__(self):
        super().__init__()
        self.add_item(ui.Container(
            asset_banner(TERMS_BANNER),
            big_separator(),
            ui.TextDisplay(
                "# Terms of Service\nWhen opening an order or purchase a package you automatically agree to all "
                "agreements and Terms of Services set by Verdant Customs. Ensure you're up to date with all of these "
                "terms before opening an order or purchasing a package."
            ),
            ui.ActionRow(ui.Button(label="Terms of Service", url=TERMS_URL)),
            big_separator(),
            footer(),
        ))


class Dashboard(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @commands.command(name="dashboard")
    @commands.guild_only()
    async def dashboard(self, ctx: commands.Context):
        if not ctx.author.guild_permissions.administrator:
            return await send_denied(ctx, NO_PERMS_PANEL)
        founded = int(ctx.guild.created_at.timestamp())
        await ctx.channel.send(view=DashboardView(founded), files=dashboard_files())
        try:
            await ctx.message.delete()
        except discord.HTTPException:
            pass


class Career(commands.GroupCog, group_name="career", group_description="Manage careers"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="status", description="Disable or open applications")
    @app_commands.guild_only()
    @app_commands.describe(type="Which application", status="Open or close it")
    @app_commands.choices(
        type=[app_commands.Choice(name=info["label"], value=kind) for kind, info in APPLICATION_TYPES.items()],
        status=[
            app_commands.Choice(name="Open", value="open"),
            app_commands.Choice(name="Closed", value="closed"),
        ],
    )
    async def status(
        self, interaction: discord.Interaction, type: app_commands.Choice[str], status: app_commands.Choice[str]
    ):
        if not interaction.user.guild_permissions.administrator:
            return await send_denied(interaction)
        store.careers[type.value] = status.value
        store.save()
        emoji = DONE if status.value == "open" else CROSS
        await interaction.response.send_message(
            f"{emoji} **{type.name}** applications are now **{status.name.lower()}.**", ephemeral=True
        )


async def setup(bot: commands.Bot):
    await bot.add_cog(Career(bot))
    await bot.add_cog(Dashboard(bot))
