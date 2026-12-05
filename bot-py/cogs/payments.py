import time
from datetime import datetime

import discord
from discord import app_commands, ui
from discord.ext import commands

import ledger
from config import (
    ARROW, CARD, CARD_ID, CREDIT_MANAGE_ROLE_ID, CROSS, DESIGNER_SHARE_PERCENT, DONE, LOADING, NO_PERMISSION,
    ORDER_LOG_CHANNEL_ID, ORDER_PANEL_ROLE_ID, ORDER_PRODUCTS, PACKER_SHARE_PERCENT, PAYMENT_HOLD_MINUTES,
    PAYMENT_ITEMS, PAYMENT_SETPRICE_ROLE_ID, PAYOUT_MANAGE_ROLE_ID, PAYOUT_VIEW_ROLE_ID, PURCHASE_CLAIM_HOURS,
    ROBLOX_GROUP_ID, ROBLOX_TAX_PERCENT, ROBUX, SERVICES, WARNING,
)
from ledger import iso_ts
from roblox import (
    DockError, DockRateLimited, RobloxError, RobloxRateLimited, get_group_sales, get_item_price, get_username,
    lookup_roblox_id, reprice_collectible, set_collectible_price,
)
from storage import store
from utils import big_separator, card, footer_files, footer_items, send_denied, text_card


TEXT_BUDGET = 3600


def _information(request: dict, method: str | None = None) -> str:
    original = request["original_price"] if request.get("original_price") is not None else "Unknown"
    lines = [
        "**Information**",
        f"{ARROW} **Clothing Name:** {request['item']}",
        f"{ARROW} **Original Price:** {original} Robux",
        f"{ARROW} **New Price:** {request['price']} Robux",
        f"{ARROW} **Link:** [Purchase]({request['link']})",
        f"{ARROW} **Paying:** <@{request['user_id']}>",
    ]
    if method:
        lines.append(f"{ARROW} **Method:** {method}")
    if request.get("credits_paid"):
        lines.append(f"{ARROW} **Credits Applied:** {CARD}{request['credits_paid']}R$")
    return "\n".join(lines)


def payment_items(request: dict, rows: list[ui.Item]) -> list[ui.Item]:
    return [
        ui.TextDisplay(f"{WARNING} <@{request['user_id']}> your payment is set up and ready to pay."),
        ui.Container(
            ui.TextDisplay(
                f"# Payment Updated\n> The price for **{request['item']}** has been updated to {ROBUX} "
                f"**{request['price']} Robux.**\n"
            ),
            ui.Separator(),
            ui.TextDisplay(_information(request)),
            ui.Separator(),
            *rows,
            ui.Separator(),
            *footer_items(),
        ),
    ]


def method_text(method: str) -> str:
    return f"{CARD}Credits" if method == "credits" else "Roblox purchase"


def paid_card(request: dict) -> ui.LayoutView:
    buyer = f"<@{request['user_id']}>"
    return card(
        ui.TextDisplay(
            f"# {DONE} Payment Confirmed\n> **{request['item']}** has been paid for — {ROBUX} "
            f"**{request['price']} Robux.**\n"
        ),
        ui.Separator(),
        ui.TextDisplay(_information(request, method_text(request["method"]))),
        ui.Separator(),
        ui.TextDisplay(f"{DONE} Payment confirmed by {buyer}."),
        ui.Separator(),
        *footer_items(),
    )


def part_paid_card(item: str, paid: int, remaining: int, balance: int, repriced: bool) -> ui.LayoutView:
    note = (
        f"**{paid:,}R$** of credits went towards this — **{remaining:,} Robux** left to pay.\n"
        f"-# Credits left: {balance:,}R$. The item has been repriced, so buy it and press Claim Purchase, or add "
        "more credits and press Purchase with Credits again."
    )
    if not repriced:
        note += "\n-# The Roblox price couldn't be updated, tell an admin."
    return card(
        ui.TextDisplay(
            f"## {CARD}Part Paid\n{ARROW} **Item:** {item}\n{ARROW} **Credits Used:** {paid:,}R$\n"
            f"{ARROW} **Still To Pay:** {remaining:,} Robux\n{ARROW} **Credits Left:** {balance:,}R$"
        ),
        ui.Separator(),
        ui.TextDisplay(note),
    )


def receipt_card(request: dict, paid: int, balance: int | None) -> ui.LayoutView:
    credits = request["method"] == "credits"
    text = (
        f"## {DONE} Payment Confirmed\n{ARROW} **Item:** {request['item']}\n"
        f"{ARROW} **Paid:** {paid:,} {'R$' if credits else 'Robux'}\n"
        f"{ARROW} **Buyer:** <@{request['user_id']}>\n{ARROW} **Method:** {method_text(request['method'])}"
    )
    if credits:
        text += f"\n{ARROW} **Credits Left:** {balance:,}R$"
    return text_card(text)


def order_log_container(row: dict, verdict: str | None, rows: list[ui.Item]) -> ui.Container:
    deducted = f"{100 - row['share_percent']}% has been deducted."
    if row.get("source") in ("payment", "package"):
        note = f"-# Roblox took {ROBLOX_TAX_PERCENT}% of {row['gross']:,}, then {deducted}"
    else:
        note = f"-# {deducted}"
    info = (
        f"**Information:**\n{ARROW} **User:** <@{row['customer_id']}>\n{ARROW} **Designer:** <@{row['designer_id']}>\n"
        f"{ARROW} **Product:** {row['item']}\n{ARROW} **Price:** {row['amount']:,}\n{ARROW} **Order ID:** `{row['id']}`\n"
        f"{note}"
    )
    if verdict:
        info += f"\n\n{verdict}"
    return ui.Container(
        ui.TextDisplay("## Order Log\n> Please keep in mind, payouts may take some time."),
        big_separator(),
        ui.TextDisplay(info),
        big_separator(),
        *rows,
    )


