import time

import discord
from discord import ui
from discord.ext import commands

from config import BOOSTER_ROLE_ID, BOOST_CHANNEL_ID, FOOTER_PATH, NO_PERMS_PANEL
from utils import footer, send_denied


BOOST_MESSAGE_TYPES = {
    discord.MessageType.premium_guild_subscription,
    discord.MessageType.premium_guild_tier_1,
    discord.MessageType.premium_guild_tier_2,
    discord.MessageType.premium_guild_tier_3,
}
DEDUPE_SECONDS = 20


class BoostView(ui.LayoutView):
    def __init__(self, member: discord.Member):
        super().__init__()
        children: list[ui.Item] = [
            ui.TextDisplay(
                "## Server Boost\n"
                f">  {member.mention} thank you for boosting the server, your boosts helps us unlock more perks! "
                f"You have been granted the <@&{BOOSTER_ROLE_ID}> role."
            ),
            ui.Separator(),
        ]
        if FOOTER_PATH.exists():
            children.append(footer())
        self.add_item(ui.Container(*children))


class Boost(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot
        self._thanked: dict[int, float] = {}

    async def thank(self, member: discord.Member, source: str, give_role: bool = True):
        now = time.time()
        if now - self._thanked.get(member.id, 0) < DEDUPE_SECONDS:
            return
        self._thanked[member.id] = now

        role = member.guild.get_role(BOOSTER_ROLE_ID)
        if give_role and role and not role.is_premium_subscriber() and role not in member.roles:
            try:
                await member.add_roles(role, reason="Boosted the server")
            except discord.HTTPException as e:
                print(f"[boost] couldn't give the booster role to {member}: {e}")

        try:
            channel = self.bot.get_channel(BOOST_CHANNEL_ID) or await self.bot.fetch_channel(BOOST_CHANNEL_ID)
            await channel.send(
                view=BoostView(member),
                files=[discord.File(FOOTER_PATH, "footer.png")] if FOOTER_PATH.exists() else [],
                allowed_mentions=discord.AllowedMentions(users=True, roles=False),
            )
            print(f"[boost] thanked {member} ({source})")
        except discord.HTTPException as e:
            print(f"[boost] couldn't send the thank-you for {member} in {BOOST_CHANNEL_ID}: {e}")

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message):
        if message.guild is None or message.type not in BOOST_MESSAGE_TYPES:
            return
        member = message.author if isinstance(message.author, discord.Member) else message.guild.get_member(message.author.id)
        if member:
            await self.thank(member, "boost message")

    @commands.Cog.listener()
    async def on_member_update(self, before: discord.Member, after: discord.Member):
        if before.premium_since is None and after.premium_since is not None:
            await self.thank(after, "member update")

    @commands.command(name="testboost")
    @commands.guild_only()
    async def testboost(self, ctx: commands.Context):
        if not ctx.author.guild_permissions.administrator:
            return await send_denied(ctx, NO_PERMS_PANEL)
        self._thanked.pop(ctx.author.id, None)
        await self.thank(ctx.author, "test", give_role=False)


async def setup(bot: commands.Bot):
    await bot.add_cog(Boost(bot))
