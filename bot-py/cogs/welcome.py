import discord
from discord import ui
from discord.ext import commands

from config import (
    COMMUNITY_ROLE_ID, DASHBOARD_CHANNEL_URL, DASHBOARD_EMOJI, NO_PERMS_PANEL, PPL_EMOJI,
    SERVICES_CHANNEL_URL, UNVERIFIED_ROLE_ID, WAVE, WELCOME_CHANNEL_ID,
)
from utils import send_denied


class WelcomeView(ui.LayoutView):
    def __init__(self, member: discord.Member):
        super().__init__(timeout=None)
        self.add_item(ui.Container(
            ui.TextDisplay(
                f"{WAVE} `-` {member.mention} welcome to **Verdant Customs!** We are glad to have you here and we "
                "hope you enjoy your time within the server. \n"
                f"-# Don't forget to check out our [services.]({SERVICES_CHANNEL_URL})"
            ),
            ui.Separator(),
            ui.ActionRow(
                ui.Button(label=str(member.guild.member_count), emoji=PPL_EMOJI, disabled=True),
                ui.Button(label="Dashboard", emoji=DASHBOARD_EMOJI, url=DASHBOARD_CHANNEL_URL),
            ),
        ))


class Welcome(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    async def send_welcome(self, member: discord.Member):
        channel = self.bot.get_channel(WELCOME_CHANNEL_ID)
        if channel is None:
            return
        await channel.send(view=WelcomeView(member))

    async def apply_join_roles(self, member: discord.Member):
        """New members start on Unverified and also get Community Member."""
        guild = member.guild
        unverified = guild.get_role(UNVERIFIED_ROLE_ID) if UNVERIFIED_ROLE_ID else None
        community = guild.get_role(COMMUNITY_ROLE_ID) if COMMUNITY_ROLE_ID else None

        is_unverified = unverified is not None and unverified in member.roles
        if unverified is not None and not is_unverified:
            try:
                await member.add_roles(unverified, reason="Automatic join role")
                is_unverified = True
            except discord.HTTPException:
                pass

        if community is not None and is_unverified and community not in member.roles:
            try:
                await member.add_roles(community, reason="Community Member for joining")
            except discord.HTTPException:
                pass

    @commands.Cog.listener()
    async def on_member_join(self, member: discord.Member):
        if member.bot:
            return
        await self.apply_join_roles(member)
        await self.send_welcome(member)

    @commands.command(name="testwelcome")
    @commands.guild_only()
    async def testwelcome(self, ctx: commands.Context):
        if not ctx.author.guild_permissions.administrator:
            return await send_denied(ctx, NO_PERMS_PANEL)
        await self.send_welcome(ctx.author)


async def setup(bot: commands.Bot):
    await bot.add_cog(Welcome(bot))
