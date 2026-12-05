import asyncio
import time
from datetime import datetime, timezone

import aiohttp
import discord
from discord import app_commands, ui
from discord.ext import commands

import ledger
from cogs.payments import OrderPanelView, can_use_panel, order_created_card, order_summary_card, post_order
from cogs.reviews import ReviewModal
from config import (
    ARROW, BOT_TOKEN, COMPLETED_EMOJI, COOKIE_API_KEY, CROSS, CROSS_EMOJI, DONE, DONE_EMOJI, EDIT_EMOJI, FORCE_ROLE_ID, INFORMATION_BANNER,
    LOADING, NO_PERMISSION, NO_PERMS, NO_PERMS_PANEL, SERVER_NAME, SERVICES, STATUS_EMOJIS, TRANSCRIPT_LOG_CHANNEL_ID,
)
from storage import store
from utils import (
    asset_banner, asset_files, banner, banner_files, big_separator, footer, footer_files, is_staff_for, rename_channel, rename_locks, send_denied,
    sync_channel_name, ticket_channel_name,
)


async def create_transcript(channel_id: int) -> str | None:
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post(
                "https://api.cookie-api.com/api/transcript",
                params={"channel_id": str(channel_id)},
                headers={"Authorization": COOKIE_API_KEY},
                json={"bot_token": BOT_TOKEN, "title": f"{SERVER_NAME} Order Transcript"},
                timeout=aiohttp.ClientTimeout(total=60),
            ) as resp:
                data = await resp.json(content_type=None)
                if resp.status == 200 and data.get("success"):
                    return data.get("url")
                print(f"Cookie API transcript failed ({resp.status}): {data}")
    except Exception as e:
        print(f"Cookie API transcript error: {e!r}")
    return None


class TranscriptLogView(ui.LayoutView):
    def __init__(
        self, ticket: dict, closer_id: int, closed_at: int, messages_sent: int, transcript_url: str | None,
        kind: str = "order",
    ):
        super().__init__(timeout=None)
        if kind == "support":
            noun = "Ticket"
            intro = f"Your support ticket in **{SERVER_NAME}** has been closed."
        else:
            noun = "Order"
            intro = (
                f"Your order ticket in **{SERVER_NAME}** has been closed, please leave a review on your "
                f"designer using the command `/review` in **{SERVER_NAME}**"
            )
        handled_by = f"<@{ticket['claimer_id']}>" if ticket.get("claimer_id") else f"Nobody claimed this {noun.lower()}"

        children = [
            ui.TextDisplay(f"# {noun} Transcript\n{intro}"),
            ui.Separator(),
            ui.TextDisplay(
                f"**{noun} handled by:** {handled_by}\n"
                f"**{noun} closed by:** <@{closer_id}>\n"
                f"**{noun} opened at:** <t:{ticket['opened_at']}:F>\n"
                f"**{noun} closed at:** <t:{closed_at}:F>\n"
                f"**Messages sent:** `{messages_sent}`"
                + ("" if transcript_url else "\n-# The transcript could not be generated.")
            ),
        ]
        if transcript_url:
            children.append(ui.ActionRow(ui.Button(label="Transcript", url=transcript_url)))
        self.add_item(ui.Container(*children))


def member_overwrite() -> discord.PermissionOverwrite:
    return discord.PermissionOverwrite(
        view_channel=True,
        send_messages=True,
        attach_files=True,
        embed_links=True,
        read_message_history=True,
        send_messages_in_threads=True,
    )


async def find_ticket_message(channel: discord.TextChannel, ticket: dict) -> discord.Message | None:
    if ticket.get("message_id"):
        try:
            return await channel.fetch_message(ticket["message_id"])
        except discord.HTTPException:
            pass
    async for message in channel.history(limit=10, oldest_first=True):
        if message.author == channel.guild.me:
            ticket["message_id"] = message.id
            store.save()
            return message
    return None


async def refresh_ticket_message(channel: discord.TextChannel, ticket: dict):
    message = await find_ticket_message(channel, ticket)
    if message:
        await message.edit(view=TicketView(ticket), attachments=banner_files())


