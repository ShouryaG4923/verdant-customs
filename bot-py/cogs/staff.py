import asyncio
import io
import time
from datetime import datetime, time as clock_time, timedelta, timezone

import discord
from discord import app_commands, ui
from discord.ext import commands

from config import (
    ACTIVE_ORDERS_PER_WEEK, ARROW, CROSS, CROSS_EMOJI, DESIGNER_ROLE_ID, DONE, DONE_EMOJI, FREE_RELEASE_ROLE_ID,
    INACTIVE_REPORT_ROLE_ID, NO_PERMISSION, PLANE, QUALITY_CONTROL_CHANNEL_ID, QUALITY_CONTROL_ROLE_ID,
    QUALITY_REQUEST_ROLE_ID, QUOTA_MANAGE_ROLE_ID, ROBLOX_GROUP_ID, ROBLOX_GROUP_URL, STAR,
)
from roblox import RobloxError, RobloxRateLimited, get_group_info
from storage import store
from utils import card, footer_files, footer_items, send_denied, text_card


def week_start(now: datetime | None = None) -> datetime:
    now = now or datetime.now(timezone.utc)
    days_since = (now.weekday() - 5) % 7
    return datetime.combine((now - timedelta(days=days_since)).date(), clock_time.min, tzinfo=timezone.utc)


def _claim_time(ticket: dict) -> float:
    if ticket.get("claimed_at"):
        return datetime.fromisoformat(ticket["claimed_at"]).timestamp()
    return float(ticket.get("opened_at") or 0)


def count_claims_since(user_id: int, cutoff_iso: str) -> int:
    cutoff = datetime.fromisoformat(cutoff_iso).timestamp()
    tickets = list(store.tickets.values()) + store.data.get("closed_orders", [])
    return sum(1 for t in tickets if t.get("claimer_id") == user_id and _claim_time(t) >= cutoff)


def claims_this_week(user_id: int) -> int:
    return count_claims_since(user_id, week_start().isoformat())


def get_quota() -> int:
    return int(store.data.get("weekly_quota", 0))


async def set_quota(quota: int):
    async with store.lock:
        store.data["weekly_quota"] = quota
        store.save()


PAGE_SIZE = 10


def _stamp(week_start_ts: int) -> str:
    return f"<t:{week_start_ts}:D>"


def group_card(group: dict) -> ui.LayoutView:
    owner = (group.get("owner") or {}).get("username") or "*No owner*"
    return card(
        ui.TextDisplay(
            f"## {group.get('name', 'Group')}\n**Owner:** {owner}\n**Members:** {group.get('memberCount', 0):,}\n"
            f"**Group Link:** [Join]({ROBLOX_GROUP_URL})"
        ),
        ui.Separator(),
        *footer_items(),
    )


def inactive_container(page_rows: list[tuple[int, int]], any_inactive: bool, rows: list[ui.Item]) -> ui.Container:
    if not any_inactive:
        body = f"**Designers:**\nEvery designer has claimed at least {ACTIVE_ORDERS_PER_WEEK} orders this week."
    else:
        body = "**Designers:**\n" + "\n".join(
            f"{ARROW} <@{user_id}> has claimed **{count} order{'' if count == 1 else 's'}.**"
            for user_id, count in page_rows
        )
    return ui.Container(
        ui.TextDisplay(
            "## Inactive Designers\n> Look below to see the list of users who haven't claimed enough orders this week."
        ),
        ui.Separator(),
        ui.TextDisplay(body),
        ui.Separator(),
        *rows,
        *footer_items(),
    )


def quota_container(quota: int, week_start_ts: int, rows: list[ui.Item]) -> ui.Container:
    return ui.Container(
        ui.TextDisplay("## Design Quota\n> Track how many orders each designer has completed this week.\n"),
        ui.Separator(),
        ui.TextDisplay(
            f"{ARROW} **Weekly quota:** {quota or 'not set'}\n{ARROW} **Week began:** {_stamp(week_start_ts)}"
        ),
        ui.Separator(),
        *rows,
        ui.Separator(),
        *footer_items(),
    )