def order_panel_container(draft: dict, earnings: int, rows: list[ui.Item]) -> ui.Container:
    designer = f"<@{draft['designer_id']}>" if draft.get("designer_id") else "Not set"
    customer = f"<@{draft['customer_id']}>" if draft.get("customer_id") else "Not set"
    return ui.Container(
        ui.TextDisplay(
            f"## Order Log\n**Designer:** {designer}\n**Customer:** {customer}\n"
            f"**Product:** {draft.get('item') or 'Not set'}\n**Designer Earnings:** {earnings:,}"
        ),
        *rows,
        *footer_items(),
    )


def order_created_card(log_url: str | None) -> ui.LayoutView:
    link = f"\n{ARROW} [Jump to the receipt]({log_url})" if log_url else ""
    return text_card(f"# Order Created{link}")


def order_line(row: dict) -> str:
    line = f"-# #{row['id']} {row['item']}"
    if row.get("source") == "package":
        line += " · from a package"
    line += f" · **{row['amount']:,}**"
    if row["received"] != row["amount"]:
        line += f" of {row['received']:,}"
    return line


def split_totals(rows: list[dict]) -> dict:
    packages = [r for r in rows if r.get("source") == "package"]
    orders = [r for r in rows if r.get("source") != "package"]
    return {
        "total": sum(r["amount"] for r in rows),
        "orders_owed": sum(r["amount"] for r in orders), "orders_count": len(orders),
        "packages_owed": sum(r["amount"] for r in packages), "packages_count": len(packages),
    }


def group_by_designer(rows: list[dict]) -> list[tuple[int, list[dict]]]:
    groups: dict[int, list[dict]] = {}
    for row in rows:
        groups.setdefault(row["designer_id"], []).append(row)
    return sorted(groups.items(), key=lambda g: sum(r["amount"] for r in g[1]), reverse=True)


def _designer_block(designer_id: int, rows: list[dict], max_lines: int) -> str:
    t = split_totals(rows)
    lines = [
        f"{ARROW} <@{designer_id}> — **{t['total']:,}** {ROBUX}",
        f"-# {t['orders_owed']:,} from {t['orders_count']} order(s) · {t['packages_owed']:,} from "
        f"{t['packages_count']} package(s)",
    ]
    lines += [order_line(r) for r in rows[:max_lines]]
    if len(rows) > max_lines:
        lines.append(f"-# ...and {len(rows) - max_lines} more order(s).")
    return "\n".join(lines)


def payouts_container(groups: list[tuple[int, list[dict]]], all_rows: list[dict], rows: list[ui.Item]) -> ui.Container:
    children: list[ui.Item] = [ui.TextDisplay("## Designer Payouts\n> Who needs paying, and for which orders.")]
    if not all_rows:
        children += [ui.Separator(), ui.TextDisplay("Nobody has an unpaid order right now.")]
    else:
        for max_lines in (10, 6, 3, 1, 0):
            blocks = [_designer_block(d, r, max_lines) for d, r in groups]
            if sum(len(b) for b in blocks) <= TEXT_BUDGET:
                break
        for block in blocks:
            children += [ui.Separator(), ui.TextDisplay(block)]
        total = sum(r["amount"] for r in all_rows)
        server = sum(r["server_cut"] for r in all_rows)
        designers = len({r["designer_id"] for r in all_rows})
        children += [ui.Separator(), ui.TextDisplay(
            f"{ARROW} **Total designer payouts:** {total:,} {ROBUX}\n"
            f"{ARROW} **Server earnings:** {server:,} {ROBUX}\n"
            f"{ARROW} **Total revenue:** {total + server:,} {ROBUX}\n"
            f"-# {designers} designer(s) awaiting payment · orders pay {DESIGNER_SHARE_PERCENT}%, packages pay "
            f"{PACKER_SHARE_PERCENT}% of what is left after Roblox's {ROBLOX_TAX_PERCENT}% cut."
        )]
    return ui.Container(*children, *rows, ui.Separator(), *footer_items())


def _split_lines(t: dict) -> str:
    return (
        f"{ARROW} **Orders:** {t['orders_owed']:,} {ROBUX} ({t['orders_count']})\n"
        f"{ARROW} **Packages:** {t['packages_owed']:,} {ROBUX} ({t['packages_count']})"
    )


def pay_designer_container(designer_id: int, rows: list[dict], buttons: list[ui.Item]) -> ui.Container:
    t = split_totals(rows)
    lines = [order_line(r) for r in rows[:15]]
    if len(rows) > 15:
        lines.append(f"-# ...and {len(rows) - 15} more.")
    return ui.Container(
        ui.TextDisplay(f"## Pay <@{designer_id}>\n{ARROW} **Total owed:** {t['total']:,} {ROBUX}\n{_split_lines(t)}"),
        ui.Separator(),
        ui.TextDisplay("\n".join(lines)),
        ui.Separator(),
        *buttons,
    )


def paid_designer_card(designer_id: int, rows: list[dict], total: int, by_id: int) -> ui.LayoutView:
    return text_card(
        f"## {DONE} Paid <@{designer_id}>\n{ARROW} **Paid out:** {total:,} {ROBUX}\n{_split_lines(split_totals(rows))}\n"
        f"-# {len(rows)} item(s) marked paid by <@{by_id}>"
    )


def completed_container(page_rows: list[dict], all_rows: list[dict], rows: list[ui.Item]) -> ui.Container:
    children: list[ui.Item] = [
        ui.TextDisplay(f"## {DONE} Completed Payouts\n> Orders that have already been paid."), ui.Separator(),
    ]
    if not all_rows:
        children.append(ui.TextDisplay("No orders have been paid yet."))
    else:
        lines = []
        for r in page_rows:
            package = " · from a package" if r.get("source") == "package" else ""
            lines.append(
                f"{ARROW} <@{r['designer_id']}> — **{r['amount']:,}** {ROBUX}\n"
                f"-# #{r['id']} {r['item']}{package} · marked by <@{r.get('paid_by')}> <t:{iso_ts(r.get('paid_at'))}:f>"
            )
        children += [
            ui.TextDisplay("\n".join(lines)),
            ui.Separator(),
            ui.TextDisplay(
                f"**Total paid out:** {sum(r['amount'] for r in all_rows):,} {ROBUX}\n-# {len(all_rows)} order(s) paid."
            ),
        ]
    return ui.Container(*children, *rows, ui.Separator(), *footer_items())


