import asyncio
import random
import re
import time

import discord
from discord import app_commands, ui
from discord.ext import commands, tasks
from discord.http import Route

from config import CALENDAR, CHEERS, CROSS, DONE, GIFT_BOX, GIVEAWAY_ROLE_ID, PARTY, PEOPLE, partial_emoji
from storage import store
from utils import send_denied


MEMBER_EMOJI = partial_emoji("PEOPLE")
REDRAW_SECONDS = 3


def giveaways() -> dict:
    return store.data.setdefault("giveaways", {})


class GiveawayView(ui.LayoutView):
    def __init__(self, giveaway: dict | None = None):
        super().__init__(timeout=None)
        ended = bool(giveaway and giveaway["ended"])
        enter = ui.Button(custom_id="giveaway:enter", style=discord.ButtonStyle.primary, label="Enter Giveaway",
                          emoji=partial_emoji("GIFT_BOX"), disabled=ended)
        count = ui.Button(custom_id="giveaway:count", style=discord.ButtonStyle.secondary,
                          label=str(len(giveaway["entrants"])) if giveaway else "0", emoji=MEMBER_EMOJI, disabled=True)
        enter.callback = self.enter
        row = ui.ActionRow(enter, count)
        if giveaway is None:
            self.add_item(row)
            return
        ends = "Ended" if ended else "Ends"
        self.add_item(ui.Container(
            ui.TextDisplay(
                "# Giveaway\n"
                f"{GIFT_BOX} **Prize:** {giveaway['prize']}\n"
                f"{CHEERS} **Winners:** {giveaway['winners']}\n"
                f"{PEOPLE} **Host:** <@{giveaway['host_id']}>\n"
                f"{CALENDAR} **{ends}:** <t:{int(giveaway['end_at'])}:R>"
            ),
            ui.Separator(spacing=discord.SeparatorSpacing.large),
            row,
        ))

    async def enter(self, interaction: discord.Interaction):
        message, user_id = interaction.message, interaction.user.id
        async with store.lock:
            giveaway = giveaways().get(str(message.id))
            if giveaway is None or giveaway["ended"] or giveaway["end_at"] <= time.time():
                state = "ended"
            elif user_id in giveaway["entrants"]:
                state = "already"
            else:
                giveaway["entrants"].append(user_id)
                store.save()
                state = "entered"
        if state == "ended":
            return await interaction.response.send_message(f"{CROSS} This giveaway has ended.", ephemeral=True)
        if state == "already":
            return await interaction.response.send_message(view=LeaveView(message), ephemeral=True)
        await interaction.response.send_message(f"{DONE} You have entered this giveaway.", ephemeral=True)
        schedule_redraw(message)


class LeaveView(ui.LayoutView):
    def __init__(self, message: discord.Message):
        super().__init__(timeout=300)
        self.message = message
        leave = ui.Button(style=discord.ButtonStyle.danger, label="Leave")
        leave.callback = self.leave
        self.add_item(ui.Container(
            ui.TextDisplay("You have already entered this giveaway, are you sure you want to leave?"),
            ui.ActionRow(leave),
        ))

    async def leave(self, interaction: discord.Interaction):
        async with store.lock:
            giveaway = giveaways().get(str(self.message.id))
            if giveaway and not giveaway["ended"] and interaction.user.id in giveaway["entrants"]:
                giveaway["entrants"].remove(interaction.user.id)
                store.save()
        await interaction.response.defer()
        text = f"{DONE} You have left the giveaway."
        try:
            await interaction.client.http.request(
                Route("PATCH", "/webhooks/{webhook_id}/{webhook_token}/messages/@original",
                      webhook_id=interaction.application_id, webhook_token=interaction.token),
                json={"content": text, "components": [], "flags": 0},
            )
        except discord.HTTPException:
            await interaction.delete_original_response()
            await interaction.followup.send(text, ephemeral=True)
        schedule_redraw(self.message)


_redraws: dict[int, asyncio.Task] = {}


def schedule_redraw(message: discord.Message):
    if message.id in _redraws and not _redraws[message.id].done():
        return
    _redraws[message.id] = asyncio.create_task(_redraw(message))


async def _redraw(message: discord.Message):
    await asyncio.sleep(REDRAW_SECONDS)
    giveaway = giveaways().get(str(message.id))
    if not giveaway or giveaway["ended"]:
        return
    try:
        await message.edit(view=GiveawayView(giveaway), allowed_mentions=discord.AllowedMentions.none())
    except discord.HTTPException as e:
        print(f"Couldn't redraw giveaway {message.id}: {e}")


async def _announce(client: discord.Client, message_id: str, giveaway: dict, text: str, redraw: bool):
    try:
        channel = client.get_channel(giveaway["channel_id"]) or await client.fetch_channel(giveaway["channel_id"])
        partial = channel.get_partial_message(int(message_id))
        if redraw:
            try:
                await partial.edit(view=GiveawayView(giveaway), allowed_mentions=discord.AllowedMentions.none())
            except discord.HTTPException:
                pass
        await channel.send(text, reference=partial.to_reference(fail_if_not_exists=False),
                           allowed_mentions=discord.AllowedMentions(users=True))
    except discord.HTTPException as e:
        print(f"Couldn't announce giveaway {message_id}: {e}")


