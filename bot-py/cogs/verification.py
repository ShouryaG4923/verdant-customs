import asyncio
import time

import discord
from discord import ui
from discord.ext import commands

from config import (
    CLIP, CLIP_EMOJI, CROSS, DONE, FOOTER_PATH, INFO, NO_PERMS_PANEL, SUPPORT_CHANNEL_URL, VERIFIED_ROLE_ID,
    VERIFY_BANNER_PATH, VERIFY_EMOJI, VERIFY_LOG_CHANNEL_ID, WAVE,
)
from roblox import DockError, create_session, get_username, lookup_roblox_id, roblox_link, wait_for_session
from storage import store
from utils import footer, send_denied


_member_locks: dict[int, asyncio.Lock] = {}


class VerificationLogView(ui.LayoutView):
    def __init__(self, member: discord.Member, roblox_id: str, username: str | None, verified_at: int):
        super().__init__()
        self.add_item(ui.Container(
            ui.TextDisplay(
                "# Verification Logs\n"
                f"**Discord User:** {member.mention} - {member.name}\n"
                f"**Roblox User:** {roblox_link(roblox_id, username)}\n"
                f"**Verified at:** <t:{verified_at}:F>"
            ),
        ))


async def apply_verification(client: discord.Client, member: discord.Member, roblox_id: str) -> str | None:
    lock = _member_locks.setdefault(member.id, asyncio.Lock())
    async with lock:
        username = await get_username(roblox_id)
        store.roblox_links[str(member.id)] = {"roblox_id": roblox_id, "username": username}
        store.save()
        guild = member.guild
        verified_role = guild.get_role(VERIFIED_ROLE_ID)

        if verified_role is not None and verified_role not in member.roles:
            await member.add_roles(verified_role, reason=f"Verified as Roblox {roblox_id}")

        if username and member.nick != username:
            try:
                await member.edit(nick=username, reason="Nickname set to Roblox username")
            except discord.HTTPException:
                pass

        await _send_log(client, member, roblox_id, username)
        return username


async def _send_log(client: discord.Client, member: discord.Member, roblox_id: str, username: str | None):
    try:
        channel = client.get_channel(VERIFY_LOG_CHANNEL_ID) or await client.fetch_channel(VERIFY_LOG_CHANNEL_ID)
        await channel.send(
            view=VerificationLogView(member, roblox_id, username, int(time.time())),
            allowed_mentions=discord.AllowedMentions.none(),
        )
    except discord.HTTPException as e:
        print(f"Couldn't send verification log for {member} ({member.id}): {e}")


SESSION_LIFETIME = 300


class VerifyPanelView(ui.LayoutView):
    def __init__(self):
        super().__init__(timeout=None)
        verify_btn = ui.Button(
            custom_id="verify:start", style=discord.ButtonStyle.secondary, label="Verify", emoji=CLIP_EMOJI
        )
        verify_btn.callback = self.start

        self.add_item(ui.Container(
            ui.MediaGallery(discord.MediaGalleryItem("attachment://verify_banner.png")),
            ui.Separator(),
            ui.TextDisplay(
                f"{WAVE} Welcome to **Verdant Customs!** You can easily link your Roblox account to your Discord "
                "account using our quick and simple verification process.\n\n"
                f"{INFO} Verification is required, to gain access to the discord server, to get started click "
                "**verify** down below.\n\n"
                f"{CLIP} Our verification system uses Dock Systems, if you encounter any issues please contact "
                f"[support.]({SUPPORT_CHANNEL_URL})\n"
            ),
            ui.Separator(),
            ui.ActionRow(
                verify_btn,
                ui.Button(
                    custom_id="verify:brand", style=discord.ButtonStyle.danger, label="Verdant Customs", disabled=True
                ),
            ),
            footer(),
        ))

    async def start(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True, thinking=True)
        member = interaction.user
        try:
            roblox_id = await lookup_roblox_id(member.id, member.guild.id)
            session = await create_session(member.id, member.guild.id)
        except DockError as e:
            return await interaction.followup.send(f"{CROSS} {e}", ephemeral=True)

        username = await get_username(roblox_id) if roblox_id else None
        prompt = VerifyPromptView(interaction, session, roblox_id, username)
        await interaction.followup.send(view=prompt, ephemeral=True)
        prompt.watch()


