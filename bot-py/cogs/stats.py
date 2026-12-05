import re

import discord
from discord.ext import commands, tasks

from config import ROBLOX_GROUP_ID, STATS_CHANNELS
from roblox import RobloxError, get_group_funds, get_group_sales_page
from storage import store


MAX_PAGES = 200


def stats() -> dict:
    data = store.data.setdefault("stats", {})
    data.setdefault("reviews", 9)
    return data


def with_number(name: str, value: int) -> str:
    return re.sub(r"\d[\d,.]*", lambda _: f"{value:,}", name, count=1)


class Stats(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    async def cog_load(self):
        self.update.start()

    async def cog_unload(self):
        self.update.cancel()

    async def _sales_count(self) -> int:
        data = stats()
        known, new, cursor = data.get("sales_newest"), 0, ""
        newest = None
        for _ in range(MAX_PAGES):
            page, cursor = await get_group_sales_page(ROBLOX_GROUP_ID, cursor or "")
            if page and newest is None:
                newest = page[0]["idHash"]
            hashes = [s["idHash"] for s in page]
            if known in hashes:
                new += hashes.index(known)
                break
            new += len(hashes)
            if not cursor:
                break
        async with store.lock:
            data["sales"] = (data.get("sales", 0) if known else 0) + new
            if newest:
                data["sales_newest"] = newest
            store.save()
        return data["sales"]

    @tasks.loop(minutes=10)
    async def update(self):
        values: dict[str, int] = {"reviews": stats()["reviews"]}
        guild = next((c.guild for c in map(self.bot.get_channel, STATS_CHANNELS.values()) if c), None)
        if guild:
            values["members"] = guild.member_count
        try:
            values["sales"] = await self._sales_count()
            available, pending = await get_group_funds(ROBLOX_GROUP_ID)
            values["robux"] = available + pending
        except RobloxError as e:
            print(f"Couldn't refresh Roblox statistics: {e}")

        for key, value in values.items():
            channel = self.bot.get_channel(STATS_CHANNELS[key])
            if channel is None:
                continue
            name = with_number(channel.name, value)
            if name != channel.name:
                try:
                    await channel.edit(name=name, reason="Statistics update")
                except discord.HTTPException as e:
                    print(f"Couldn't update the {key} statistics channel: {e}")

    @update.before_loop
    async def _before(self):
        await self.bot.wait_until_ready()


async def setup(bot: commands.Bot):
    await bot.add_cog(Stats(bot))