async def close_order(interaction: discord.Interaction, ticket: dict, kind: str = "order"):
    noun = "Ticket" if kind == "support" else "Order"
    await interaction.response.send_message(f"{LOADING} {noun} closing.")
    channel = interaction.channel
    closer = interaction.user
    closed_at = int(time.time())

    messages_sent = 0
    async for msg in channel.history(limit=None):
        if not msg.author.bot:
            messages_sent += 1

    transcript_url = await create_transcript(channel.id)

    log_view = TranscriptLogView(ticket, closer.id, closed_at, messages_sent, transcript_url, kind)
    log_channel = interaction.client.get_channel(TRANSCRIPT_LOG_CHANNEL_ID)
    if log_channel:
        try:
            await log_channel.send(view=log_view, allowed_mentions=discord.AllowedMentions.none())
        except discord.HTTPException:
            pass

    opener = interaction.guild.get_member(ticket["opener_id"])
    if opener:
        try:
            await opener.send(view=log_view, allowed_mentions=discord.AllowedMentions.none())
        except discord.HTTPException:
            pass

    registry = store.support_tickets if kind == "support" else store.tickets
    registry.pop(str(channel.id), None)
    if kind == "order" and ticket.get("claimer_id"):
        closed = store.data.setdefault("closed_orders", [])
        closed.append({k: ticket.get(k) for k in ("claimer_id", "claimed_at", "opened_at")})
        del closed[:-2000]
    store.save()
    rename_locks.pop(channel.id, None)
    await asyncio.sleep(3)
    await channel.delete(reason=f"{noun} closed by {closer}")


class StatusView(ui.LayoutView):
    def __init__(self):
        super().__init__()
        lines = []
        for key, s in SERVICES.items():
            status = store.statuses.get(key)
            emoji = f" {STATUS_EMOJIS[status]}" if status else ""
            lines.append(f"**{s['name']}:**{emoji}")

        self.add_item(ui.Container(
            asset_banner(INFORMATION_BANNER),
            big_separator(),
            ui.TextDisplay(
                "# Order Statuses\nHere you're able to view all statuses of our orders and view required "
                "information. Please note we won't change status on request and you just have to wait.\n"
                f"{STATUS_EMOJIS['open']} Orders are **open.**\n"
                f"{STATUS_EMOJIS['delayed']} Orders are **delayed.**\n"
                f"{STATUS_EMOJIS['closed']} Orders are **closed.**\n\n"
                "# Current Statuses\n" + "\n".join(lines)
            ),
            big_separator(),
            footer(),
        ))


class PricingView(ui.LayoutView):
    def __init__(self):
        super().__init__()
        self.add_item(ui.Container(
            asset_banner(INFORMATION_BANNER),
            big_separator(),
            ui.TextDisplay(
                "# Pricing\nOur pricing is determined by our designers based on the difficulty and skill "
                "needed. Our designers are aware of over charging customs and we strive in cheap high quality "
                "products. You are able to open a ticket with all details to receive a quote and order your "
                "product, if any problems persist feel free to open a ticket.\n"
            ),
            big_separator(),
            footer(),
        ))


class EditInboxModal(ui.Modal):
    def __init__(self, ticket: dict):
        super().__init__(title="Edit Inbox")
        budget = ticket["budget"] if ticket["budget"] != "Not specified" else None
        deadline = ticket["deadline"] if ticket["deadline"] != "Not specified" else None

        self.details = ui.TextInput(
            style=discord.TextStyle.paragraph, default=ticket["details"], required=True, max_length=2000
        )
        self.budget = ui.TextInput(
            placeholder="Roughly how much you're looking to spend", default=budget, required=False, max_length=100
        )
        self.deadline = ui.TextInput(
            placeholder="When you'd like this finished by", default=deadline, required=False, max_length=100
        )
        self.add_item(ui.Label(text="Order details", component=self.details))
        self.add_item(ui.Label(text="Budget (R$)", component=self.budget))
        self.add_item(ui.Label(text="Desired deadline", component=self.deadline))

    async def on_submit(self, interaction: discord.Interaction):
        ticket = store.get_ticket(interaction.channel_id)
        if ticket is None:
            return await interaction.response.send_message("This order no longer exists.", ephemeral=True)
        if interaction.user.id != ticket["opener_id"]:
            return await interaction.response.send_message(NO_PERMS, ephemeral=True)

        ticket["details"] = self.details.value
        ticket["budget"] = self.budget.value or "Not specified"
        ticket["deadline"] = self.deadline.value or "Not specified"
        await interaction.response.defer()
        store.save()
        await interaction.edit_original_response(view=TicketView(ticket), attachments=banner_files())


