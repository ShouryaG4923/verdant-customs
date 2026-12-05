from discord import ui
from discord.ext import commands

from config import CROSS


TAX_PERCENT = 30


def after_tax(amount: int) -> int:
    return amount * (100 - TAX_PERCENT) // 100


def price_to_receive(amount: int) -> int:
    return -(-amount * 100 // (100 - TAX_PERCENT))


class TaxView(ui.LayoutView):
    def __init__(self, amount: int):
        super().__init__()
        received = after_tax(amount)
        self.add_item(ui.Container(
            ui.TextDisplay(
                "## Tax Calculator \n"
                f"- **Input Amount:** {amount}R\n"
                f"- **Tax ({TAX_PERCENT}%):** {amount - received}R\n"
                f"- **Calculated Amount:** {received}R\n\n"
                f"-# To receive exactly {amount}R, the amount must be {price_to_receive(amount)}R."
            ),
        ))


class Tax(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @commands.hybrid_command(name="tax", description="Calculate roblox tax")
    async def tax(self, ctx: commands.Context, amount: commands.Range[int, 1, 1_000_000_000]):
        await ctx.send(view=TaxView(amount))

    @tax.error
    async def tax_error(self, ctx: commands.Context, error: commands.CommandError):
        await ctx.send(f"{CROSS} I could not calculate that amount.", ephemeral=True)
        if not isinstance(error, (commands.UserInputError, commands.HybridCommandError)):
            raise error


async def setup(bot: commands.Bot):
    await bot.add_cog(Tax(bot))
