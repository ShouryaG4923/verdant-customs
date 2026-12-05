import discord
from discord import app_commands
from discord.ext import commands

from config import CROSS, DONE, SAY_ROLE_ID
from utils import send_denied


class Say(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="say", description="Send a message using the bot")
    @app_commands.guild_only()
    @app_commands.describe(message="What the bot should say")
    async def say(self, interaction: discord.Interaction, message: app_commands.Range[str, 1, 2000]):
        if not any(r.id == SAY_ROLE_ID for r in interaction.user.roles):
            return await send_denied(interaction)
        try:
            await interaction.channel.send(
                message, allowed_mentions=discord.AllowedMentions(everyone=False, roles=False, users=True)
            )
        except discord.HTTPException:
            return await interaction.response.send_message(f"{CROSS} I can't send messages here.", ephemeral=True)
        await interaction.response.send_message(f"{DONE} Message sent.", ephemeral=True)


async def setup(bot: commands.Bot):
    await bot.add_cog(Say(bot))
