import asyncio
from urllib.parse import urlparse

import aiohttp
import discord
from discord import ui
from discord.ext import commands

from config import ASSETS_DIR, BANNER_PATH, DASHBOARD_BANNER_PATH, FOOTER_PATH, NO_PERMS, SERVICES
from storage import store


def banner_files() -> list[discord.File]:
    return [discord.File(BANNER_PATH, "banner.png"), discord.File(FOOTER_PATH, "footer.png")]


def asset_files(banner_name: str) -> list[discord.File]:
    return [discord.File(ASSETS_DIR / banner_name, banner_name), discord.File(FOOTER_PATH, "footer.png")]


def asset_banner(banner_name: str) -> ui.MediaGallery:
    return ui.MediaGallery(discord.MediaGalleryItem(f"attachment://{banner_name}"))


def dashboard_files() -> list[discord.File]:
    return asset_files(DASHBOARD_BANNER_PATH.name)


def dashboard_banner() -> ui.MediaGallery:
    return asset_banner(DASHBOARD_BANNER_PATH.name)


def banner() -> ui.MediaGallery:
    return ui.MediaGallery(discord.MediaGalleryItem("attachment://banner.png"))


def footer() -> ui.MediaGallery:
    return ui.MediaGallery(discord.MediaGalleryItem("attachment://footer.png"))


def big_separator() -> ui.Separator:
    return ui.Separator(visible=True, spacing=discord.SeparatorSpacing.large)


async def send_denied(target: commands.Context | discord.Interaction, message: str = NO_PERMS):
    if isinstance(target, discord.Interaction):
        target.extras["denied"] = True
        await target.response.send_message(message, ephemeral=True)
    else:
        target.denied = True
        await target.send(message)


def is_staff_for(member: discord.Member, service_key: str) -> bool:
    role_id = SERVICES[service_key]["role"]
    return any(r.id == role_id for r in member.roles)


def ticket_channel_name(ticket: dict) -> str:
    slug = SERVICES[ticket["service"]]["slug"]
    if ticket.get("claimer_id"):
        return f"🟢-{slug}-{ticket['claimer_name']}"
    return f"🔴-{slug}-{ticket['opener_name']}"


rename_locks: dict[int, asyncio.Lock] = {}


async def rename_channel(channel: discord.TextChannel, name: str):
    lock = rename_locks.setdefault(channel.id, asyncio.Lock())
    async with lock:
        await channel.edit(name=name)


async def sync_channel_name(channel: discord.TextChannel):
    lock = rename_locks.setdefault(channel.id, asyncio.Lock())
    async with lock:
        ticket = store.get_ticket(channel.id)
        if ticket is None:
            return
        wanted = ticket_channel_name(ticket)
        if channel.name != wanted:
            try:
                await channel.edit(name=wanted)
            except discord.HTTPException:
                pass


def footer_files() -> list[discord.File]:
    return [discord.File(FOOTER_PATH, "footer.png")] if FOOTER_PATH.exists() else []


def footer_items() -> list[ui.Item]:
    if not FOOTER_PATH.exists():
        return []
    return [ui.MediaGallery(discord.MediaGalleryItem("attachment://footer.png"))]


def card(*children: ui.Item) -> ui.LayoutView:
    view = ui.LayoutView()
    view.add_item(ui.Container(*children))
    return view


def text_card(text: str) -> ui.LayoutView:
    return card(ui.TextDisplay(text))


async def download(url: str) -> bytes | None:
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=60)) as session:
            async with session.get(url) as resp:
                return await resp.read() if resp.status == 200 else None
    except (aiohttp.ClientError, TimeoutError):
        return None


async def card_media(message: discord.Message) -> dict[str, str]:
    try:
        raw = await message._state.http.get_message(message.channel.id, message.id)
    except discord.HTTPException:
        return {}
    found: dict[str, str] = {}

    def walk(component: dict):
        for holder in [component, component.get("accessory") or {}, *component.get("items", [])]:
            url = ((holder.get("media") or holder.get("file") or {}).get("url") or "")
            if url.startswith("http"):
                found[urlparse(url).path.rsplit("/", 1)[-1]] = url
        for child in component.get("components", []):
            walk(child)
        if component.get("accessory"):
            walk(component["accessory"])

    for component in raw.get("components", []):
        walk(component)
    return found
