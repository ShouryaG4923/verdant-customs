from discord import ui
from discord.ext import commands

from config import CROSS, ROBLOX_GROUP_ID
from roblox import RobloxError, get_group_funds
from utils import send_denied


class FundsView(ui.LayoutView):
    def __init__(self, available: int, pending: int):
        super().__init__()
        self.add_item(ui.Container(
            ui.TextDisplay(
                "# Verdant Customs Funds\n\n"
                f"**Available:** {available:,} R$\n"
                f"**Pending:** {pending:,} R$\n"
                f"**Total:** {available + pending:,} R$"
            ),
        ))


class Funds(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @commands.hybrid_command(name="funds", description="View the funds in the roblox group")
    @commands.guild_only()
    async def funds(self, ctx: commands.Context):
        if not ctx.author.guild_permissions.administrator:
            return await send_denied(ctx)
        await ctx.defer()
        try:
            available, pending = await get_group_funds(ROBLOX_GROUP_ID)
        except RobloxError as e:
            print(f"Couldn't fetch group funds: {e}")
            return await ctx.send(f"{CROSS} I could not fetch the group funds.")
        await ctx.send(view=FundsView(available, pending))


async def setup(bot: commands.Bot):
    await bot.add_cog(Funds(bot))
