import asyncio
import io
import math

import discord
from PIL import Image, ImageChops
from discord import app_commands
from discord.ext import commands

from config import ASSETS_DIR


CARD_PATH = ASSETS_DIR / "showcase_card.png"

TEMPLATE_SIZE = (585, 559)

SKIN = (208, 154, 120, 255)

RENDER_SCALE = 12

BLACK_CUTOFF = 24

CROPS = {
    "torso_right": (164, 73, 228, 201),
    "torso_front": (230, 73, 358, 201),
    "torso_left": (360, 73, 424, 201),
    "torso_back": (426, 73, 554, 201),
    "right_outer": (18, 354, 82, 482),
    "right_back": (84, 354, 148, 482),
    "right_inner": (150, 354, 214, 482),
    "right_front": (216, 354, 280, 482),
    "left_front": (307, 354, 371, 482),
    "left_outer": (373, 354, 437, 482),
    "left_back": (439, 354, 503, 482),
    "left_inner": (505, 354, 569, 482),
}

FIGURES = [
    {
        "front": {
            "sleeve_left": (63, 65, 121, 176),
            "torso": (121, 65, 232, 176),
            "sleeve_right": (232, 65, 289, 176),
            "lower_left": (60, 184, 114, 295),
            "pants": (121, 176, 232, 291),
            "lower_right": (239, 183, 293, 294),
        },
        "back": {
            "sleeve_left": (77, 347, 120, 458),
            "torso": (120, 347, 231, 458),
            "sleeve_right": (231, 347, 288, 458),
            "pants": (120, 458, 231, 573),
        },
    },
    {
        "front": {
            "sleeve_left": (312, 65, 370, 176),
            "torso": (370, 65, 481, 176),
            "sleeve_right": (481, 65, 538, 176),
            "lower_left": (308, 184, 363, 295),
            "pants": (370, 176, 481, 291),
            "lower_right": (487, 183, 542, 294),
        },
        "back": {
            "sleeve_left": (311, 347, 369, 458),
            "torso": (369, 347, 480, 458),
            "sleeve_right": (480, 347, 537, 458),
            "pants": (369, 458, 480, 573),
        },
    },
    {
        "front": {
            "sleeve_left": (561, 65, 619, 176),
            "torso": (619, 65, 730, 176),
            "sleeve_right": (730, 65, 787, 176),
            "lower_left": (557, 184, 612, 295),
            "pants": (619, 176, 730, 291),
            "lower_right": (736, 183, 791, 294),
        },
        "back": {
            "sleeve_left": (560, 347, 618, 458),
            "torso": (618, 347, 729, 458),
            "sleeve_right": (729, 347, 786, 458),
            "pants": (618, 458, 729, 573),
        },
    },
]

SHIRT_SLOTS = {
    "front": {
        "sleeve_left": "right_front",
        "torso": "torso_front",
        "sleeve_right": "left_front",
        "lower_left": "right_inner",
        "lower_right": "left_outer",
    },
    "back": {
        "sleeve_left": "left_back",
        "torso": "torso_back",
        "sleeve_right": "right_back",
    },
}
PANTS_LEGS = {
    "front": ("right_front", "left_front"),
    "back": ("left_back", "right_back"),
}

SLEEVE_SLOTS = {"sleeve_left", "sleeve_right", "lower_left", "lower_right"}


class ShowcaseError(Exception):
    pass


def _open_template(data: bytes, label: str) -> Image.Image:
    try:
        image = Image.open(io.BytesIO(data))
        image.load()
    except Exception as e:
        raise ShowcaseError(f"`{label}` couldn't be read as an image.") from e
    if image.size != TEMPLATE_SIZE:
        raise ShowcaseError(f"`{label}` must be {TEMPLATE_SIZE[0]}x{TEMPLATE_SIZE[1]}.")
    return image.convert("RGBA")


def _face(template: Image.Image, name: str) -> Image.Image:
    x0, y0, x1, y1 = CROPS[name]
    return template.crop((x0 + 1, y0 + 1, x1 - 1, y1 - 1))


def _legs(template: Image.Image, view: str) -> Image.Image:
    left_name, right_name = PANTS_LEGS[view]
    left, right = _face(template, left_name), _face(template, right_name)
    legs = Image.new("RGBA", (left.width + right.width, max(left.height, right.height)))
    legs.paste(left, (0, 0))
    legs.paste(right, (left.width, 0))
    return legs


def _hide_black(piece: Image.Image) -> Image.Image:
    r, g, b, a = piece.split()
    r, g, b = (c.point(lambda v: 255 if v < BLACK_CUTOFF else 0) for c in (r, g, b))
    dark = ImageChops.multiply(ImageChops.multiply(r, g), b)
    piece = piece.copy()
    piece.putalpha(ImageChops.subtract(a, dark))
    return piece


