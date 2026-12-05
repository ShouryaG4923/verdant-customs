import discord
from discord import app_commands, ui
from discord.ext import commands

from config import (
    ARROW, DONE, FOOTER_PATH, NO_PERMS, REVIEW_BANNER_PATH, REVIEW_CHANNEL_ID, REVIEW_ROLE_ID, SERVICES, STAR,
)
from storage import store
from utils import big_separator, footer, send_denied


class ReviewView(ui.LayoutView):
    def __init__(self, customer_id: int, designer_id: int, service_key: str, rating: int, comment: str):
        super().__init__()
        self.add_item(ui.Container(
            ui.MediaGallery(discord.MediaGalleryItem("attachment://review_banner.png")),
            big_separator(),
            ui.TextDisplay(
                "# Order Review\n"
                f"A new review has been left by <@{customer_id}> for <@{designer_id}>\n\n"
                f"{ARROW} **Customer:** <@{customer_id}>\n"
                f"{ARROW} **Order:** {SERVICES[service_key]['name']}\n"
                f"{ARROW} **Rating:** {STAR * rating}\n"
                f"{ARROW} **Comment:** {comment}\n"
            ),
            big_separator(),
            footer(),
        ))


def review_files() -> list[discord.File]:
    return [discord.File(REVIEW_BANNER_PATH, "review_banner.png"), discord.File(FOOTER_PATH, "footer.png")]


async def send_review(
    client: discord.Client,
    customer: discord.abc.User,
    designer: discord.abc.User,
    service_key: str,
    rating: int,
    comment: str,
):
    view = ReviewView(customer.id, designer.id, service_key, rating, comment)
    no_pings = discord.AllowedMentions.none()

    async with store.lock:
        counts = store.data.setdefault("stats", {})
        counts["reviews"] = counts.get("reviews", 9) + 1
        store.save()

    channel = client.get_channel(REVIEW_CHANNEL_ID)
    if channel:
        await channel.send(view=view, files=review_files(), allowed_mentions=no_pings)

    try:
        await designer.send(
            view=ReviewView(customer.id, designer.id, service_key, rating, comment),
            files=review_files(),
            allowed_mentions=no_pings,
        )
    except discord.HTTPException:
        pass


class ReviewModal(ui.Modal):
    def __init__(self, ticket: dict):
        super().__init__(title=f"Review your {SERVICES[ticket['service']]['name']} Order")

        defaults = [discord.Object(ticket["claimer_id"])] if ticket.get("claimer_id") else []
        self.designer = ui.UserSelect(placeholder="Who made your order?", required=True, default_values=defaults)
        self.rating = ui.Select(
            placeholder="Pick a rating",
            required=True,
            options=[discord.SelectOption(label=f"{n} Star{'s' if n > 1 else ''}", value=str(n)) for n in range(5, 0, -1)],
        )
        self.comment = ui.TextInput(
            style=discord.TextStyle.paragraph, placeholder="How was your order?", required=True, max_length=1000
        )
        self.add_item(ui.Label(text="Designer", component=self.designer))
        self.add_item(ui.Label(text="Rating", component=self.rating))
        self.add_item(ui.Label(text="Comment", component=self.comment))

    async def on_submit(self, interaction: discord.Interaction):
        ticket = store.get_ticket(interaction.channel_id)
        if ticket is None:
            return await interaction.response.send_message("This order no longer exists.", ephemeral=True)
        if interaction.user.id != ticket["opener_id"]:
            return await interaction.response.send_message(NO_PERMS, ephemeral=True)
        if ticket.get("reviewed"):
            return await interaction.response.send_message("You've already reviewed this order.", ephemeral=True)

        ticket["reviewed"] = True
        store.save()
        await interaction.response.send_message(f"{DONE} Thanks, your review has been sent!", ephemeral=True)
        await send_review(
            interaction.client,
            interaction.user,
            self.designer.values[0],
            ticket["service"],
            int(self.rating.values[0]),
            self.comment.value,
        )


class Review(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="review", description="Leave a review for a designer")
    @app_commands.guild_only()
    @app_commands.describe(
        designer="The designer who made your order",
        order="What you ordered",
        rating="Your rating out of 5",
        comment="How was your order?",
    )
    @app_commands.choices(
        order=[app_commands.Choice(name=s["name"], value=key) for key, s in SERVICES.items()],
        rating=[app_commands.Choice(name=f"{n} Star{'s' if n > 1 else ''}", value=n) for n in range(5, 0, -1)],
    )
    async def review(
        self,
        interaction: discord.Interaction,
        designer: discord.Member,
        order: app_commands.Choice[str],
        rating: app_commands.Choice[int],
        comment: app_commands.Range[str, 1, 1000],
    ):
        if not any(r.id == REVIEW_ROLE_ID for r in interaction.user.roles):
            return await send_denied(interaction)

        await interaction.response.send_message(f"{DONE} Thanks, your review has been sent!", ephemeral=True)
        await send_review(self.bot, interaction.user, designer, order.value, rating.value, comment)


async def setup(bot: commands.Bot):
    await bot.add_cog(Review(bot))