GONE = "This order no longer exists."
LOGGED = f"{CROSS} This order has already been logged."


def already_logged(ticket: dict) -> bool:
    order_id = ticket.get("logged_order_id")
    return order_id is not None and (order_id == "pending" or ledger.get_order(order_id) is not None)


class CompletedView(ui.LayoutView):
    def __init__(self):
        super().__init__(timeout=None)

        review_btn = ui.Button(custom_id="completed:review", style=discord.ButtonStyle.primary, label="Leave a Review")
        review_btn.callback = self.leave_review
        log_btn = ui.Button(
            custom_id="completed:log", style=discord.ButtonStyle.secondary, label="Log Order - Designer Only"
        )
        log_btn.callback = self.log_order

        self.add_item(ui.Container(
            ui.TextDisplay(
                "# Order Completed\nYour order is successfully completed, it has passed our quality evaluation "
                "and is now ready for you! Please download your products as your ticket will be closed within "
                "24-48 hours once completed. Please leave a review via the button.\n"
            ),
            ui.Separator(),
            ui.ActionRow(review_btn, log_btn),
        ))

    async def leave_review(self, interaction: discord.Interaction):
        ticket = store.get_ticket(interaction.channel_id)
        if ticket is None:
            return await interaction.response.send_message(GONE, ephemeral=True)
        if interaction.user.id != ticket["opener_id"]:
            return await interaction.response.send_message(NO_PERMS, ephemeral=True)
        if ticket.get("reviewed"):
            return await interaction.response.send_message("You've already reviewed this order.", ephemeral=True)
        await interaction.response.send_modal(ReviewModal(ticket))

    async def log_order(self, interaction: discord.Interaction):
        ticket = store.get_ticket(interaction.channel_id)
        if ticket is None:
            return await interaction.response.send_message(GONE, ephemeral=True)
        if not is_staff_for(interaction.user, ticket["service"]):
            return await interaction.response.send_message(NO_PERMS, ephemeral=True)
        if already_logged(ticket):
            return await interaction.response.send_message(LOGGED, ephemeral=True)
        await interaction.response.send_modal(LogOrderModal())


class LogOrderModal(ui.Modal):
    def __init__(self):
        super().__init__(title="Log Order")
        self.price = ui.TextInput(placeholder="e.g. 500", max_length=10, required=True)
        self.add_item(ui.Label(text="Price", component=self.price))

    async def on_submit(self, interaction: discord.Interaction):
        typed = self.price.value.replace(",", "").strip()
        if not typed.isdigit():
            return await interaction.response.send_message("Price must be a whole number.", ephemeral=True)
        ticket = store.get_ticket(interaction.channel_id)
        if ticket is None:
            return await interaction.response.send_message(GONE, ephemeral=True)
        async with store.lock:
            if already_logged(ticket):
                return await interaction.response.send_message(LOGGED, ephemeral=True)
            ticket["logged_order_id"] = "pending"
            store.save()
        await interaction.response.defer(ephemeral=True)

        order = {
            "designer_id": ticket.get("claimer_id") or interaction.user.id,
            "customer_id": ticket["opener_id"],
            "item": SERVICES[ticket["service"]]["name"],
            "price": int(typed),
            "created_by": interaction.user.id,
            "paid": False,
            "created_at": ledger.now_iso(),
        }
        order_id, log_url = await post_order(interaction.client, order)
        async with store.lock:
            ticket["logged_order_id"] = order_id
            store.save()
        await interaction.followup.send(view=order_created_card(log_url), ephemeral=True)