def balance_card(user_id: int, unpaid: list[dict], paid: list[dict]) -> ui.LayoutView:
    owed, earned = sum(r["amount"] for r in unpaid), sum(r["amount"] for r in paid)
    gross = sum(r["gross"] for r in unpaid + paid)
    children: list[ui.Item] = [ui.TextDisplay(
        f"## Balance\n-# <@{user_id}>\n\n"
        f"{ARROW} **Unpaid:** {owed:,} {ROBUX} ({len(unpaid)} order(s))\n"
        f"{ARROW} **Paid:** {earned:,} {ROBUX} ({len(paid)} order(s))\n"
        f"{ARROW} **Total earned:** {owed + earned:,} {ROBUX}\n"
        f"-# Their share of {gross:,} {ROBUX} in sales."
    )]
    if unpaid:
        children += [ui.Separator(), ui.TextDisplay(
            "**Awaiting payment:**\n" + "\n".join(order_line(r) for r in unpaid[:15])
        )]
    return card(*children, ui.Separator(), *footer_items())


def order_summary_card(unpaid: list[dict], paid: list[dict]) -> ui.LayoutView:
    owed, paid_out = sum(r["amount"] for r in unpaid), sum(r["amount"] for r in paid)
    return text_card(f"**Amount owed:** {owed}\n**Amount paid out:** {paid_out}\n**Total Earnings:** {owed + paid_out}")


def _reason(*parts: str | None) -> str:
    text = " · ".join(p for p in parts if p)
    return f"\n-# {text}" if text else ""


def credits_added_card(user_id: int, amount: int, balance: int, by_id: int, reason: str | None) -> ui.LayoutView:
    return text_card(
        f"## {DONE} Credits Added\n{ARROW} **User:** <@{user_id}>\n{ARROW} **Amount:** +{amount:,}R$\n"
        f"{ARROW} **New Balance:** {balance:,}R$\n{ARROW} **By:** <@{by_id}>{_reason(reason)}"
    )


def credits_removed_card(user_id: int, asked: int, removed: int, balance: int, by_id: int, reason: str | None) -> ui.LayoutView:
    short = f"Only had {removed:,}R$ to take." if removed < asked else None
    return text_card(
        f"## {CROSS} Credits Removed\n{ARROW} **User:** <@{user_id}>\n{ARROW} **Amount:** -{removed:,}R$\n"
        f"{ARROW} **New Balance:** {balance:,}R$\n{ARROW} **By:** <@{by_id}>{_reason(reason, short)}"
    )


def _viewing(user_id: int, own: bool) -> str:
    return "You're now viewing your credits." if own else f"You're now viewing the credits for <@{user_id}>."


def credit_balance_card(user_id: int, own: bool, credits: dict) -> ui.LayoutView:
    return text_card(
        f"## {CARD}Credit Balance\n{_viewing(user_id, own)}\n\n"
        f"**Available Credits:** {credits['balance']:,}R$\n**Past Credits:** {credits['spent']:,}R$"
    )


def credit_history_card(user_id: int, credits: dict, history: list[dict]) -> ui.LayoutView:
    labels = {"add": ("Added", "+"), "remove": ("Removed", "-"), "spend": ("Spent", "-")}
    lines = []
    for row in history:
        label, sign = labels[row["type"]]
        lines.append(f"{ARROW} **{label}** {sign}{row['amount']:,}R$ · <t:{iso_ts(row['at'])}:R>")
        by = f"by <@{row['by']}>" if row["type"] != "spend" and row.get("by") else None
        detail = " · ".join(p for p in (by, row.get("reason")) if p)
        if detail:
            lines.append(f"-# {detail}")
    return card(
        ui.TextDisplay(
            f"## {CARD}Credit History\nEvery recent credit change for <@{user_id}>.\n\n"
            f"**Available Credits:** {credits['balance']:,}R$\n**Past Credits:** {credits['spent']:,}R$"
        ),
        ui.Separator(),
        ui.TextDisplay("\n".join(lines) or "No credit changes yet."),
    )


def can_manage_payouts(member: discord.Member) -> bool:
    return member.guild_permissions.administrator or any(r.id == PAYOUT_MANAGE_ROLE_ID for r in member.roles)


class OrderLogView(ui.LayoutView):
    def __init__(self, row: dict | None = None, verdict: str | None = None):
        super().__init__(timeout=None)
        paid = ui.Button(custom_id="order_panel_marked_paid", style=discord.ButtonStyle.success,
                         label="Marked as paid" if row and row.get("paid") else "Mark as paid", disabled=bool(verdict))
        void = ui.Button(custom_id="order_panel_void_order", style=discord.ButtonStyle.danger,
                         label="Void order", disabled=bool(verdict))
        paid.callback = self.mark_paid
        void.callback = self.void
        buttons = ui.ActionRow(paid, void)
        self.add_item(order_log_container(row, verdict, [buttons]) if row else buttons)

    async def _order_id(self, interaction: discord.Interaction) -> str | None:
        if not can_manage_payouts(interaction.user):
            await interaction.response.send_message(view=text_card(NO_PERMISSION), ephemeral=True)
            return None
        found = ledger.get_order_by_log_message(interaction.message.id)
        if found is None:
            await interaction.response.send_message(view=text_card("Couldn't find this order's record."), ephemeral=True)
            return None
        await interaction.response.defer()
        return found[0]

    async def mark_paid(self, interaction: discord.Interaction):
        order_id = await self._order_id(interaction)
        if order_id is None:
            return
        row = await ledger.mark_order_paid(order_id, interaction.user.id)
        if row is None:
            return await interaction.followup.send(
                view=text_card(f"{CROSS} This order has already been decided."), ephemeral=True
            )
        await interaction.edit_original_response(
            view=OrderLogView(row, f"{DONE} Marked as paid by <@{interaction.user.id}>"),
            allowed_mentions=discord.AllowedMentions.none(),
        )

    async def void(self, interaction: discord.Interaction):
        order_id = await self._order_id(interaction)
        if order_id is None:
            return
        order = await ledger.delete_order(order_id)
        if order is None:
            return await interaction.followup.send(
                view=text_card(f"{CROSS} This order has already been decided."), ephemeral=True
            )
        await interaction.edit_original_response(
            view=OrderLogView(ledger.payout_row(order_id, order), f"{CROSS} Voided by <@{interaction.user.id}>"),
            allowed_mentions=discord.AllowedMentions.none(),
        )


