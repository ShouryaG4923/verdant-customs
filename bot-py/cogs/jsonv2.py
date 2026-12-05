import json

import discord
from discord import app_commands
from discord.ext import commands
from discord.http import Route

from config import CROSS, DONE, JSONV2_ROLE_ID
from utils import send_denied


COMPONENTS_V2 = 32768
BUILDER_KEYS = {"flow", "flows"}
LINK_BUTTON = 5


def clean(component):
    if isinstance(component, list):
        return [clean(c) for c in component]
    if not isinstance(component, dict):
        return component
    cleaned = {k: clean(v) for k, v in component.items() if k not in BUILDER_KEYS}
    if cleaned.get("type") == 2 and cleaned.get("style") == LINK_BUTTON:
        cleaned.pop("custom_id", None)
    return cleaned


def parse(text: str) -> list:
    data = json.loads(text)
    components = data.get("components") if isinstance(data, dict) else data
    if not isinstance(components, list) or not components:
        raise ValueError("there's no `components` list in it")
    return clean(components)


class JsonV2(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="jsonv2", description="Send an embed")
    @app_commands.guild_only()
    @app_commands.describe(json_code="The JSON of the embed", file="Or a .json file, for embeds too long to paste")
    @app_commands.rename(json_code="json")
    async def jsonv2(self, interaction: discord.Interaction, json_code: str | None = None,
                     file: discord.Attachment | None = None):
        member = interaction.user
        if not any(r.id == JSONV2_ROLE_ID for r in member.roles):
            return await send_denied(interaction)
        if json_code is None and file is None:
            return await interaction.response.send_message(
                f"{CROSS} Paste the JSON, or attach it as a .json file.", ephemeral=True
            )
        await interaction.response.defer(ephemeral=True)
        try:
            text = json_code if json_code is not None else (await file.read()).decode("utf-8-sig")
            components = parse(text)
        except (ValueError, UnicodeDecodeError) as e:
            return await interaction.followup.send(f"{CROSS} That isn't valid JSON for an embed: {e}", ephemeral=True)

        try:
            await self.bot.http.request(
                Route("POST", "/channels/{channel_id}/messages", channel_id=interaction.channel.id),
                json={
                    "flags": COMPONENTS_V2,
                    "components": components,
                    "allowed_mentions": {"parse": ["everyone", "roles", "users"]},
                },
            )
        except discord.HTTPException as e:
            return await interaction.followup.send(f"{CROSS} Discord rejected that embed:\n```{str(e)[:1500]}```", ephemeral=True)
        await interaction.followup.send(f"{DONE} Embed sent.", ephemeral=True)


async def setup(bot: commands.Bot):
    await bot.add_cog(JsonV2(bot))