def _fit(piece: Image.Image, size: tuple[int, int], anchor: str) -> Image.Image:
    width, height = size
    factor = max(width / piece.width, height / piece.height)
    scaled_size = (max(width, math.ceil(piece.width * factor)), max(height, math.ceil(piece.height * factor)))
    resample = Image.Resampling.NEAREST if factor >= 1 else Image.Resampling.LANCZOS
    scaled = piece.resize(scaled_size, resample)

    overflow_x = scaled.width - width
    if anchor == "right":
        left = overflow_x
    elif anchor == "left":
        left = 0
    else:
        left = overflow_x // 2
    top = (scaled.height - height) // 2
    return scaled.crop((left, top, left + width, top + height))


def _draw(card: Image.Image, box: tuple[int, int, int, int], piece: Image.Image, anchor: str):
    x0, y0, x1, y1 = (v * RENDER_SCALE for v in box)
    size = (x1 - x0, y1 - y0)
    panel = Image.new("RGBA", size, SKIN)
    panel.alpha_composite(_fit(piece, size, anchor))
    card.paste(panel, (x0, y0))


def build_showcase(shirts: list[bytes | None], pants: list[bytes | None]) -> bytes:
    card = Image.open(CARD_PATH).convert("RGBA")
    card = card.resize((card.width * RENDER_SCALE, card.height * RENDER_SCALE), Image.Resampling.LANCZOS)

    for column, figure in enumerate(FIGURES):
        shirt_data = shirts[column] if column < len(shirts) else None
        pants_data = pants[column] if column < len(pants) else None
        shirt = _open_template(shirt_data, f"shirt{column + 1}") if shirt_data else None
        pant = _open_template(pants_data, f"pants{column + 1}") if pants_data else None

        for view, boxes in figure.items():
            if shirt:
                for slot, face in SHIRT_SLOTS[view].items():
                    piece = _face(shirt, face)
                    if slot in SLEEVE_SLOTS:
                        piece = _hide_black(piece)
                    anchor = "right" if slot.endswith("_left") else "left" if slot.endswith("_right") else "center"
                    _draw(card, boxes[slot], piece, anchor)
            if pant:
                _draw(card, boxes["pants"], _legs(pant, view), "center")

    out = io.BytesIO()
    card.save(out, "PNG")
    return out.getvalue()


ALLOWED_TYPES = {"image/png", "image/jpeg", "image/webp"}


class Showcase(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="showcase", description="Showcase your work")
    @app_commands.describe(
        shirt1="Shirt template for the first outfit",
        shirt2="Shirt template for the second outfit",
        shirt3="Shirt template for the third outfit",
        pants1="Pants template for the first outfit",
        pants2="Pants template for the second outfit",
        pants3="Pants template for the third outfit",
    )
    async def showcase(
        self,
        interaction: discord.Interaction,
        shirt1: discord.Attachment | None = None,
        shirt2: discord.Attachment | None = None,
        shirt3: discord.Attachment | None = None,
        pants1: discord.Attachment | None = None,
        pants2: discord.Attachment | None = None,
        pants3: discord.Attachment | None = None,
    ):
        uploads = {
            "shirt1": shirt1, "shirt2": shirt2, "shirt3": shirt3,
            "pants1": pants1, "pants2": pants2, "pants3": pants3,
        }
        attached = {name: a for name, a in uploads.items() if a is not None}
        if not attached:
            return await interaction.response.send_message(
                "Attach at least one shirt or pants template.", ephemeral=True
            )

        for name, attachment in attached.items():
            content_type = (attachment.content_type or "").split(";")[0]
            if content_type not in ALLOWED_TYPES:
                return await interaction.response.send_message(
                    f"`{name}` must be a PNG, JPEG or WebP image.", ephemeral=True
                )
            if (attachment.width, attachment.height) != TEMPLATE_SIZE:
                return await interaction.response.send_message(
                    f"`{name}` must be {TEMPLATE_SIZE[0]}x{TEMPLATE_SIZE[1]} (the classic clothing template size), "
                    f"but it's {attachment.width}x{attachment.height}.",
                    ephemeral=True,
                )

        await interaction.response.defer(thinking=True)
        data = {name: await a.read() for name, a in attached.items()}
        shirts = [data.get(f"shirt{i}") for i in (1, 2, 3)]
        pants = [data.get(f"pants{i}") for i in (1, 2, 3)]

        try:
            png = await asyncio.to_thread(build_showcase, shirts, pants)
        except ShowcaseError as e:
            await self._private_error(interaction, str(e))
            return
        except FileNotFoundError:
            await self._private_error(interaction, "The showcase card image is missing, tell a staff member.")
            return
        except Exception:
            await self._private_error(interaction, "Sorry, something went wrong building your showcase.")
            raise

        await interaction.followup.send(file=discord.File(io.BytesIO(png), "showcase.png"))

    @staticmethod
    async def _private_error(interaction: discord.Interaction, message: str):
        try:
            await interaction.delete_original_response()
        except discord.HTTPException:
            pass
        await interaction.followup.send(message, ephemeral=True)


async def setup(bot: commands.Bot):
    await bot.add_cog(Showcase(bot))