def product_for(channel) -> str:
    category_id = getattr(channel, "category_id", None)
    return next((s["name"] for s in SERVICES.values() if s["category"] == category_id), "Order")


async def log_order(client: discord.Client, request: dict, channel) -> str:
    order = {
        "designer_id": request["set_by"],
        "customer_id": request["user_id"],
        "item": product_for(channel),
        "price": request["price"] + request.get("credits_paid", 0),
        "source": "payment",
        "created_by": client.user.id,
        "paid": False,
        "created_at": ledger.now_iso(),
    }
    order_id, _ = await post_order(client, order)
    ticket = store.get_ticket(channel.id) if channel is not None else None
    if ticket is not None:
        async with store.lock:
            ticket["logged_order_id"] = order_id
            store.save()
    return order_id


async def post_order(client: discord.Client, order: dict) -> tuple[str, str | None]:
    order_id = await ledger.add_order(order)
    log_url = None
    try:
        log_channel = client.get_channel(ORDER_LOG_CHANNEL_ID) or await client.fetch_channel(ORDER_LOG_CHANNEL_ID)
        message = await log_channel.send(
            view=OrderLogView(ledger.payout_row(order_id, order)), allowed_mentions=discord.AllowedMentions.none()
        )
        await ledger.update_order(order_id, log_message_id=message.id)
        log_url = message.jump_url
    except discord.HTTPException as e:
        print(f"Couldn't post order #{order_id} to the order log: {e}")
    return order_id, log_url


GONE = f"{CROSS} This order panel is no longer active. Run `/order panel` to start a new one."
PICKER_GONE = f"{CROSS} That order panel is no longer active. Run `/order panel` to start a new one."
FIELDS = ("designer_id", "customer_id", "item", "price")


def can_use_panel(member: discord.Member) -> bool:
    return member.guild_permissions.administrator or any(r.id == ORDER_PANEL_ROLE_ID for r in member.roles)


def is_complete(draft: dict) -> bool:
    return all(draft.get(field) is not None for field in FIELDS)


def earnings(draft: dict) -> int:
    if draft.get("price") is None:
        return 0
    return ledger.order_payout({"price": draft["price"]})


async def say_gone(interaction: discord.Interaction):
    if interaction.response.is_done():
        await interaction.followup.send(GONE, ephemeral=True)
    else:
        await interaction.response.send_message(GONE, ephemeral=True)


async def allowed(interaction: discord.Interaction) -> bool:
    if can_use_panel(interaction.user):
        return True
    await interaction.response.send_message(NO_PERMISSION, ephemeral=True)
    return False


class OrderPanelView(ui.LayoutView):
    def __init__(self, draft: dict | None = None):
        super().__init__(timeout=None)
        draft = draft or {}
        product = ui.Select(
            custom_id="order_panel_product",
            placeholder="Product Selection",
            min_values=1,
            max_values=1,
            options=[
                discord.SelectOption(label=name, value=name, default=draft.get("item") == name)
                for name in ORDER_PRODUCTS
            ],
        )
        designer = ui.Button(custom_id="order_panel_designer", style=discord.ButtonStyle.secondary, label="Designer")
        customer = ui.Button(custom_id="order_panel_customer", style=discord.ButtonStyle.secondary, label="Customer")
        price = ui.Button(custom_id="order_panel_price", style=discord.ButtonStyle.secondary, label="Price")
        create = ui.Button(
            custom_id="order_panel_create", style=discord.ButtonStyle.success, label="Create",
            disabled=not is_complete(draft),
        )
        product.callback = self.pick_product
        designer.callback = self.pick_designer
        customer.callback = self.pick_customer
        price.callback = self.set_price
        create.callback = self.create
        self.add_item(order_panel_container(
            draft, earnings(draft), [ui.ActionRow(product), ui.ActionRow(designer, customer, price, create)]
        ))

    async def pick_product(self, interaction: discord.Interaction):
        if not await allowed(interaction):
            return
        await interaction.response.defer()
        draft = await ledger.update_order_draft(interaction.message.id, item=interaction.data["values"][0])
        if draft is None:
            return await say_gone(interaction)
        await interaction.edit_original_response(
            view=OrderPanelView(draft), attachments=footer_files(), allowed_mentions=discord.AllowedMentions.none()
        )

    async def _pick_user(self, interaction: discord.Interaction, field: str, label: str):
        if not await allowed(interaction):
            return
        if ledger.get_order_draft(interaction.message.id) is None:
            return await say_gone(interaction)
        await interaction.response.send_message(
            f"Select the {label.lower()}:", view=UserPicker(interaction.message.id, field, label), ephemeral=True
        )

    async def pick_designer(self, interaction: discord.Interaction):
        await self._pick_user(interaction, "designer_id", "Designer")

    async def pick_customer(self, interaction: discord.Interaction):
        await self._pick_user(interaction, "customer_id", "Customer")

    async def set_price(self, interaction: discord.Interaction):
        if not await allowed(interaction):
            return
        if ledger.get_order_draft(interaction.message.id) is None:
            return await say_gone(interaction)
        await interaction.response.send_modal(PriceModal())

    async def create(self, interaction: discord.Interaction):
        if not await allowed(interaction):
            return
        draft = ledger.get_order_draft(interaction.message.id)
        if draft is None:
            return await say_gone(interaction)
        if not is_complete(draft):
            return await interaction.response.send_message(
                "Fill in Designer, Customer, Product, and Price before creating the order.", ephemeral=True
            )
        await interaction.response.defer()
        draft = await ledger.pop_order_draft(interaction.message.id)
        if draft is None:
            return await say_gone(interaction)

        order = {
            "designer_id": draft["designer_id"],
            "customer_id": draft["customer_id"],
            "item": draft["item"],
            "price": draft["price"],
            "created_by": interaction.user.id,
            "paid": False,
            "created_at": ledger.now_iso(),
        }
        _, log_url = await post_order(interaction.client, order)
        await interaction.edit_original_response(view=order_created_card(log_url), attachments=[])


