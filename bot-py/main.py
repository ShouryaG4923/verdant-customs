import discord
from discord.ext import commands

from cogs import (
    boost, command_log, dashboard, funds, giveaway, jsonv2, marketplace, orders, packages, payments, portfolio,
    reviews, sales, say, showcase, staff, stats, tax, verification, watermark, welcome,
)
from cogs.dashboard import ApplicationLogView, CareersView, DashboardView, SupportTicketView
from cogs.orders import CompletedView, PanelView, TicketView
from cogs.verification import VerifyPanelView
from config import BOT_TOKEN, PREFIX

COGS = [
    orders, reviews, watermark, showcase, welcome, tax, verification, dashboard, command_log, funds, portfolio,
    boost, sales, say, packages, marketplace, giveaway, stats, payments, staff, jsonv2,
]

intents = discord.Intents.default()
intents.message_content = True
intents.members = True


class VerdantBot(commands.Bot):
    async def setup_hook(self):
        self.add_view(PanelView())
        self.add_view(TicketView())
        self.add_view(CompletedView())
        self.add_view(VerifyPanelView())
        self.add_view(DashboardView())
        self.add_view(CareersView())
        self.add_view(SupportTicketView())
        self.add_view(ApplicationLogView())
        for cog in COGS:
            await cog.setup(self)
        await self.tree.sync()

    async def on_ready(self):
        print(f"Logged in as {self.user} ({self.user.id})")


bot = VerdantBot(command_prefix=PREFIX, intents=intents, help_command=None, case_insensitive=True)

if __name__ == "__main__":
    bot.run(BOT_TOKEN)