class TicketView(ui.LayoutView):
    def __init__(self, ticket: dict | None = None):
        super().__init__(timeout=None)
        claimed = bool(ticket and ticket.get("claimer_id"))

        claim_btn = ui.Button(
            custom_id="ticket:claim",
            style=discord.ButtonStyle.danger if claimed else discord.ButtonStyle.success,
            label="Unclaim" if claimed else "Claim",
            emoji=CROSS_EMOJI if claimed else DONE_EMOJI,
        )
        close_btn = ui.Button(custom_id="ticket:close", style=discord.ButtonStyle.danger, label="Close", emoji=CROSS_EMOJI)
        edit_btn = ui.Button(
            custom_id="ticket:edit", style=discord.ButtonStyle.primary, label="Edit Inbox", emoji=EDIT_EMOJI,
        )
        complete_btn = ui.Button(
            custom_id="ticket:complete", style=discord.ButtonStyle.primary, label="Order Completed",
            emoji=COMPLETED_EMOJI,
        )
        claim_btn.callback = self.toggle_claim
        close_btn.callback = self.close_ticket
        edit_btn.callback = self.edit_inbox
        complete_btn.callback = self.complete_order
        buttons = ui.ActionRow(claim_btn, close_btn, edit_btn, complete_btn)

        if ticket is None:
            self.add_item(buttons)
            return

        service = SERVICES[ticket["service"]]
        self.add_item(ui.TextDisplay(f"<@&{service['role']}> | <@{ticket['opener_id']}>"))
        self.add_item(ui.Container(
            banner(),
            big_separator(),
            ui.TextDisplay(
                f"# {service['name']} - {ticket['opener_name']}\n"
                "> Please fill out the inbox form below, include any references in the thread below or any "
                "other details we need from you."
            ),
            big_separator(),
            ui.TextDisplay(
                "**Inbox Form**\n"
                f"{ARROW} **Order Details:** {ticket['details']}\n"
                f"{ARROW} **Budget:** {ticket['budget']}\n"
                f"{ARROW} **Deadline:** {ticket['deadline']}\n"
            ),
            buttons,
            big_separator(),
            footer(),
        ))

    async def toggle_claim(self, interaction: discord.Interaction):
        ticket = store.get_ticket(interaction.channel_id)
        if ticket is None:
            return await interaction.response.send_message("This order no longer exists.", ephemeral=True)
        if not is_staff_for(interaction.user, ticket["service"]):
            return await interaction.response.send_message(NO_PERMS, ephemeral=True)

        claimer_id = ticket.get("claimer_id")
        if claimer_id is None:
            ticket["claimer_id"] = interaction.user.id
            ticket["claimer_name"] = interaction.user.name
            ticket["claimed_at"] = datetime.now(timezone.utc).isoformat()
            notice = f"{DONE} This order has been claimed by {interaction.user.mention}."
        elif claimer_id == interaction.user.id:
            ticket["claimer_id"] = None
            ticket["claimer_name"] = None
            ticket["claimed_at"] = None
            notice = f"{CROSS} {interaction.user.mention} has unclaimed this order, a designer will be with you shortly"
        else:
            return await interaction.response.send_message(
                f"{CROSS} This order is already claimed by <@{claimer_id}>.", ephemeral=True
            )
        await interaction.response.defer()
        store.save()

        await interaction.edit_original_response(view=TicketView(ticket), attachments=banner_files())
        await interaction.channel.send(notice)
        asyncio.create_task(sync_channel_name(interaction.channel))

    async def edit_inbox(self, interaction: discord.Interaction):
        ticket = store.get_ticket(interaction.channel_id)
        if ticket is None:
            return await interaction.response.send_message("This order no longer exists.", ephemeral=True)
        if interaction.user.id != ticket["opener_id"]:
            return await interaction.response.send_message(NO_PERMS, ephemeral=True)
        await interaction.response.send_modal(EditInboxModal(ticket))

    async def complete_order(self, interaction: discord.Interaction):
        ticket = store.get_ticket(interaction.channel_id)
        if ticket is None:
            return await interaction.response.send_message("This order no longer exists.", ephemeral=True)
        if not is_staff_for(interaction.user, ticket["service"]):
            return await interaction.response.send_message(NO_PERMS, ephemeral=True)
        if ticket.get("completed"):
            return await interaction.response.send_message("This order is already completed.", ephemeral=True)

        ticket["completed"] = True
        store.save()
        await interaction.response.send_message(view=CompletedView())

    async def close_ticket(self, interaction: discord.Interaction):
        ticket = store.get_ticket(interaction.channel_id)
        if ticket is None:
            return await interaction.response.send_message("This order no longer exists.", ephemeral=True)
        member = interaction.user
        if not (is_staff_for(member, ticket["service"]) or member.guild_permissions.administrator):
            return await interaction.response.send_message(NO_PERMS, ephemeral=True)

        await close_order(interaction, ticket)


