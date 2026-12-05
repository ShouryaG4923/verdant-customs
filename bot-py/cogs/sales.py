from datetime import datetime

import discord
from discord import ui
from discord.ext import commands, tasks

from cogs.tax import price_to_receive
from config import ROBLOX_GROUP_ID, SALES_CHANNEL_ID
from roblox import RobloxError, get_group_sales, get_headshot_url, get_item_price, item_url, profile_url
from storage import store


SEEN_LIMIT = 500


class SaleView(ui.LayoutView):
    def __init__(self, sale: dict, price: int, headshot: str | None):
        super().__init__()
        buyer, item = sale["agent"], sale["details"]
        received = sale["currency"]["amount"]
        created = int(datetime.fromisoformat(sale["created"].replace("Z", "+00:00")).timestamp())
        text = ui.TextDisplay(
            f"**Purchasing User:** [{buyer['name']}]({profile_url(buyer['id'])})\n"
            f"**Purchased:** [{item['name']}]({item_url(item)})\n"
            f"**Amount:** R${price:,}\n"
            f"**Amount After Tax:** R${received:,}\n"
            f"**Date Purchased:** <t:{created}:R>"
        )
        if headshot:
            self.add_item(ui.Container(ui.Section(text, accessory=ui.Thumbnail(headshot))))
        else:
            self.add_item(ui.Container(text))


class Sales(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    async def cog_load(self):
        self.check_sales.start()

    async def cog_unload(self):
        self.check_sales.cancel()

    @tasks.loop(seconds=60)
    async def check_sales(self):
        try:
            sales = await get_group_sales(ROBLOX_GROUP_ID)
        except RobloxError as e:
            print(f"Couldn't check group sales: {e}")
            return

        channel = self.bot.get_channel(SALES_CHANNEL_ID)
        if "seen_sales" not in store.data:
            store.data["seen_sales"] = [s["idHash"] for s in sales]
            store.save()
            if sales:
                await self._post(channel, sales[0])
            return

        seen = store.data["seen_sales"]
        new = [s for s in sales if s["idHash"] not in seen]
        if not new:
            return
        for sale in reversed(new):
            await self._post(channel, sale)
            seen.append(sale["idHash"])

        del seen[:-SEEN_LIMIT]
        store.save()

    @staticmethod
    async def _post(channel, sale: dict):
        if channel is None:
            return
        price = await get_item_price(sale["details"])
        if price is None:
            price = price_to_receive(sale["currency"]["amount"])
        headshot = await get_headshot_url(sale["agent"]["id"])
        try:
            await channel.send(view=SaleView(sale, price, headshot))
        except discord.HTTPException as e:
            print(f"Couldn't post sale {sale['idHash']}: {e}")

    @check_sales.before_loop
    async def before_check(self):
        await self.bot.wait_until_ready()


async def setup(bot: commands.Bot):
    await bot.add_cog(Sales(bot))