class VerifyPromptView(ui.LayoutView):
    def __init__(self, interaction: discord.Interaction, session: dict, roblox_id: str | None, username: str | None):
        super().__init__(timeout=SESSION_LIFETIME)
        self.interaction = interaction
        self.member: discord.Member = interaction.user
        self.session = session
        self.finished = False
        self.watcher: asyncio.Task | None = None

        continue_btn = ui.Button(style=discord.ButtonStyle.success, label="Continue", emoji=VERIFY_EMOJI)
        continue_btn.callback = self.on_continue

        if roblox_id:
            text = (
                f"You **already** have the Roblox account {roblox_link(roblox_id, username)} linked.\n\n"
                "To switch to a different Roblox account, click **Change Account** below.\n\n"
                "To continue using your current account, click **Continue**."
            )
            link_btn = ui.Button(label="Change Account", url=session["verifyUrl"])
        else:
            text = (
                "## Roblox Verification\n"
                f"{CROSS} **No linked Roblox account found.**\n\n"
                "Click **Link your Roblox** below to add an account, then press **Continue**."
            )
            link_btn = ui.Button(label="Link your Roblox", emoji=CLIP_EMOJI, url=session["verifyUrl"])

        self.add_item(ui.Container(ui.TextDisplay(text), ui.Separator(), ui.ActionRow(link_btn, continue_btn)))

    def watch(self):
        self.watcher = asyncio.create_task(self._watch_session())

    async def _watch_session(self):
        loop = asyncio.get_running_loop()
        deadline = loop.time() + SESSION_LIFETIME
        try:
            while not self.finished and loop.time() < deadline:
                state = await wait_for_session(self.session["id"])
                if state["status"] == "completed":
                    roblox_id = (state.get("result") or {}).get("robloxId")
                    if roblox_id:
                        await self.finish(roblox_id)
                    return
                if state["status"] != "pending":
                    return
        except (DockError, KeyError):
            pass

    async def on_continue(self, interaction: discord.Interaction):
        await interaction.response.defer()
        try:
            roblox_id = await lookup_roblox_id(self.member.id, self.member.guild.id)
        except DockError as e:
            return await interaction.followup.send(f"{CROSS} {e}", ephemeral=True)
        if not roblox_id:
            return await interaction.followup.send(
                f"{CROSS} We still can't find a linked Roblox account. Click **Link your Roblox** first.",
                ephemeral=True,
            )
        await self.finish(roblox_id)

    async def finish(self, roblox_id: str):
        if self.finished:
            return
        self.finished = True
        self.stop()
        if self.watcher and self.watcher is not asyncio.current_task():
            self.watcher.cancel()

        try:
            username = await apply_verification(self.interaction.client, self.member, roblox_id)
        except discord.HTTPException:
            await self.interaction.edit_original_response(view=VerifyResultView(
                f"{CROSS} You're linked, but I couldn't give you your roles. Please contact support."
            ))
            return
        await self.interaction.edit_original_response(view=VerifyResultView(
            f"{DONE} You've been verified as {roblox_link(roblox_id, username)}!"
        ))


class VerifyResultView(ui.LayoutView):
    def __init__(self, message: str):
        super().__init__()
        self.add_item(ui.Container(ui.TextDisplay(f"## Roblox Verification\n{message}")))


class Verification(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @commands.command(name="verificationpanel")
    @commands.guild_only()
    async def verificationpanel(self, ctx: commands.Context):
        if not ctx.author.guild_permissions.administrator:
            return await send_denied(ctx, NO_PERMS_PANEL)
        await ctx.channel.send(
            view=VerifyPanelView(),
            files=[discord.File(VERIFY_BANNER_PATH, "verify_banner.png"), discord.File(FOOTER_PATH, "footer.png")],
        )
        try:
            await ctx.message.delete()
        except discord.HTTPException:
            pass

    @commands.Cog.listener()
    async def on_member_join(self, member: discord.Member):
        if member.bot:
            return
        try:
            roblox_id = await lookup_roblox_id(member.id, member.guild.id)
        except DockError as e:
            print(f"Auto-verify lookup failed for {member} ({member.id}): {e}")
            return
        if roblox_id:
            try:
                await apply_verification(self.bot, member, roblox_id)
            except discord.HTTPException as e:
                print(f"Auto-verify failed for {member} ({member.id}): {e}")


async def setup(bot: commands.Bot):
    await bot.add_cog(Verification(bot))