class OrderModal(ui.Modal):
    def __init__(self, service_key: str):
        self.service_key = service_key
        super().__init__(title=f"Open a {SERVICES[service_key]['name']} Order")

        self.details = ui.TextInput(
            style=discord.TextStyle.paragraph,
            placeholder="What do you want made? Include any specifics -- theme, look, size, examples of a similar piece.",
            required=True,
            max_length=2000,
        )
        self.budget = ui.TextInput(
            placeholder="Roughly how much you're looking to spend", required=False, max_length=100
        )
        self.deadline = ui.TextInput(
            placeholder="When you'd like this finished by", required=False, max_length=100
        )
        self.images = ui.FileUpload(required=False, min_values=0, max_values=6)

        self.add_item(ui.Label(text="Order details", component=self.details))
        self.add_item(ui.Label(text="Budget (R$)", component=self.budget))
        self.add_item(ui.Label(text="Desired deadline", component=self.deadline))
        self.add_item(ui.Label(
            text="Reference images",
            description="Attach up to 6 images that show what you have in mind.",
            component=self.images,
        ))

    async def on_submit(self, interaction: discord.Interaction):
        if store.statuses.get(self.service_key) == "closed":
            return await interaction.response.send_message(view=ClosedView(self.service_key), ephemeral=True)

        await interaction.response.send_message(f"{LOADING} Loading your order...", ephemeral=True)
        service = SERVICES[self.service_key]
        guild = interaction.guild
        opener = interaction.user
        staff_role = guild.get_role(service["role"])
        category = guild.get_channel(service["category"])

        member_perms = member_overwrite()
        overwrites = {
            guild.default_role: discord.PermissionOverwrite(view_channel=False),
            opener: member_perms,
            guild.me: discord.PermissionOverwrite(
                view_channel=True,
                send_messages=True,
                attach_files=True,
                embed_links=True,
                read_message_history=True,
                manage_channels=True,
                create_public_threads=True,
                send_messages_in_threads=True,
            ),
        }
        if staff_role:
            overwrites[staff_role] = member_perms

        ticket = {
            "service": self.service_key,
            "opener_id": opener.id,
            "opener_name": opener.name,
            "claimer_id": None,
            "claimer_name": None,
            "opened_at": int(time.time()),
            "details": self.details.value,
            "budget": self.budget.value or "Not specified",
            "deadline": self.deadline.value or "Not specified",
        }

        channel = await guild.create_text_channel(
            name=ticket_channel_name(ticket),
            category=category if isinstance(category, discord.CategoryChannel) else None,
            overwrites=overwrites,
            reason=f"{service['name']} order opened by {opener}",
        )
        store.tickets[str(channel.id)] = ticket
        store.save()

        message = await channel.send(
            view=TicketView(ticket),
            files=banner_files(),
            allowed_mentions=discord.AllowedMentions(users=True, roles=True),
        )
        ticket["message_id"] = message.id
        store.save()

        thread = await message.create_thread(name="Order Reference")
        attachments = self.images.values
        if attachments:
            files = [await a.to_file() for a in attachments]
            await thread.send(files=files)

        await interaction.edit_original_response(content=f"{DONE} Order created, {channel.mention}")