class UserPicker(ui.View):
    def __init__(self, panel_id: int, field: str, label: str):
        super().__init__(timeout=120)
        self.panel_id, self.field, self.label = panel_id, field, label
        select = ui.UserSelect(placeholder=f"Select the {label.lower()}", min_values=1, max_values=1)
        select.callback = self.picked
        self.select = select
        self.add_item(select)

    async def picked(self, interaction: discord.Interaction):
        user = self.select.values[0]
        draft = await ledger.update_order_draft(self.panel_id, **{self.field: user.id})
        if draft is None:
            return await interaction.response.edit_message(content=PICKER_GONE, view=None)
        await interaction.response.edit_message(
            content=f"Set **{self.label}** to <@{user.id}>.", view=None, allowed_mentions=discord.AllowedMentions.none()
        )
        try:
            panel = await interaction.channel.fetch_message(self.panel_id)
            await panel.edit(
                view=OrderPanelView(draft), attachments=footer_files(), allowed_mentions=discord.AllowedMentions.none()
            )
        except discord.HTTPException as e:
            print(f"Couldn't refresh order panel {self.panel_id}: {e}")


class PriceModal(ui.Modal):
    def __init__(self):
        super().__init__(title="Set Price")
        self.price = ui.TextInput(placeholder="e.g. 500", max_length=10, required=True)
        self.add_item(ui.Label(text="Price", component=self.price))

    async def on_submit(self, interaction: discord.Interaction):
        typed = self.price.value.replace(",", "").strip()
        if not typed.isdigit():
            return await interaction.response.send_message("Price must be a whole number.", ephemeral=True)
        await interaction.response.defer()
        draft = await ledger.update_order_draft(interaction.message.id, price=int(typed))
        if draft is None:
            return await say_gone(interaction)
        await interaction.edit_original_response(
            view=OrderPanelView(draft), attachments=footer_files(), allowed_mentions=discord.AllowedMentions.none()
        )


ALREADY_PAID = f"{CROSS} This payment has already been confirmed."


class PaymentView(ui.LayoutView):
    def __init__(self, request: dict | None = None):
        super().__init__(timeout=None)
        claim = ui.Button(custom_id="payment_claim_purchase", style=discord.ButtonStyle.success, label="Claim Purchase")
        credits = ui.Button(
            custom_id="payment_purchase_credits", style=discord.ButtonStyle.primary, label="Purchase with Credits",
            emoji=discord.PartialEmoji(name="ui_card", id=CARD_ID) if CARD_ID else None,
        )
        claim.callback = self.claim
        credits.callback = self.pay_with_credits
        buttons = ui.ActionRow(claim, credits)
        if request is None:
            self.add_item(buttons)
            return
        for item in payment_items(request, [buttons]):
            self.add_item(item)

    async def _request(self, interaction: discord.Interaction) -> dict | None:
        request = ledger.get_payment_request(interaction.message.id)
        if request is None:
            text = f"{CROSS} This payment is no longer active. Run `/payment setprice` again."
        elif interaction.user.id != request["user_id"]:
            text = f"{CROSS} Only <@{request['user_id']}> can pay this."
        elif request.get("paid"):
            text = ALREADY_PAID
        else:
            return request
        await interaction.response.send_message(
            view=text_card(text), ephemeral=True, allowed_mentions=discord.AllowedMentions.none()
        )
        return None

    async def pay_with_credits(self, interaction: discord.Interaction):
        request = await self._request(interaction)
        if request is None:
            return
        user, price = interaction.user, request["price"]
        balance = ledger.get_credits(user.id)["balance"]
        if balance <= 0:
            return await interaction.response.send_message(view=text_card(
                f"{CROSS} You have no credits to put towards this. It costs **{price:,}R$**."
            ), ephemeral=True)
        await interaction.response.defer(ephemeral=True, thinking=True)
        reply = interaction.edit_original_response

        paying = min(balance, price)
        balance = await ledger.spend_credits(user.id, paying, f"Payment for {request['item']}")
        if balance is None:
            return await reply(view=text_card(f"{CROSS} Your credits changed while that was going through, try again."))

        if paying >= price:
            claimed = await ledger.claim_payment_request(interaction.message.id, "credits")
            if claimed is None:
                await ledger.add_credits(user.id, paying, None, "Refund, already paid")
                return await reply(view=text_card(ALREADY_PAID))
            await reply(view=receipt_card(claimed, paying, balance))
            return await confirmed(interaction, claimed)

        remaining = price - paying
        repriced = await set_collectible_price(PAYMENT_ITEMS[request["item"]]["collectible_id"], remaining)
        request = await ledger.update_payment_request(
            interaction.message.id, price=remaining, credits_paid=request.get("credits_paid", 0) + paying
        )
        await reply(view=part_paid_card(request["item"], paying, remaining, balance, repriced))
        try:
            await interaction.message.edit(
                view=PaymentView(request), attachments=footer_files(), allowed_mentions=discord.AllowedMentions.none()
            )
        except discord.HTTPException as e:
            print(f"Couldn't redraw payment card {interaction.message.id}: {e}")

    async def claim(self, interaction: discord.Interaction):
        request = await self._request(interaction)
        if request is None:
            return
        await interaction.response.send_message(
            view=text_card(f"{LOADING} Currently looking up recent payments..."), ephemeral=True
        )
        reply = interaction.edit_original_response
        user = interaction.user

        roblox_id, problem = await linked_roblox_id(user.id, interaction.guild.id)
        if problem:
            return await reply(view=text_card(problem))

        try:
            sales = await get_group_sales(ROBLOX_GROUP_ID, limit=100)
        except RobloxError as e:
            print(f"Payment claim couldn't read group sales: {e}")
            return await reply(view=text_card(f"{CROSS} I couldn't reach Roblox to check your purchase, try again in a bit."))

        cutoff = time.time() - PURCHASE_CLAIM_HOURS * 3600
        claimed = ledger.claimed_sales()
        matches = [
            s for s in sales
            if str(s["details"]["id"]) == str(request["asset_id"])
            and str(s["agent"]["id"]) == str(roblox_id)
            and _created(s) >= cutoff
            and s["idHash"] not in claimed
        ]
        if not matches:
            return await reply(view=text_card(
                f"{CROSS} No purchase found on your linked Roblox account for this item.\n"
                "-# If you just bought it, wait a minute and try again. If you bought it on a different account, "
                "reverify with Dock first."
            ))
        sale = max(matches, key=_created)

        paid = await ledger.claim_payment_request(interaction.message.id, "roblox")
        if paid is None:
            return await reply(view=text_card(ALREADY_PAID))
        await ledger.add_claimed_sale(sale["idHash"])
        await reply(view=receipt_card(paid, paid["price"], None))
        await confirmed(interaction, paid)


