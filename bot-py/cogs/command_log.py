import discord
from discord import app_commands, ui
from discord.ext import commands

from config import CMD, COMMAND_LOG_CHANNEL_ID, INFO, MEMBER, PIN


class CommandLogView(ui.LayoutView):
    def __init__(self, user: discord.abc.User, command: str, channel, status: str, source: str):
        super().__init__()
        where = channel.mention if isinstance(channel, discord.abc.GuildChannel | discord.Thread) else "DMs"
        self.add_item(ui.Container(
            ui.Section(
                ui.TextDisplay(
                    f"{CMD} **Command Used**\n"
                    f"> {MEMBER} **User:** {user.mention} \n"
                    f"> {CMD} **Command:** `{command}`\n"
                    f"> {PIN} **Channel:** {where}\n"
                    f"> {INFO} **Status:** {status}"
                ),
                accessory=ui.Button(label=source, disabled=True),
            ),
        ))


def _was_denied(ctx: commands.Context) -> bool:
    return getattr(ctx, "denied", False) or bool(ctx.interaction and ctx.interaction.extras.get("denied"))


class CommandLog(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot
        self._default_tree_error = None

    async def cog_load(self):
        self._default_tree_error = self.bot.tree.on_error
        self.bot.tree.on_error = self._on_tree_error

    async def cog_unload(self):
        self.bot.tree.on_error = self._default_tree_error

    async def _log(self, user, command: str, channel, status: str, source: str):
        try:
            log_channel = self.bot.get_channel(COMMAND_LOG_CHANNEL_ID) or await self.bot.fetch_channel(
                COMMAND_LOG_CHANNEL_ID
            )
            await log_channel.send(
                view=CommandLogView(user, command, channel, status, source),
                allowed_mentions=discord.AllowedMentions.none(),
            )
        except discord.HTTPException as e:
            print(f"Couldn't log command {command}: {e}")

    @staticmethod
    def _ctx_details(ctx: commands.Context) -> tuple[str, str]:
        if ctx.interaction:
            return f"/{ctx.command.qualified_name}", "Slash"
        return f"{ctx.clean_prefix}{ctx.command.qualified_name}", "Prefix"

    @commands.Cog.listener()
    async def on_command_completion(self, ctx: commands.Context):
        command, source = self._ctx_details(ctx)
        await self._log(ctx.author, command, ctx.channel, "Denied" if _was_denied(ctx) else "Accepted", source)

    @commands.Cog.listener()
    async def on_command_error(self, ctx: commands.Context, error: commands.CommandError):
        if isinstance(error, commands.CommandNotFound) or ctx.command is None:
            return
        command, source = self._ctx_details(ctx)
        status = "Denied" if isinstance(error, commands.CheckFailure) or _was_denied(ctx) else "Failed"
        await self._log(ctx.author, command, ctx.channel, status, source)

    @commands.Cog.listener()
    async def on_app_command_completion(self, interaction: discord.Interaction, command):
        if isinstance(command, commands.hybrid.HybridAppCommand):
            return
        status = "Denied" if interaction.extras.get("denied") else "Accepted"
        await self._log(interaction.user, f"/{command.qualified_name}", interaction.channel, status, "Slash")

    async def _on_tree_error(self, interaction: discord.Interaction, error: app_commands.AppCommandError):
        command = interaction.command
        if command is not None and not isinstance(command, commands.hybrid.HybridAppCommand):
            status = "Denied" if isinstance(error, app_commands.CheckFailure) else "Failed"
            await self._log(interaction.user, f"/{command.qualified_name}", interaction.channel, status, "Slash")
        await self._default_tree_error(interaction, error)


async def setup(bot: commands.Bot):
    await bot.add_cog(CommandLog(bot))