def leaderboard_container(
    ranked: list[tuple[int, int]], page: int, quota: int, week_start_ts: int, rows: list[ui.Item]
) -> ui.Container:
    start = page * PAGE_SIZE
    lines = []
    for rank, (user_id, count) in enumerate(ranked[start:start + PAGE_SIZE], start=start + 1):
        if quota:
            lines.append(f"{DONE if count >= quota else CROSS} **{rank}.** <@{user_id}> — **{count}/{quota}**")
        else:
            lines.append(f"{ARROW} **{rank}.** <@{user_id}> — **{count}**")
    children: list[ui.Item] = [
        ui.TextDisplay(f"## Design Quota Leaderboard\n-# Week beginning {_stamp(week_start_ts)}"),
        ui.Separator(),
        ui.TextDisplay("\n".join(lines) or "No designers found."),
        ui.Separator(),
    ]
    if quota and ranked:
        hit = sum(1 for _, count in ranked if count >= quota)
        children.append(ui.TextDisplay(f"-# {hit}/{len(ranked)} designers have hit the quota this week."))
    return ui.Container(*children, *rows, ui.Separator(), *footer_items())


def progress_card(count: int, quota: int, week_start_ts: int, user_id: int | None = None) -> ui.LayoutView:
    heading = f"## Design Quota\n-# <@{user_id}>" if user_id else "## Your Progress"
    who = "They've" if user_id else "You've"
    text = f"{heading}\n-# Week beginning {_stamp(week_start_ts)}\n\n"
    if not quota:
        text += f"{ARROW} {who} claimed **{count}** order(s) this week.\n-# No weekly quota has been set yet."
    else:
        text += f"{ARROW} **{count}/{quota}** orders claimed this week\n"
        if quota <= 15:
            done = min(count, quota)
            text += STAR * done + "▫️" * (quota - done) + "\n"
        if count >= quota:
            text += f"\n{DONE} {who} hit the quota!"
        else:
            text += f"\n{CROSS} **{quota - count}** more to go."
    return card(ui.TextDisplay(text), ui.Separator(), *footer_items())


def quality_items(requester_id: int, rows: list[ui.Item], verdict: str | None = None) -> list[ui.Item]:
    container = ui.Container(
        ui.TextDisplay(
            f"## Quality Control\n<@{requester_id}> has requested quality control - review the work via the thread "
            "and click approve or deny. If work is denied, ensure you provide feedback to the designer."
        ),
        ui.Separator(),
        *([ui.TextDisplay(verdict)] if verdict else rows),
    )
    if verdict:
        return [container]
    return [ui.TextDisplay(f"<@&{QUALITY_CONTROL_ROLE_ID}>"), container]


def release_card(items: list[str], credit_id: int, ping_mention: str, preview_name: str, file_name: str) -> ui.LayoutView:
    listed = "\n".join(f"{ARROW} {item}" for item in items)
    return card(
        ui.TextDisplay(
            f"# {PLANE} Free Release\n> This resource is available free of charge for everyone. Feel free to use it, "
            "modify the files to suit your needs, and incorporate them into any of your own projects. Enjoy!\n\n"
            f"**Included Item(s)**\n{listed}\n-# Credits <@{credit_id}> I **Ping:** {ping_mention}"
        ),
        ui.Separator(),
        ui.MediaGallery(discord.MediaGalleryItem(f"attachment://{preview_name}")),
        ui.File(f"attachment://{file_name}"),
    )


NONE = discord.AllowedMentions.none()
ROLE_MISSING = f"{CROSS} The designer role isn't set up right, tell an admin."
PAGE_TIMEOUT = 600


def has_role(member: discord.Member, role_id: int) -> bool:
    return member.guild_permissions.administrator or any(r.id == role_id for r in member.roles)


def _week_ts() -> int:
    return int(week_start().timestamp())


def designer_counts(guild: discord.Guild) -> list[tuple[int, int]] | None:
    role = guild.get_role(DESIGNER_ROLE_ID)
    if role is None:
        return None
    cutoff = week_start().isoformat()
    return [(m.id, count_claims_since(m.id, cutoff)) for m in role.members if not m.bot]