async def end_giveaway(client: discord.Client, message_id: str) -> bool:
    async with store.lock:
        giveaway = giveaways().get(str(message_id))
        if giveaway is None or giveaway["ended"]:
            return False
        giveaway["ended"] = True
        giveaway["end_at"] = min(giveaway["end_at"], time.time())
        count = min(giveaway["winners"], len(giveaway["entrants"]))
        giveaway["winner_ids"] = random.sample(giveaway["entrants"], count)
        store.save()
    winners = giveaway["winner_ids"]
    if winners:
        mentions = ", ".join(f"<@{w}>" for w in winners)
        text = f"{PARTY} Congratulations {mentions}, you won **{giveaway['prize']}**!"
    else:
        text = f"{CROSS} **{giveaway['prize']}** ended with no entries."
    await _announce(client, str(message_id), giveaway, text, redraw=True)
    return True


async def reroll_giveaway(client: discord.Client, message_id: str) -> str:
    async with store.lock:
        giveaway = giveaways().get(str(message_id))
        if giveaway is None:
            return "missing"
        if not giveaway["ended"]:
            return "running"
        if not giveaway["entrants"]:
            return "empty"
        previous = set(giveaway.get("winner_ids", []))
        pool = [u for u in giveaway["entrants"] if u not in previous] or giveaway["entrants"]
        giveaway["winner_ids"] = random.sample(pool, min(giveaway["winners"], len(pool)))
        store.save()
    mentions = ", ".join(f"<@{w}>" for w in giveaway["winner_ids"])
    text = f"{PARTY} Rerolled! Congratulations {mentions}, you won **{giveaway['prize']}**!"
    await _announce(client, str(message_id), giveaway, text, redraw=False)
    return "ok"


UNITS = {"w": 604800, "d": 86400, "h": 3600, "m": 60}
MAX_SECONDS = 60 * 86400


def parse_duration(text: str) -> int | None:
    total = sum(float(amount) * UNITS[unit] for amount, unit in re.findall(r"(\d+(?:\.\d+)?)\s*(w|d|h|m)", text.lower()))
    return int(total) if 60 <= total <= MAX_SECONDS else None


def _allowed(member: discord.Member) -> bool:
    return any(r.id == GIVEAWAY_ROLE_ID for r in member.roles)


class Giveaway(commands.GroupCog, group_name="giveaway", group_description="Giveaways"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    async def cog_load(self):
        self.bot.add_view(GiveawayView())
        self.end_loop.start()

    async def cog_unload(self):
        self.end_loop.cancel()

    @tasks.loop(seconds=15)
    async def end_loop(self):
        now = time.time()
        for message_id, giveaway in list(giveaways().items()):
            if not giveaway["ended"] and giveaway["end_at"] <= now:
                await end_giveaway(self.bot, message_id)

    @end_loop.before_loop
    async def _before(self):
        await self.bot.wait_until_ready()

    @app_commands.command(name="create", description="Create a giveaway")
    @app_commands.guild_only()
    @app_commands.describe(prize="What the winners get", duration="How long it runs, like 30m, 2h or 3d",
                           winners="How many winners (default 1)")
    async def create(self, interaction: discord.Interaction, prize: app_commands.Range[str, 1, 200], duration: str,
                     winners: app_commands.Range[int, 1, 20] = 1):
        if not _allowed(interaction.user):
            return await send_denied(interaction)
        seconds = parse_duration(duration)
        if seconds is None:
            return await interaction.response.send_message(
                f"{CROSS} I couldn't read that duration. Use something like `30m`, `2h` or `3d` (1 minute to 60 days).",
                ephemeral=True,
            )
        giveaway = {
            "channel_id": interaction.channel.id, "prize": prize, "winners": winners, "host_id": interaction.user.id,
            "end_at": time.time() + seconds, "entrants": [], "ended": False,
        }
        message = await interaction.channel.send(view=GiveawayView(giveaway), allowed_mentions=discord.AllowedMentions.none())
        async with store.lock:
            giveaways()[str(message.id)] = giveaway
            store.save()
        await interaction.response.send_message(f"{DONE} Giveaway created.", ephemeral=True)

    @app_commands.command(name="end", description="End a giveaway now and pick the winners")
    @app_commands.guild_only()
    @app_commands.describe(messageid="The giveaway message's ID")
    async def end(self, interaction: discord.Interaction, messageid: str):
        if not _allowed(interaction.user):
            return await send_denied(interaction)
        messageid = messageid.strip()
        giveaway = giveaways().get(messageid)
        if giveaway is None:
            return await interaction.response.send_message(f"{CROSS} I can't find a giveaway with that message ID.", ephemeral=True)
        if giveaway["ended"]:
            return await interaction.response.send_message(f"{CROSS} That giveaway has already ended.", ephemeral=True)
        await interaction.response.defer(ephemeral=True, thinking=True)
        await end_giveaway(self.bot, messageid)
        await interaction.followup.send(f"{DONE} Giveaway ended.", ephemeral=True)

    @app_commands.command(name="reroll", description="Pick new winners for a giveaway that has ended")
    @app_commands.guild_only()
    @app_commands.describe(messageid="The giveaway message's ID")
    async def reroll(self, interaction: discord.Interaction, messageid: str):
        if not _allowed(interaction.user):
            return await send_denied(interaction)
        await interaction.response.defer(ephemeral=True, thinking=True)
        result = await reroll_giveaway(self.bot, messageid.strip())
        text = {
            "ok": f"{DONE} Giveaway rerolled.",
            "missing": f"{CROSS} I can't find a giveaway with that message ID.",
            "running": f"{CROSS} That giveaway is still running. Use `/giveaway end` first.",
            "empty": f"{CROSS} Nobody entered that giveaway, so there's nobody to pick.",
        }[result]
        await interaction.followup.send(text, ephemeral=True)


async def setup(bot: commands.Bot):
    await bot.add_cog(Giveaway(bot))
