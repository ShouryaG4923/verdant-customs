import discord
from discord import app_commands, ui
from discord.ext import commands

from config import ARROW, CROSS, DONEE, NO_PERMS, PORTFOLIO_BANNER_PATH, PORTFOLIO_FORUM_ID, PORTFOLIO_SPECIALTIES
from utils import send_denied


class SpecialtySelect(ui.Select):
    def __init__(self):
        super().__init__(
            placeholder="Select their specialties",
            min_values=1,
            max_values=len(PORTFOLIO_SPECIALTIES),
            options=[discord.SelectOption(label=name) for name in PORTFOLIO_SPECIALTIES],
        )

    async def callback(self, interaction: discord.Interaction):
        await self.view.create_portfolio(interaction, self.values)


class SpecialtyPickerView(ui.LayoutView):
    def __init__(self, author_id: int, designer: discord.Member):
        super().__init__(timeout=300)
        self.author_id = author_id
        self.designer = designer
        self.add_item(ui.Container(
            ui.TextDisplay(f"Choose {designer.mention}'s specialties to create their portfolio."),
            ui.ActionRow(SpecialtySelect()),
        ))

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        if interaction.user.id != self.author_id:
            await interaction.response.send_message(NO_PERMS, ephemeral=True)
            return False
        return True

    async def create_portfolio(self, interaction: discord.Interaction, specialties: list[str]):
        forum = interaction.guild.get_channel(PORTFOLIO_FORUM_ID)
        if not isinstance(forum, discord.ForumChannel):
            return await interaction.response.send_message(f"{CROSS} The portfolio forum couldn't be found.", ephemeral=True)
        await interaction.response.defer()

        wanted = {s.lower() for s in specialties}
        tags = [t for t in forum.available_tags if t.name.lower() in wanted][:5]
        try:
            created = await forum.create_thread(
                name=f"{self.designer.name} Portfolio",
                file=discord.File(PORTFOLIO_BANNER_PATH, "portfolio.png"),
                applied_tags=tags,
                reason=f"Portfolio created by {interaction.user}",
            )
        except discord.HTTPException as e:
            print(f"Couldn't create portfolio thread for {self.designer}: {e}")
            return await interaction.followup.send(f"{CROSS} I couldn't create the portfolio thread.", ephemeral=True)

        self.stop()
        await interaction.edit_original_response(
            view=PortfolioCreatedView(self.designer, specialties, created.thread),
            allowed_mentions=discord.AllowedMentions.none(),
        )


class PortfolioCreatedView(ui.LayoutView):
    def __init__(self, designer: discord.Member, specialties: list[str], thread: discord.Thread):
        super().__init__()
        self.add_item(ui.Container(
            ui.TextDisplay(
                f"{DONEE} Portfolio initialized for {designer.mention}!\n"
                f"{ARROW} **Specialties:** {', '.join(specialties)}\n"
                f"{ARROW} **Forum Thread:** {thread.mention}"
            ),
        ))


class Portfolio(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="portfolio", description="Create a portfolio for a user")
    @app_commands.guild_only()
    @app_commands.describe(user="The designer to create a portfolio for")
    async def portfolio(self, interaction: discord.Interaction, user: discord.Member):
        if not interaction.user.guild_permissions.administrator:
            return await send_denied(interaction)
        await interaction.response.send_message(
            view=SpecialtyPickerView(interaction.user.id, user), allowed_mentions=discord.AllowedMentions.none()
        )


async def setup(bot: commands.Bot):
    await bot.add_cog(Portfolio(bot))