def _created(sale: dict) -> float:
    return datetime.fromisoformat(sale["created"].replace("Z", "+00:00")).timestamp()


async def linked_roblox_id(user_id: int, guild_id: int) -> tuple[str | None, str | None]:
    link = store.roblox_links.get(str(user_id))
    if link:
        return link["roblox_id"], None
    try:
        roblox_id = await lookup_roblox_id(user_id, guild_id)
    except DockRateLimited as e:
        if e.retry_after:
            return None, f"{CROSS} Verification is busy right now, try again in {e.retry_after} seconds."
        return None, f"{CROSS} You are currently being ratelimited."
    except DockError:
        return None, f"{CROSS} Something went wrong talking to Dock, try again in a bit."
    if not roblox_id:
        return None, (
            f"{CROSS} You aren't verified with Dock yet, so we can't check your purchase.\n"
            "-# Verify your Roblox account first, then press Claim Purchase again."
        )
    username = await get_username(roblox_id)
    async with store.lock:
        store.roblox_links[str(user_id)] = {"roblox_id": str(roblox_id), "username": username}
        store.save()
    return str(roblox_id), None


async def confirmed(interaction: discord.Interaction, request: dict):
    card, channel = interaction.message, interaction.channel
    try:
        await card.edit(view=paid_card(request), attachments=footer_files(),
                        allowed_mentions=discord.AllowedMentions.none())
    except discord.HTTPException as e:
        print(f"Couldn't mark payment card {card.id} as paid: {e}")

    designer_id, buyer_id = request["set_by"], request["user_id"]
    try:
        if designer_id == buyer_id:
            await channel.send(f"{DONE} <@{buyer_id}>'s payment has gone through.",
                               allowed_mentions=discord.AllowedMentions.none())
        else:
            await channel.send(
                f"{DONE} <@{designer_id}> — <@{buyer_id}> has paid in full for this order. You're clear to start work.",
                allowed_mentions=discord.AllowedMentions(users=[discord.Object(designer_id)]),
            )
    except discord.HTTPException as e:
        print(f"Couldn't announce payment {card.id}: {e}")

    await log_order(interaction.client, request, channel)