def _pages(count: int) -> int:
    return max(1, -(-count // PAGE_SIZE))


class InactiveView(ui.LayoutView):
    def __init__(self, inactive: list[tuple[int, int]], page: int = 0):
        super().__init__(timeout=PAGE_TIMEOUT)
        self.inactive = inactive
        pages = _pages(len(inactive))
        self.page = min(max(page, 0), pages - 1)
        previous = ui.Button(custom_id="inactive_previous", style=discord.ButtonStyle.secondary, label="Previous",
                             disabled=self.page == 0)
        forward = ui.Button(custom_id="inactive_forward", style=discord.ButtonStyle.secondary, label="Forward",
                            disabled=self.page >= pages - 1)
        previous.callback = self.previous
        forward.callback = self.forward
        start = self.page * PAGE_SIZE
        self.add_item(inactive_container(
            inactive[start:start + PAGE_SIZE], bool(inactive), [ui.ActionRow(previous, forward)]
        ))

    async def _turn(self, interaction: discord.Interaction, page: int):
        await interaction.response.edit_message(
            view=InactiveView(self.inactive, page), attachments=footer_files(), allowed_mentions=NONE
        )

    async def previous(self, interaction: discord.Interaction):
        await self._turn(interaction, self.page - 1)

    async def forward(self, interaction: discord.Interaction):
        await self._turn(interaction, self.page + 1)


class Inactive(commands.GroupCog, group_name="inactive", group_description="Inactivity reports"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="designer", description="See which designers are inactive this week")
    @app_commands.guild_only()
    async def designer(self, interaction: discord.Interaction):
        if not has_role(interaction.user, INACTIVE_REPORT_ROLE_ID):
            return await send_denied(interaction, NO_PERMISSION)
        if interaction.guild.get_role(DESIGNER_ROLE_ID) is None:
            return await interaction.response.send_message(ROLE_MISSING, ephemeral=True)
        await interaction.response.defer()
        counts = designer_counts(interaction.guild)
        inactive = sorted((c for c in counts if c[1] < ACTIVE_ORDERS_PER_WEEK), key=lambda c: c[1])
        await interaction.followup.send(view=InactiveView(inactive), files=footer_files(), allowed_mentions=NONE)


class LeaderboardView(ui.LayoutView):
    def __init__(self, ranked: list[tuple[int, int]], page: int = 0):
        super().__init__(timeout=PAGE_TIMEOUT)
        self.ranked = ranked
        pages = _pages(len(ranked))
        self.page = min(max(page, 0), pages - 1)
        previous = ui.Button(custom_id="quota_leaderboard_previous", style=discord.ButtonStyle.secondary,
                             label="Previous", disabled=self.page == 0)
        counter = ui.Button(custom_id="quota_leaderboard_page", style=discord.ButtonStyle.secondary,
                            label=f"{self.page + 1}/{pages}", disabled=True)
        forward = ui.Button(custom_id="quota_leaderboard_next", style=discord.ButtonStyle.secondary,
                            label="Forward", disabled=self.page >= pages - 1)
        previous.callback = self.previous
        forward.callback = self.forward
        self.add_item(leaderboard_container(
            ranked, self.page, get_quota(), _week_ts(), [ui.ActionRow(previous, counter, forward)]
        ))

    async def _turn(self, interaction: discord.Interaction, page: int):
        await interaction.response.edit_message(
            view=LeaderboardView(self.ranked, page), attachments=footer_files(), allowed_mentions=NONE
        )

    async def previous(self, interaction: discord.Interaction):
        await self._turn(interaction, self.page - 1)

    async def forward(self, interaction: discord.Interaction):
        await self._turn(interaction, self.page + 1)


class QuotaModal(ui.Modal):
    def __init__(self):
        super().__init__(title="Set Weekly Quota")
        quota = get_quota()
        self.quota = ui.TextInput(placeholder="3", max_length=4, required=True, default=str(quota) if quota else None)
        self.add_item(ui.Label(text="Orders required per designer, per week", component=self.quota))

    async def on_submit(self, interaction: discord.Interaction):
        typed = self.quota.value.strip()
        if not typed.isdigit():
            return await interaction.response.send_message(
                view=text_card(f"{CROSS} **{discord.utils.escape_markdown(typed)}** isn't a whole number."), ephemeral=True
            )
        await set_quota(int(typed))
        await interaction.response.send_message(
            view=text_card(f"{DONE} Weekly quota set to **{int(typed)}** order(s) per designer."), ephemeral=True
        )


class QuotaView(ui.LayoutView):
    def __init__(self):
        super().__init__(timeout=PAGE_TIMEOUT)
        leaderboard = ui.Button(custom_id="quota_leaderboard", style=discord.ButtonStyle.secondary, label="Leaderboard")
        progress = ui.Button(custom_id="quota_progress", style=discord.ButtonStyle.secondary, label="My Progress")
        set_quota = ui.Button(custom_id="quota_set", style=discord.ButtonStyle.primary, label="Set Weekly Quota")
        leaderboard.callback = self.leaderboard
        progress.callback = self.progress
        set_quota.callback = self.set_quota
        self.add_item(quota_container(
            get_quota(), _week_ts(), [ui.ActionRow(leaderboard, progress, set_quota)]
        ))

    async def leaderboard(self, interaction: discord.Interaction):
        if interaction.guild.get_role(DESIGNER_ROLE_ID) is None:
            return await interaction.response.send_message(ROLE_MISSING, ephemeral=True)
        await interaction.response.defer(ephemeral=True)
        ranked = sorted(designer_counts(interaction.guild), key=lambda c: c[1], reverse=True)
        await interaction.followup.send(
            view=LeaderboardView(ranked), files=footer_files(), ephemeral=True, allowed_mentions=NONE
        )

    async def progress(self, interaction: discord.Interaction):
        await interaction.response.send_message(
            view=progress_card(claims_this_week(interaction.user.id), get_quota(), _week_ts()),
            files=footer_files(), ephemeral=True,
        )

    async def set_quota(self, interaction: discord.Interaction):
        if not has_role(interaction.user, QUOTA_MANAGE_ROLE_ID):
            return await interaction.response.send_message(view=text_card(NO_PERMISSION), ephemeral=True)
        await interaction.response.send_modal(QuotaModal())


class Design(commands.GroupCog, group_name="design", group_description="Design team"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="quota", description="View and manage the weekly design quota")
    @app_commands.guild_only()
    async def quota(self, interaction: discord.Interaction):
        await interaction.response.send_message(view=QuotaView(), files=footer_files(), ephemeral=True)


class Quota(commands.GroupCog, group_name="quota", group_description="Design quota"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="view", description="See a designer's quota progress")
    @app_commands.guild_only()
    @app_commands.describe(user="Whose progress to look at")
    async def view(self, interaction: discord.Interaction, user: discord.Member):
        await interaction.response.send_message(
            view=progress_card(claims_this_week(user.id), get_quota(), _week_ts(), user.id),
            files=footer_files(), ephemeral=True, allowed_mentions=NONE,
        )


def requests() -> dict:
    return store.data.setdefault("quality_requests", {})


def _can_review(member: discord.Member) -> bool:
    return member.guild_permissions.administrator or any(r.id == QUALITY_CONTROL_ROLE_ID for r in member.roles)


def _can_request(member: discord.Member) -> bool:
    return member.guild_permissions.administrator or any(r.id == QUALITY_REQUEST_ROLE_ID for r in member.roles)


class QualityView(ui.LayoutView):
    def __init__(self, requester_id: int | None = None, verdict: str | None = None):
        super().__init__(timeout=None)
        accept = ui.Button(custom_id="quality_control_accept", style=discord.ButtonStyle.success, label="Accept",
                           emoji=DONE_EMOJI)
        deny = ui.Button(custom_id="quality_control_deny", style=discord.ButtonStyle.danger, label="Deny",
                         emoji=CROSS_EMOJI)
        accept.callback = self.accept
        deny.callback = self.deny
        buttons = ui.ActionRow(accept, deny)
        if requester_id is None:
            self.add_item(buttons)
            return
        for item in quality_items(requester_id, [buttons], verdict):
            self.add_item(item)

    async def accept(self, interaction: discord.Interaction):
        await self._decide(interaction, "accepted")

    async def deny(self, interaction: discord.Interaction):
        await self._decide(interaction, "denied")

    async def _decide(self, interaction: discord.Interaction, status: str):
        if not _can_review(interaction.user):
            return await interaction.response.send_message(view=text_card(NO_PERMISSION), ephemeral=True)
        async with store.lock:
            request = requests().get(str(interaction.message.id))
            decided = request is None or request["status"] != "pending"
            if not decided:
                request["status"], request["reviewer_id"] = status, interaction.user.id
                store.save()
        if decided:
            return await interaction.response.send_message(
                view=text_card(f"{CROSS} This request has already been decided."), ephemeral=True
            )
        mark = f"{DONE} Accepted" if status == "accepted" else f"{CROSS} Denied"
        await interaction.response.edit_message(
            view=QualityView(request["requester_id"], f"{mark} by <@{interaction.user.id}>"),
            allowed_mentions=discord.AllowedMentions.none(),
        )


class Quality(commands.GroupCog, group_name="quality", group_description="Quality control"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    async def cog_load(self):
        self.bot.add_view(QualityView())

    @app_commands.command(name="control", description="Request a quality control review")
    @app_commands.guild_only()
    async def control(self, interaction: discord.Interaction):
        if not _can_request(interaction.user):
            return await send_denied(interaction, NO_PERMISSION)
        channel = interaction.guild.get_channel(QUALITY_CONTROL_CHANNEL_ID)
        if channel is None:
            return await interaction.response.send_message(
                "The quality control channel isn't set up right, tell an admin.", ephemeral=True
            )
        await interaction.response.send_message("Quality control requested.", ephemeral=True)
        requester = interaction.user
        try:
            card = await channel.send(
                view=QualityView(requester.id), allowed_mentions=discord.AllowedMentions(roles=True, users=False)
            )
            async with store.lock:
                requests()[str(card.id)] = {"requester_id": requester.id, "status": "pending"}
                store.save()
            thread = await card.create_thread(name="Quality Control Review")
            await thread.send(requester.mention, allowed_mentions=discord.AllowedMentions(users=[requester]))
        except discord.HTTPException as e:
            print(f"Quality control request from {requester} failed: {e}")
            await interaction.followup.send(f"{CROSS} I couldn't finish setting up your request, tell an admin.", ephemeral=True)


IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp", "image/gif"}


class Free(commands.GroupCog, group_name="free", group_description="Free releases"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="release", description="Send a free release")
    @app_commands.guild_only()
    @app_commands.describe(
        items="Items included, separated by commas",
        preview="A preview image of the release",
        file="The downloadable file",
        ping="Who to ping for this release",
        credit="Who to credit for this release",
    )
    async def release(self, interaction: discord.Interaction, items: str, preview: discord.Attachment,
                      file: discord.Attachment, ping: discord.Member | discord.Role, credit: discord.Member):
        member = interaction.user
        if not (member.guild_permissions.administrator or any(r.id == FREE_RELEASE_ROLE_ID for r in member.roles)):
            return await send_denied(interaction, NO_PERMISSION)
        if (preview.content_type or "").split(";")[0] not in IMAGE_TYPES:
            return await interaction.response.send_message(f"{CROSS} The preview has to be an image.", ephemeral=True)
        await interaction.response.defer(ephemeral=True)

        listed = [item.strip() for item in items.split(",") if item.strip()]
        preview_name, file_name = preview.filename, file.filename
        if preview_name == file_name:
            preview_name = f"preview_{preview_name}"
        files = [
            discord.File(io.BytesIO(await preview.read()), preview_name),
            discord.File(io.BytesIO(await file.read()), file_name),
        ]
        users = [credit] + ([ping] if isinstance(ping, discord.Member) else [])
        try:
            await interaction.channel.send(
                view=release_card(listed, credit.id, ping.mention, preview_name, file_name), files=files,
                allowed_mentions=discord.AllowedMentions(everyone=True, roles=True, users=users),
            )
        except discord.HTTPException as e:
            print(f"Free release failed: {e}")
            return await interaction.followup.send(f"{CROSS} I couldn't post the release: {e}", ephemeral=True)
        await interaction.followup.send("Release posted.", ephemeral=True)


SETTLE_SECONDS = 2


def stickies() -> dict:
    return store.data.setdefault("stickies", {})


async def _delete(channel, message_id: int | None):
    if not message_id:
        return
    try:
        await channel.get_partial_message(message_id).delete()
    except discord.HTTPException:
        pass


class Sticky(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot
        self._locks: dict[int, asyncio.Lock] = {}

    @app_commands.command(name="sticky", description="Stick a message to the bottom of this channel")
    @app_commands.guild_only()
    @app_commands.describe(message="The message to keep at the bottom")
    async def sticky(self, interaction: discord.Interaction, message: app_commands.Range[str, 1, 2000]):
        if not interaction.user.guild_permissions.administrator:
            return await send_denied(interaction, NO_PERMISSION)
        content = message.replace("\\n", "\n")
        await interaction.response.defer(ephemeral=True)
        channel = interaction.channel
        old = stickies().get(str(channel.id))
        if old:
            await _delete(channel, old.get("message_id"))
        sent = await channel.send(content, allowed_mentions=discord.AllowedMentions.none())
        async with store.lock:
            stickies()[str(channel.id)] = {"content": content, "message_id": sent.id}
            store.save()
        await interaction.followup.send(f"{DONE} Sticky message set.", ephemeral=True)

    @app_commands.command(name="unsticky", description="Remove the sticky message from this channel")
    @app_commands.guild_only()
    async def unsticky(self, interaction: discord.Interaction):
        if not interaction.user.guild_permissions.administrator:
            return await send_denied(interaction, NO_PERMISSION)
        sticky = stickies().get(str(interaction.channel.id))
        if sticky is None:
            return await interaction.response.send_message(
                f"{CROSS} There's no sticky message in this channel.", ephemeral=True
            )
        await interaction.response.defer(ephemeral=True)
        async with store.lock:
            stickies().pop(str(interaction.channel.id), None)
            store.save()
        await _delete(interaction.channel, sticky.get("message_id"))
        await interaction.followup.send(f"{DONE} Sticky message removed.", ephemeral=True)

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message):
        if message.author.bot or message.guild is None or str(message.channel.id) not in stickies():
            return
        lock = self._locks.setdefault(message.channel.id, asyncio.Lock())
        if lock.locked():
            return
        async with lock:
            await asyncio.sleep(SETTLE_SECONDS)
            sticky = stickies().get(str(message.channel.id))
            if sticky is None:
                return
            await _delete(message.channel, sticky.get("message_id"))
            try:
                sent = await message.channel.send(sticky["content"], allowed_mentions=discord.AllowedMentions.none())
                new_id = sent.id
            except discord.HTTPException as e:
                print(f"Couldn't repost the sticky in {message.channel.id}: {e}")
                new_id = None
            async with store.lock:
                if str(message.channel.id) in stickies():
                    stickies()[str(message.channel.id)]["message_id"] = new_id
                    store.save()


CACHE_SECONDS = 300


class Group(commands.GroupCog, group_name="group", group_description="The Roblox group"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot
        self._cached: tuple[float, dict] | None = None

    async def _card(self) -> tuple[discord.ui.LayoutView | None, str | None]:
        if self._cached is None or time.time() - self._cached[0] > CACHE_SECONDS:
            try:
                self._cached = (time.time(), await get_group_info(ROBLOX_GROUP_ID))
            except RobloxRateLimited:
                return None, "You are currently being ratelimited."
            except RobloxError as e:
                return None, f"Failed to fetch group info: {e}"
        return group_card(self._cached[1]), None

    @app_commands.command(name="info", description="Show information about the roblox group")
    async def info(self, interaction: discord.Interaction):
        await interaction.response.defer()
        card, error = await self._card()
        if error:
            await interaction.delete_original_response()
            return await interaction.followup.send(error, ephemeral=True)
        await interaction.followup.send(view=card, files=footer_files())

    async def _prefix(self, ctx: commands.Context):
        if ctx.guild is None or ctx.message.content.strip().lower() not in ("-group", "-group info"):
            return
        card, error = await self._card()
        if error:
            return await ctx.reply(error, mention_author=False)
        await ctx.send(view=card, files=footer_files())

    @commands.group(name="group", invoke_without_command=True, case_insensitive=True)
    async def group_prefix(self, ctx: commands.Context):
        await self._prefix(ctx)

    @group_prefix.command(name="info")
    async def group_info_prefix(self, ctx: commands.Context):
        await self._prefix(ctx)


async def setup(bot: commands.Bot):
    await bot.add_cog(Group(bot))
    await bot.add_cog(Quality(bot))
    for cog in (Inactive, Design, Quota):
        await bot.add_cog(cog(bot))
    await bot.add_cog(Free(bot))
    await bot.add_cog(Sticky(bot))