class ClosedView(ui.LayoutView):
    def __init__(self, service_key: str):
        super().__init__()
        self.add_item(ui.Container(
            ui.TextDisplay(f"{SERVICES[service_key]['name']} is currently **closed.**"),
        ))


class ServiceSelect(ui.Select):
    def __init__(self):
        super().__init__(
            custom_id="panel:order_type",
            placeholder="Select an order type",
            min_values=1,
            max_values=1,
            options=[discord.SelectOption(label=s["name"], value=key) for key, s in SERVICES.items()],
        )

    async def callback(self, interaction: discord.Interaction):
        service_key = self.values[0]
        if store.statuses.get(service_key) == "closed":
            return await interaction.response.send_message(view=ClosedView(service_key), ephemeral=True)
        await interaction.response.send_modal(OrderModal(service_key))


class PanelView(ui.LayoutView):
    def __init__(self):
        super().__init__(timeout=None)

        status_btn = ui.Button(style=discord.ButtonStyle.primary, label="Order Status", custom_id="panel:status")
        pricing_btn = ui.Button(style=discord.ButtonStyle.secondary, label="Pricing", custom_id="panel:pricing")
        status_btn.callback = self.send_status
        pricing_btn.callback = self.send_pricing

        self.add_item(ui.Container(
            banner(),
            big_separator(),
            ui.TextDisplay(
                "# Services\nOur services are built to deliver high-quality results with precision and "
                "consistency. From concept to completion, every order is managed with care by our trusted "
                "creative team. Select a service below to get started."
            ),
            ui.ActionRow(status_btn, pricing_btn),
            ui.ActionRow(ServiceSelect()),
            big_separator(),
            footer(),
        ))

    async def send_status(self, interaction: discord.Interaction):
        await interaction.response.send_message(view=StatusView(), files=asset_files(INFORMATION_BANNER), ephemeral=True)

    async def send_pricing(self, interaction: discord.Interaction):
        await interaction.response.send_message(view=PricingView(), files=asset_files(INFORMATION_BANNER), ephemeral=True)