class Payment(commands.GroupCog, group_name="payment", group_description="Payments"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    async def cog_load(self):
        self.bot.add_view(PaymentView())
        self.bot.add_view(OrderLogView())

    @app_commands.command(name="setprice", description="Change the price of a payment")
    @app_commands.guild_only()
    @app_commands.describe(price="The price in Robux", user="Who is paying")
    async def setprice(self, interaction: discord.Interaction, price: app_commands.Range[int, 0, 1_000_000],
                       user: discord.Member):
        member = interaction.user
        if not (member.guild_permissions.administrator or any(r.id == PAYMENT_SETPRICE_ROLE_ID for r in member.roles)):
            return await send_denied(interaction, NO_PERMISSION)
        await interaction.response.defer(ephemeral=True, thinking=True)

        item = await ledger.hold_payment_item(list(PAYMENT_ITEMS), member.id, PAYMENT_HOLD_MINUTES)
        if item is None:
            return await interaction.followup.send(
                f"Every payment item is in use right now. Try again in {PAYMENT_HOLD_MINUTES} minutes.", ephemeral=True
            )
        info = PAYMENT_ITEMS[item]
        original_price = await get_item_price({"id": info["asset_id"]})
        try:
            await reprice_collectible(info["collectible_id"], price)
        except RobloxRateLimited:
            await ledger.release_payment_item(item)
            return await interaction.followup.send("You are currently being ratelimited.", ephemeral=True)
        except RobloxError as e:
            await ledger.release_payment_item(item)
            return await interaction.followup.send(f"Failed to update **{item}**: {e}", ephemeral=True)

        request = {
            "item": item, "asset_id": info["asset_id"], "price": price, "original_price": original_price,
            "link": f"https://www.roblox.com/catalog/{info['asset_id']}/{item.replace(' ', '-')}",
            "user_id": user.id,
            "set_by": member.id,
            "created_at": ledger.now_iso(), "paid": False,
        }
        card = await interaction.channel.send(
            view=PaymentView(request), files=footer_files(),
            allowed_mentions=discord.AllowedMentions(users=[user], roles=False, everyone=False),
        )
        await ledger.create_payment_request(card.id, request)
        await interaction.followup.send(f"Payment set up for {user.mention}: {card.jump_url}", ephemeral=True)


DESIGNERS_PER_PAGE = 6
COMPLETED_PER_PAGE = 12
NONE = discord.AllowedMentions.none()


def can_view_payouts(member: discord.Member) -> bool:
    return member.guild_permissions.administrator or any(r.id == PAYOUT_VIEW_ROLE_ID for r in member.roles)


def _pages(count: int, size: int) -> int:
    return max(1, -(-count // size))


def _nav(prefix: str, page: int, pages: int, previous, following) -> ui.ActionRow:
    back = ui.Button(custom_id=f"{prefix}previous", style=discord.ButtonStyle.secondary, label="Previous", disabled=page == 0)
    count = ui.Button(custom_id=f"{prefix}page", style=discord.ButtonStyle.secondary, label=f"{page + 1}/{pages}", disabled=True)
    forward = ui.Button(custom_id=f"{prefix}next", style=discord.ButtonStyle.secondary, label="Forward",
                        disabled=page >= pages - 1)
    back.callback, forward.callback = previous, following
    return ui.ActionRow(back, count, forward)


class PayoutsView(ui.LayoutView):
    def __init__(self, guild: discord.Guild, page: int = 0):
        super().__init__(timeout=900)
        self.guild = guild
        rows = ledger.unpaid_rows()
        groups = group_by_designer(rows)
        pages = _pages(len(groups), DESIGNERS_PER_PAGE)
        self.page = min(max(page, 0), pages - 1)
        start = self.page * DESIGNERS_PER_PAGE

        controls: list[ui.Item] = []
        if groups:
            pick = ui.Select(
                custom_id="payouts_pick_designer", placeholder="Pay a designer everything they are owed",
                min_values=1, max_values=1,
                options=[
                    discord.SelectOption(
                        label=self._name(designer_id)[:100], value=str(designer_id),
                        description=f"{sum(r['amount'] for r in owed):,} owed · {len(owed)} item(s)",
                    )
                    for designer_id, owed in groups[:25]
                ],
            )
            pick.callback = self.pick
            controls.append(ui.ActionRow(pick))
        controls.append(_nav("payouts_", self.page, pages, self.previous, self.following))
        self.add_item(payouts_container(groups[start:start + DESIGNERS_PER_PAGE], rows, controls))

    def _name(self, user_id: int) -> str:
        member = self.guild.get_member(user_id)
        return member.display_name if member else f"User {user_id}"

    async def _turn(self, interaction: discord.Interaction, page: int):
        await interaction.response.edit_message(
            view=PayoutsView(self.guild, page), attachments=footer_files(), allowed_mentions=NONE
        )

    async def previous(self, interaction: discord.Interaction):
        await self._turn(interaction, self.page - 1)

    async def following(self, interaction: discord.Interaction):
        await self._turn(interaction, self.page + 1)

    async def pick(self, interaction: discord.Interaction):
        if not can_manage_payouts(interaction.user):
            return await interaction.response.send_message(view=text_card(NO_PERMISSION), ephemeral=True)
        designer_id = int(interaction.data["values"][0])
        rows = ledger.unpaid_rows(designer_id)
        if not rows:
            return await interaction.response.send_message(
                view=text_card(f"{CROSS} <@{designer_id}> has nothing left to pay."), ephemeral=True, allowed_mentions=NONE
            )
        await interaction.response.send_message(view=PayDesignerView(designer_id, rows), ephemeral=True, allowed_mentions=NONE)


class PayDesignerView(ui.LayoutView):
    def __init__(self, designer_id: int, rows: list[dict]):
        super().__init__(timeout=900)
        self.designer_id = designer_id
        confirm = ui.Button(custom_id="payouts_confirm_all", style=discord.ButtonStyle.success, label="Mark all paid")
        confirm.callback = self.confirm
        self.add_item(pay_designer_container(designer_id, rows, [ui.ActionRow(confirm)]))

    async def confirm(self, interaction: discord.Interaction):
        if not can_manage_payouts(interaction.user):
            return await interaction.response.send_message(view=text_card(NO_PERMISSION), ephemeral=True)
        await interaction.response.defer()
        result = await ledger.mark_all_paid(self.designer_id, interaction.user.id)
        if not result["paid"]:
            view = text_card(f"{CROSS} Nothing was left to pay -- someone may have just marked it.")
        else:
            view = paid_designer_card(self.designer_id, result["paid"], result["total"], interaction.user.id)
        await interaction.edit_original_response(view=view, allowed_mentions=NONE)


class CompletedView(ui.LayoutView):
    def __init__(self, page: int = 0):
        super().__init__(timeout=900)
        rows = sorted(ledger.paid_rows(), key=lambda r: r.get("paid_at") or "", reverse=True)
        pages = _pages(len(rows), COMPLETED_PER_PAGE)
        self.page = min(max(page, 0), pages - 1)
        start = self.page * COMPLETED_PER_PAGE
        nav = _nav("payouts_completed_", self.page, pages, self.previous, self.following)
        self.add_item(completed_container(rows[start:start + COMPLETED_PER_PAGE], rows, [nav]))

    async def _turn(self, interaction: discord.Interaction, page: int):
        await interaction.response.edit_message(view=CompletedView(page), attachments=footer_files(), allowed_mentions=NONE)

    async def previous(self, interaction: discord.Interaction):
        await self._turn(interaction, self.page - 1)

    async def following(self, interaction: discord.Interaction):
        await self._turn(interaction, self.page + 1)


class Payouts(commands.GroupCog, group_name="payouts", group_description="Designer payouts"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="view", description="See who needs paying and how much")
    @app_commands.guild_only()
    async def view(self, interaction: discord.Interaction):
        if not can_view_payouts(interaction.user):
            return await send_denied(interaction, NO_PERMISSION)
        await interaction.response.defer()
        await interaction.followup.send(view=PayoutsView(interaction.guild), files=footer_files(), allowed_mentions=NONE)

    @app_commands.command(name="complete", description="See orders that have already been paid")
    @app_commands.guild_only()
    async def complete(self, interaction: discord.Interaction):
        if not can_view_payouts(interaction.user):
            return await send_denied(interaction, NO_PERMISSION)
        await interaction.response.defer()
        await interaction.followup.send(view=CompletedView(), files=footer_files(), allowed_mentions=NONE)


class Balance(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="balance", description="See a designer's order earnings")
    @app_commands.guild_only()
    @app_commands.describe(user="Whose balance to see (defaults to you)")
    async def balance(self, interaction: discord.Interaction, user: discord.Member | None = None):
        target = user or interaction.user
        if target.id != interaction.user.id and not can_view_payouts(interaction.user):
            return await send_denied(interaction, NO_PERMISSION)
        await interaction.response.defer(ephemeral=True)
        await interaction.followup.send(
            view=balance_card(target.id, ledger.unpaid_rows(target.id), ledger.paid_rows(target.id)),
            files=footer_files(), ephemeral=True, allowed_mentions=NONE,
        )


def _choices(rows: list[dict], current: str, empty: str) -> list[app_commands.Choice[str]]:
    choices = [
        app_commands.Choice(name=f"#{r['id']} · {r['item']} · {r['amount']:,}"[:100], value=str(r["id"]))
        for r in rows
    ]
    choices = [c for c in choices if current.lower() in c.name.lower()][:25]
    return choices or [app_commands.Choice(name=empty, value="0")]


def _picked_user_id(interaction: discord.Interaction) -> int | None:
    user = getattr(interaction.namespace, "user", None)
    if user is None:
        return None
    return getattr(user, "id", None) or (int(user) if str(user).isdigit() else None)


class AddPayment(commands.GroupCog, group_name="add", group_description="Add"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="payment", description="Mark one of a designer's orders as paid")
    @app_commands.guild_only()
    @app_commands.describe(user="The designer", payment="One of their unpaid orders")
    async def payment(self, interaction: discord.Interaction, user: discord.Member, payment: str):
        if not can_manage_payouts(interaction.user):
            return await send_denied(interaction, NO_PERMISSION)
        if not payment.isdigit() or payment == "0":
            return await interaction.response.send_message(f"{CROSS} Pick one of their orders from the list.", ephemeral=True)
        await interaction.response.defer()
        order = ledger.get_order(payment)
        row = await ledger.mark_order_paid(payment, interaction.user.id) if order and order["designer_id"] == user.id else None
        if row is None:
            return await interaction.followup.send(f"{CROSS} Order **#{payment}** doesn't exist or is already paid.", ephemeral=True)
        await interaction.followup.send(view=text_card(
            f"{DONE} Marked **#{row['id']} {row['item']}** as paid to <@{user.id}> — **{row['amount']:,}** {ROBUX}\n"
            f"-# Paid by <@{interaction.user.id}>"
        ), allowed_mentions=NONE)

    @payment.autocomplete("payment")
    async def _unpaid(self, interaction: discord.Interaction, current: str):
        user_id = _picked_user_id(interaction)
        if user_id is None:
            return [app_commands.Choice(name="Pick a user first", value="0")]
        return _choices(ledger.unpaid_rows(user_id), current, "No unpaid orders")


class RemovePayment(commands.GroupCog, group_name="remove", group_description="Remove"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="payment", description="Undo a payment on a designer's order")
    @app_commands.guild_only()
    @app_commands.describe(user="The designer", payment="One of their paid orders")
    async def payment(self, interaction: discord.Interaction, user: discord.Member, payment: str):
        if not can_manage_payouts(interaction.user):
            return await send_denied(interaction, NO_PERMISSION)
        if not payment.isdigit() or payment == "0":
            return await interaction.response.send_message(
                f"{CROSS} Pick one of their paid orders from the list.", ephemeral=True
            )
        await interaction.response.defer()
        order = ledger.get_order(payment)
        row = await ledger.unmark_order_paid(payment) if order and order["designer_id"] == user.id else None
        if row is None:
            return await interaction.followup.send(
                f"{CROSS} Order **#{payment}** doesn't exist or isn't marked paid.", ephemeral=True
            )
        await interaction.followup.send(view=text_card(
            f"{DONE} Reopened **#{row['id']} {row['item']}** for <@{user.id}> — **{row['amount']:,}** {ROBUX} is unpaid again."
        ), allowed_mentions=NONE)

    @payment.autocomplete("payment")
    async def _paid(self, interaction: discord.Interaction, current: str):
        user_id = _picked_user_id(interaction)
        if user_id is None:
            return [app_commands.Choice(name="Pick a user first", value="0")]
        return _choices(ledger.paid_rows(user_id), current, "No paid orders")


def _can_manage(member: discord.Member) -> bool:
    return member.guild_permissions.administrator or any(r.id == CREDIT_MANAGE_ROLE_ID for r in member.roles)


class Credit(commands.GroupCog, group_name="credit", group_description="Credits"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="add", description="Add credits to a user")
    @app_commands.guild_only()
    async def add(self, interaction: discord.Interaction, user: discord.Member,
                  amount: app_commands.Range[int, 1, 10_000_000], reason: app_commands.Range[str, 1, 200] | None = None):
        if not _can_manage(interaction.user):
            return await send_denied(interaction, NO_PERMISSION)
        if user.bot:
            return await interaction.response.send_message(f"{CROSS} Bots can't hold credits.", ephemeral=True)
        await interaction.response.defer()
        balance = await ledger.add_credits(user.id, amount, interaction.user.id, reason)
        await interaction.followup.send(
            view=credits_added_card(user.id, amount, balance, interaction.user.id, reason), allowed_mentions=NONE
        )

    @app_commands.command(name="remove", description="Remove credits from a user")
    @app_commands.guild_only()
    async def remove(self, interaction: discord.Interaction, user: discord.Member,
                     amount: app_commands.Range[int, 1, 10_000_000], reason: app_commands.Range[str, 1, 200] | None = None):
        if not _can_manage(interaction.user):
            return await send_denied(interaction, NO_PERMISSION)
        if ledger.get_credits(user.id)["balance"] <= 0:
            return await interaction.response.send_message(
                f"{CROSS} <@{user.id}> has no credits to remove.", ephemeral=True, allowed_mentions=NONE
            )
        await interaction.response.defer()
        result = await ledger.remove_credits(user.id, amount, interaction.user.id, reason)
        await interaction.followup.send(
            view=credits_removed_card(user.id, amount, result["removed"], result["balance"], interaction.user.id, reason),
            allowed_mentions=NONE,
        )

    @app_commands.command(name="view", description="View a user's credit balance")
    @app_commands.guild_only()
    async def view(self, interaction: discord.Interaction, user: discord.Member | None = None):
        target = user or interaction.user
        await interaction.response.send_message(
            view=credit_balance_card(target.id, target.id == interaction.user.id, ledger.get_credits(target.id)),
            allowed_mentions=NONE,
        )

    @app_commands.command(name="history", description="View a user's credit transaction history")
    @app_commands.guild_only()
    async def history(self, interaction: discord.Interaction, user: discord.Member | None = None):
        target = user or interaction.user
        await interaction.response.send_message(
            view=credit_history_card(target.id, ledger.get_credits(target.id), ledger.get_credit_history(target.id, 10)),
            allowed_mentions=NONE,
        )


async def setup(bot: commands.Bot):
    await bot.add_cog(Credit(bot))
    await bot.add_cog(Payment(bot))
    for cog in (Payouts, Balance, AddPayment, RemovePayment):
        await bot.add_cog(cog(bot))
