import asyncio
import io

import discord
from PIL import Image, ImageOps, UnidentifiedImageError
from discord import app_commands
from discord.ext import commands

from config import CROSS, SERVICES, WATERMARK_PATH
from utils import send_denied


MAX_UPLOAD_BYTES = 9 * 1024 * 1024

_watermark = Image.open(WATERMARK_PATH).convert("RGBA")


def apply_watermark(data: bytes) -> tuple[bytes, str]:
    image = Image.open(io.BytesIO(data))
    image = ImageOps.exif_transpose(image).convert("RGBA")

    overlay = ImageOps.fit(_watermark, image.size, Image.Resampling.LANCZOS)
    image.alpha_composite(overlay)

    out = io.BytesIO()
    image.save(out, "PNG", optimize=True)
    if out.tell() <= MAX_UPLOAD_BYTES:
        return out.getvalue(), "png"

    out = io.BytesIO()
    image.convert("RGB").save(out, "JPEG", quality=92)
    return out.getvalue(), "jpg"


DESIGNER_ROLE_IDS = {s["role"] for s in SERVICES.values()}


class Watermark(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="watermark", description="Watermark an image")
    @app_commands.guild_only()
    @app_commands.describe(image="The image to watermark")
    async def watermark(self, interaction: discord.Interaction, image: discord.Attachment):
        member = interaction.user
        if not (member.guild_permissions.administrator or any(r.id in DESIGNER_ROLE_IDS for r in member.roles)):
            return await send_denied(interaction)
        if not (image.content_type or "").startswith("image/"):
            return await interaction.response.send_message(f"{CROSS} That file isn't an image.", ephemeral=True)

        await interaction.response.defer(thinking=True)
        try:
            data, ext = await asyncio.to_thread(apply_watermark, await image.read())
        except (UnidentifiedImageError, OSError):
            return await interaction.followup.send(f"{CROSS} I couldn't read that image.")

        name = image.filename.rsplit(".", 1)[0]
        await interaction.followup.send(file=discord.File(io.BytesIO(data), f"{name}_watermarked.{ext}"))


async def setup(bot: commands.Bot):
    await bot.add_cog(Watermark(bot))