class Panel(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @commands.command(name="servicepanel")
    @commands.guild_only()
    async def servicepanel(self, ctx: commands.Context):
        if not ctx.author.guild_permissions.administrator:
            return await send_denied(ctx, NO_PERMS_PANEL)
        await ctx.channel.send(view=PanelView(), files=banner_files())
        try:
            await ctx.message.delete()
        except discord.HTTPException:
            pass


class Service(commands.GroupCog, group_name="service", group_description="Manage services"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="status", description="Set the order status of a service")
    @app_commands.guild_only()
    @app_commands.describe(type="The service to update", status="The new status")
    @app_commands.choices(
        type=[app_commands.Choice(name=s["name"], value=key) for key, s in SERVICES.items()],
        status=[
            app_commands.Choice(name="Open", value="open"),
            app_commands.Choice(name="Delayed", value="delayed"),
            app_commands.Choice(name="Closed", value="closed"),
        ],
    )
    async def status(
        self,
        interaction: discord.Interaction,
        type: app_commands.Choice[str],
        status: app_commands.Choice[str],
    ):
        if not interaction.user.guild_permissions.administrator:
            return await send_denied(interaction)
        store.statuses[type.value] = status.value
        store.save()
        await interaction.response.send_message(
            f"{STATUS_EMOJIS[status.value]} **{type.name}** orders are now **{status.name.lower()}**.",
            ephemeral=True,
        )


class Order(commands.GroupCog, group_name="order", group_description="Manage an order"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    async def cog_load(self):
        self.bot.add_view(OrderPanelView())

    async def _check(self, interaction: discord.Interaction) -> dict | None:
        ticket = store.get_ticket(interaction.channel_id)
        if ticket is None:
            await interaction.response.send_message(f"{CROSS} This isn't an order channel.", ephemeral=True)
            return None
        if not is_staff_for(interaction.user, ticket["service"]):
            await send_denied(interaction)
            return None
        return ticket

    @app_commands.command(name="add", description="Add someone to this order")
    @app_commands.guild_only()
    @app_commands.describe(user="Who to add")
    async def add(self, interaction: discord.Interaction, user: discord.Member):
        if await self._check(interaction) is None:
            return
        await interaction.channel.set_permissions(
            user, overwrite=member_overwrite(), reason=f"Added to order by {interaction.user}"
        )
        await interaction.response.send_message(f"{DONE} {user.mention} has been added to this order.")

    @app_commands.command(name="rename", description="Rename this order channel")
    @app_commands.guild_only()
    @app_commands.describe(name="The new channel name")
    async def rename(self, interaction: discord.Interaction, name: app_commands.Range[str, 1, 100]):
        if await self._check(interaction) is None:
            return
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            await rename_channel(interaction.channel, name)
        except discord.HTTPException:
            return await interaction.followup.send(f"{CROSS} That name isn't allowed.", ephemeral=True)
        await interaction.followup.send(f"{DONE} Order renamed to {interaction.channel.mention}.", ephemeral=True)

    @app_commands.command(name="panel", description="Open the order panel")
    @app_commands.guild_only()
    async def panel(self, interaction: discord.Interaction):
        if not can_use_panel(interaction.user):
            return await send_denied(interaction, NO_PERMISSION)
        draft = {"designer_id": None, "customer_id": None, "item": None, "price": None,
                 "channel_id": interaction.channel.id}
        await interaction.response.send_message(view=OrderPanelView(draft), files=footer_files())
        message = await interaction.original_response()
        await ledger.create_order_draft(message.id, draft)

    @app_commands.command(name="view", description="View your payout summary")
    @app_commands.guild_only()
    async def view(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        user_id = interaction.user.id
        await interaction.followup.send(
            view=order_summary_card(ledger.unpaid_rows(user_id), ledger.paid_rows(user_id)), ephemeral=True
        )


class Force(commands.GroupCog, group_name="force", group_description="Force actions on an order"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    async def _check(self, interaction: discord.Interaction) -> dict | None:
        if not any(r.id == FORCE_ROLE_ID for r in interaction.user.roles):
            await send_denied(interaction)
            return None
        ticket = store.get_ticket(interaction.channel_id)
        if ticket is None:
            await interaction.response.send_message(f"{CROSS} This isn't an order channel.", ephemeral=True)
            return None
        return ticket

    @app_commands.command(name="close", description="Force close this order")
    @app_commands.guild_only()
    async def close(self, interaction: discord.Interaction):
        ticket = await self._check(interaction)
        if ticket is None:
            return
        await close_order(interaction, ticket)

    @app_commands.command(name="unclaim", description="Force unclaim this order")
    @app_commands.guild_only()
    async def unclaim(self, interaction: discord.Interaction):
        ticket = await self._check(interaction)
        if ticket is None:
            return
        if not ticket.get("claimer_id"):
            return await interaction.response.send_message(f"{CROSS} This order isn't claimed.", ephemeral=True)

        ticket["claimer_id"] = None
        ticket["claimer_name"] = None
        ticket["claimed_at"] = None
        store.save()
        await interaction.response.send_message(
            f"{DONE} This order has been force unclaimed by {interaction.user.mention}"
        )
        await refresh_ticket_message(interaction.channel, ticket)
        asyncio.create_task(sync_channel_name(interaction.channel))


async def setup(bot: commands.Bot):
    await bot.add_cog(Force(bot))
    await bot.add_cog(Order(bot))
    await bot.add_cog(Panel(bot))
    await bot.add_cog(Service(bot))
