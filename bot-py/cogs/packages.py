import asyncio
import io
import random
import time
from datetime import datetime
from pathlib import Path

import discord
from discord import app_commands, ui
from discord.ext import commands, tasks

import ledger
from config import (
    ARROW, BOX, BOX_EMOJI, CONTEXT, CROSS, CROSS_EMOJI, DENY, DONE, DONE_EMOJI, EDIT_EMOJI, FOOTER_PATH, GIFT, LOADING,
    NO_PERMS, PACKAGE_ANNOUNCE_CHANNEL_ID, PACKAGE_BANNER_PATH, PACKAGE_DASHBOARD_CHANNEL_ID, PACKAGE_FILE_CHANNEL_ID,
    PACKAGE_FORUM_IDS, PACKAGE_FORUM_TAGS, PACKAGE_MAX_FILE_BYTES, PACKAGE_PANEL_CHANNEL_ID, PACKAGE_PAYMENT_ITEMS,
    PACKAGE_RESERVATION_MINUTES, PACKAGE_REVIEW_CHANNEL_ID, PACKAGE_REVIEW_ROLE_IDS, PACKAGE_SOLD_LOG_CHANNEL_ID,
    PACKAGE_TEST_USER_IDS, PACKAGE_TYPES, PACKAGE_TYPE_ROLE_IDS, PACKER_APPLICATION_LOG_CHANNEL_ID,
    PACKER_APPLICATION_PING_ROLE_IDS, PACKER_APPLICATION_REVIEW_ROLE_IDS, PACKER_BANNER_PATH, PACKER_ROLE_ID, PACKER_SHARE_PERCENT, PARTY,
    ROBLOX_GROUP_ID, SUPPORT_CHANNEL_URL, VERIFY_EMOJI, emoji,
)
from ledger import net_after_tax
from roblox import (
    DockError, RobloxError, create_session, get_group_sales, get_roblox_account, get_username, lookup_roblox_id,
    profile_url, set_collectible_price,
)
from storage import store
from utils import big_separator, card_media, download, send_denied, text_card


HOLD_SECONDS = PACKAGE_RESERVATION_MINUTES * 60
CLOCK_SKEW_SECONDS = 10


def packer_cut(net: int) -> int:
    return ledger.designer_share(net, PACKER_SHARE_PERCENT)


def new_package_id() -> str:
    while True:
        package_id = str(random.randint(100000, 999999))
        if package_id not in store.data["packages"]:
            return package_id


def display_id(package: dict) -> str:
    return f"PKG-{package['id']}"


def get_package(package_id) -> dict | None:
    return store.data["packages"].get(str(package_id).upper().removeprefix("PKG-").lstrip("#"))


def find_package(**match) -> dict | None:
    for package in store.data["packages"].values():
        if all(package.get(k) == v for k, v in match.items()):
            return package
    return None


def listed_count() -> int:
    return sum(1 for p in store.data["packages"].values() if p["status"] == "accepted")


def packages_of(user_id: int) -> list[dict]:
    return [p for p in store.data["packages"].values() if p["packer_id"] == user_id and p["status"] != "sold"]


def can_review_packages(member: discord.Member) -> bool:
    return member.guild_permissions.administrator or any(r.id in PACKAGE_REVIEW_ROLE_IDS for r in member.roles)


def can_review_type(member: discord.Member, package_type: str) -> bool:
    held = {t for t, role_id in PACKAGE_TYPE_ROLE_IDS.items() if any(r.id == role_id for r in member.roles)}
    return not held or package_type in held


async def claim_status(record: dict, expected: str, new: str, **fields) -> bool:
    async with store.lock:
        if record.get("status") != expected:
            return False
        record["status"] = new
        record.update(fields)
        store.save()
        return True


async def fetch_stored_file(client: discord.Client, message_id: int | None) -> discord.File | None:
    if not message_id:
        return None
    try:
        channel = client.get_channel(PACKAGE_FILE_CHANNEL_ID) or await client.fetch_channel(PACKAGE_FILE_CHANNEL_ID)
        message = await channel.fetch_message(message_id)
        if not message.attachments:
            return None
        return await message.attachments[0].to_file()
    except discord.HTTPException:
        return None


async def reupload_attachments(message: discord.Message) -> list[discord.File]:
    fresh = await message.channel.fetch_message(message.id)
    files = [await a.to_file() for a in fresh.attachments if a.filename != "footer.png"]
    have = {f.filename for f in files}
    for name, url in (await card_media(message)).items():
        if name != "footer.png" and name not in have:
            data = await download(url)
            if data:
                files.append(discord.File(io.BytesIO(data), name))
                have.add(name)
    return files + [footer_file()]


def footer_file() -> discord.File:
    return discord.File(FOOTER_PATH, "footer.png")


def package_files(banner_path: Path = PACKAGE_BANNER_PATH) -> list[discord.File]:
    banner = [discord.File(banner_path, banner_path.name)] if banner_path.exists() else []
    return banner + [footer_file()]


def payment_item(asset_id) -> dict:
    return next(i for i in PACKAGE_PAYMENT_ITEMS if str(i["asset_id"]) == str(asset_id))


def _drop_expired_holds(now: float) -> bool:
    holds = store.data["package_holds"]
    expired = [asset for asset, hold in holds.items() if hold["expires_at"] <= now]
    for asset in expired:
        del holds[asset]
    return bool(expired)


def hold_for(user_id: int) -> dict | None:
    now = time.time()
    for hold in store.data["package_holds"].values():
        if hold["user_id"] == user_id and hold["expires_at"] > now:
            return hold
    return None


async def reserve_item(
    user_id: int, package_id: str, owner_id: int, roblox_id: str, roblox_name: str | None, exclusive: bool = False
):
    async with store.lock:
        now = time.time()
        holds = store.data["package_holds"]
        _drop_expired_holds(now)
        for asset, hold in list(holds.items()):
            if hold["user_id"] == user_id:
                del holds[asset]
        rival = [h for h in holds.values() if h["package_id"] == package_id]
        if exclusive and rival:
            store.save()
            return None, min(h["expires_at"] for h in rival)
        free = [i for i in PACKAGE_PAYMENT_ITEMS if str(i["asset_id"]) not in holds]
        if not free:
            store.save()
            return None, min(h["expires_at"] for h in holds.values())
        item = free[0]
        hold = {
            "asset_id": item["asset_id"],
            "collectible_id": item["collectible_id"],
            "user_id": user_id,
            "owner_id": owner_id,
            "package_id": package_id,
            "roblox_id": str(roblox_id),
            "roblox_name": roblox_name,
            "started_at": now,
            "expires_at": now + HOLD_SECONDS,
        }
        holds[str(item["asset_id"])] = hold
        store.save()
        return hold, None


async def release_hold(user_id: int | None = None, package_id: str | None = None):
    async with store.lock:
        holds = store.data["package_holds"]
        for asset, hold in list(holds.items()):
            if (user_id is not None and hold["user_id"] == user_id) or (
                package_id is not None and hold["package_id"] == package_id
            ):
                del holds[asset]
        store.save()


async def expire_holds():
    async with store.lock:
        if _drop_expired_holds(time.time()):
            store.save()


def _created_ts(txn: dict) -> float:
    return datetime.fromisoformat(txn["created"].replace("Z", "+00:00")).timestamp()


async def find_purchase(hold: dict) -> dict | None:
    try:
        sales = await get_group_sales(ROBLOX_GROUP_ID, limit=100)
    except RobloxError as e:
        print(f"Couldn't read group transactions: {e}")
        return None
    claimed = set(store.data["package_claimed_txns"])
    matches = [
        s for s in sales
        if str(s["details"]["id"]) == str(hold["asset_id"])
        and str(s["agent"]["id"]) == hold["roblox_id"]
        and _created_ts(s) >= hold["started_at"] - CLOCK_SKEW_SECONDS
        and s["idHash"] not in claimed
    ]
    return min(matches, key=_created_ts) if matches else None


async def claim_transaction(id_hash: str) -> bool:
    async with store.lock:
        claimed = store.data["package_claimed_txns"]
        if id_hash in claimed:
            return False
        claimed.append(id_hash)
        store.save()
        return True


class Delivery:
    DELIVERED = "delivered"
    BUYER_DMS_CLOSED = "buyer_dms_closed"
    RECIPIENT_DMS_CLOSED = "recipient_dms_closed"
    FILE_MISSING = "file_missing"


async def deliver(
    client: discord.Client,
    package: dict,
    buyer: discord.abc.User,
    owner: discord.abc.User,
    paid_net: int | None = None,
    txn_id: str | None = None,
    as_gift: bool = False,
    test: bool = False,
) -> str:

    key = str(owner.id)
    new_sale = False
    async with store.lock:
        owners = package.setdefault("owners", {})
        if paid_net is not None and key not in owners:
            new_sale = True
            owners[key] = {"buyer_id": buyer.id, "delivered": False, "bought_at": int(time.time())}
            package.setdefault("sales", []).append({
                "buyer_id": buyer.id, "owner_id": owner.id, "price": package["price"], "net": paid_net,
                "txn": txn_id, "at": int(time.time()),
            })
            if package["one_time"]:
                package["status"] = "sold"
        store.save()

    zip_file = await fetch_stored_file(client, package.get("file_message_id"))
    if zip_file is None:
        result = Delivery.FILE_MISSING
    else:
        try:
            await owner.send(view=receipt_card(package, buyer, owner, zip_file.filename, as_gift), file=zip_file)
            result = Delivery.DELIVERED
        except discord.HTTPException:
            result = Delivery.BUYER_DMS_CLOSED if owner.id == buyer.id else Delivery.RECIPIENT_DMS_CLOSED

    async with store.lock:
        if key in package.get("owners", {}):
            package["owners"][key]["delivered"] = result == Delivery.DELIVERED
        store.save()

    if new_sale:
        await _after_sale(client, package, buyer, owner, paid_net, txn_id, test)
    if result == Delivery.DELIVERED and package["status"] == "sold":
        await _mark_listing_sold(client, package)
    return result


async def _safely(label: str, coro):
    try:
        await coro
    except Exception as e:
        print(f"Package side effect '{label}' failed: {e!r}")


async def announce_purchase(client: discord.Client, package: dict, buyer, owner):
    channel = client.get_channel(PACKAGE_ANNOUNCE_CHANNEL_ID) or await client.fetch_channel(PACKAGE_ANNOUNCE_CHANNEL_ID)
    await channel.send(view=announce_card(package, buyer, owner), file=footer_file(),
                       allowed_mentions=discord.AllowedMentions(users=True))


async def dm_packer_sold(client: discord.Client, package: dict, buyer, owner):
    packer = client.get_user(package["packer_id"]) or await client.fetch_user(package["packer_id"])
    await packer.send(view=packer_sold_card(package, buyer, owner), file=footer_file(),
                      allowed_mentions=discord.AllowedMentions.none())


async def _after_sale(client, package, buyer, owner, paid_net: int, txn_id: str | None, test: bool = False):
    async def log():
        if package["one_time"]:
            channel = client.get_channel(PACKAGE_SOLD_LOG_CHANNEL_ID)
            view = sold_card(package, buyer, owner, paid_net)
        else:
            channel = client.get_channel(PACKAGE_REVIEW_CHANNEL_ID)
            view = purchase_log_card(package, buyer, owner, paid_net)
        await channel.send(view=view, file=footer_file(), allowed_mentions=discord.AllowedMentions.none())

    async def book_cut():
        await ledger.add_order({
            "designer_id": package["packer_id"],
            "customer_id": buyer.id,
            "item": f"Package: {package['name']}",
            "price": package["price"],
            "share_percent": PACKER_SHARE_PERCENT,
            "source": "package",
            "package_id": package["id"],
            "created_by": buyer.id,
            "paid": False,
            "created_at": ledger.now_iso(),
        })

    if not test:
        await _safely("book packer cut", book_cut())
    await _safely("dm packer", dm_packer_sold(client, package, buyer, owner))
    await _safely("announce", announce_purchase(client, package, buyer, owner))
    await _safely("log sale", log())
    schedule_panel_refresh(client)


async def _mark_listing_sold(client: discord.Client, package: dict):
    if not package.get("thread_id") or package.get("sold_out_shown"):
        return
    try:
        thread = client.get_channel(package["thread_id"]) or await client.fetch_channel(package["thread_id"])
        message = await thread.fetch_message(package["listing_message_id"])
        preview = await fetch_stored_file(client, package.get("preview_message_id"))
        await message.edit(
            view=ListingView(package, preview.filename if preview else None, sold_out=True),
            attachments=[preview] if preview else [],
            allowed_mentions=discord.AllowedMentions.none(),
        )
    except discord.HTTPException as e:
        print(f"Couldn't mark {display_id(package)} as sold out: {e}")
        return
    async with store.lock:
        package["sold_out_shown"] = True
        store.save()


_refresh_task: asyncio.Task | None = None


def schedule_panel_refresh(client: discord.Client, delay: float = 5):
    global _refresh_task
    if _refresh_task and not _refresh_task.done():
        return
    _refresh_task = asyncio.create_task(_refresh_panels(client, delay))


async def _refresh_panels(client: discord.Client, delay: float):
    await asyncio.sleep(delay)
    for channel_id, message_id in list(store.data["package_panels"]):
        try:
            channel = client.get_channel(channel_id) or await client.fetch_channel(channel_id)
            message = await channel.fetch_message(message_id)
            await message.edit(view=PackagePanelView(listed_count()), attachments=package_files())
        except discord.NotFound:
            async with store.lock:
                store.data["package_panels"].remove([channel_id, message_id])
                store.save()
        except discord.HTTPException as e:
            print(f"Couldn't refresh package panel {message_id}: {e}")


FOOTER = "attachment://footer.png"


def _yes(value: bool) -> str:
    return "Yes" if value else "No"


def _footer() -> ui.MediaGallery:
    return ui.MediaGallery(discord.MediaGalleryItem(FOOTER))


def _banner(path: Path = PACKAGE_BANNER_PATH) -> list[ui.Item]:
    if not path.exists():
        return []
    return [ui.MediaGallery(discord.MediaGalleryItem(f"attachment://{path.name}")), big_separator()]


def _price(package: dict) -> str:
    return f"{package['price']:,}R$"


def _type_and_tag(package: dict) -> str:
    return f"{package['type']} - {package['tag_name']}" if package.get("tag_name") else package["type"]


def _items(items: list[str]) -> str:
    return "\n".join(f"{ARROW} {item}" for item in items) if items else f"{ARROW} (none listed)"


def panel_container(count: int, rows: list[ui.Item]) -> ui.Container:
    return ui.Container(
        *_banner(),
        ui.TextDisplay(
            "# Package Request\n> Submit your package! Click below to submit a package request directly to our team. "
            "Once submitted the high-ranking team will review your package and decide to accept or deny it."
        ),
        big_separator(),
        ui.TextDisplay(f"**Total Packages:** {count:,}"),
        *rows,
        _footer(),
    )


def dashboard_container(rows: list[ui.Item]) -> ui.Container:
    return ui.Container(
        *_banner(PACKER_BANNER_PATH),
        ui.TextDisplay(
            "# Package Dashboard\n> Welcome to **Verdant Customs** package dashboard, this is where you can apply to "
            "become a packager! Everything you need to know about our packages can be found below, including helpful "
            "information, tools, and resources. If you need further assistance, please create a "
            f"[support ticket.]({SUPPORT_CHANNEL_URL})"
        ),
        big_separator(),
        ui.TextDisplay(
            "# Packer Information\n"
            f"- We pay {PACKER_SHARE_PERCENT}% of each package sold. \n"
            "- Automatic packages, all you need to do is upload.\n"
            "- Consistent sales and instant notifications delivered straight to your messages.\n\n"
        ),
        *rows,
        big_separator(),
        _footer(),
    )


def application_container(app: dict, rows: list[ui.Item]) -> ui.Container:
    children = [
        ui.TextDisplay(f"## {BOX} Packer Application\n-# #{app.get('number', '?')} - from <@{app['user_id']}>"),
        ui.Separator(),
        ui.TextDisplay(
            f"{ARROW} **Applicant:** <@{app['user_id']}>\n"
            f"{ARROW} **Fields:** {', '.join(app['fields'])}"
        ),
        ui.Separator(),
        ui.TextDisplay("**Packages ready to sell**\n> " + app["packages"].replace("\n", "\n> ")),
    ]
    if app.get("showcase"):
        children.append(ui.MediaGallery(discord.MediaGalleryItem(f"attachment://{app['showcase']}")))
    if app["status"] != "pending":
        verdict = f"{DONE} Accepted" if app["status"] == "accepted" else f"{CROSS} Denied"
        children += [ui.Separator(), ui.TextDisplay(f"{verdict} by <@{app['decided_by']}>")]
    else:
        children += [ui.Separator(), *rows]
    return ui.Container(*children, ui.Separator(), _footer())


def start_container(rows: list[ui.Item], note: str | None = None) -> ui.Container:
    text = f"## {CONTEXT} Package Submission\n-# Start a new package, or pick up one you already submitted."
    return ui.Container(ui.TextDisplay(text + (f"\n\n{note}" if note else "")), *rows)


def draft_container(draft: dict, missing: list[str], rows: list[ui.Item]) -> ui.Container:
    def value(key, fmt=str):
        return fmt(draft[key]) if draft.get(key) not in (None, "") else "*not set*"

    heading = f"Editing PKG-{draft['editing']}" if draft.get("editing") else "New Package"
    status = f"-# {CROSS} Still needed: {', '.join(missing)}." if missing else f"-# {DONE} Ready to send for review."
    return ui.Container(
        ui.TextDisplay(f"## {BOX} {heading}"),
        ui.Separator(),
        ui.TextDisplay(
            f"{ARROW} **Name:** {value('name')}\n"
            f"{ARROW} **Price:** {value('price', lambda p: f'**{p:,}R$**')}\n"
            f"{ARROW} **Type:** {value('type')}\n"
            f"{ARROW} **Customizable:** {_yes(draft.get('customizable', False))}\n"
            f"{ARROW} **One Time Sell:** {_yes(draft.get('one_time', False))}\n"
            f"{ARROW} **Tag:** {value('tag_name')}\n"
            f"{ARROW} **Zip:** {draft['zip']['filename'] if draft.get('zip') else '*not set*'}\n"
            f"{ARROW} **Preview:** {draft['preview']['filename'] if draft.get('preview') else '*not set*'}"
        ),
        ui.Separator(),
        ui.TextDisplay("**Items**\n" + _items(draft.get("items") or [])),
        ui.Separator(),
        ui.TextDisplay(status),
        *rows,
    )


def file_message_text(package: dict) -> str:
    return (
        f"{BOX} **Package File** - `{display_id(package)}`\n"
        f"{ARROW} **Packer:** <@{package['packer_id']}>\n"
        f"{ARROW} **Package:** {package['name']}\n"
        f"{ARROW} **Type:** {_type_and_tag(package)}\n"
        f"{ARROW} **Price:** **{_price(package)}**"
    )


def _package_details(package: dict) -> ui.TextDisplay:
    return ui.TextDisplay(
        f"{ARROW} **Name:** {package['name']}\n"
        f"{ARROW} **Type & Tag:** {_type_and_tag(package)}\n"
        f"{ARROW} **Price:** **{_price(package)}**\n"
        f"{ARROW} **Customizable:** {_yes(package['customizable'])}\n"
        f"{ARROW} **One Time Sell:** {_yes(package['one_time'])}"
    )


def review_container(package: dict, preview_name: str | None, rows: list[ui.Item]) -> ui.Container:
    edited = (
        f"\n-# {emoji('ui_pen', '✏️')} This is an edited version of a package that was reviewed before."
        if package.get("edited") else ""
    )
    children = [
        ui.TextDisplay(
            f"## {BOX} Package Request\n-# {display_id(package)} - submitted by <@{package['packer_id']}>{edited}"
        ),
        ui.Separator(),
        _package_details(package),
        ui.Separator(),
        ui.TextDisplay("**Included Items**\n" + _items(package["items"])),
    ]
    if preview_name:
        children.append(ui.MediaGallery(discord.MediaGalleryItem(f"attachment://{preview_name}")))
    children += [ui.Separator(), *rows]
    return ui.Container(*children, ui.Separator(), _footer())


def listing_container(package: dict, preview_name: str | None, rows: list[ui.Item]) -> ui.Container:
    contents = "\n".join(package["items"]) or "(none listed)"
    one_time = "\n- One Time Sell: **Yes**" if package["one_time"] else ""
    children: list[ui.Item] = [
        ui.TextDisplay(
            f"# {package['name']}\n"
            f"- Packer: <@{package['packer_id']}>\n"
            f"- Description/Contents:\n{contents}\n"
            f"- Price: **{_price(package)}**\n"
            f"- Customizable: **{_yes(package['customizable'])}**{one_time}"
        ),
        *rows,
    ]
    if preview_name:
        children += [ui.Separator(), ui.MediaGallery(discord.MediaGalleryItem(f"attachment://{preview_name}"))]
    return ui.Container(*children)


def _item_link(item: dict) -> str:
    return f"[{item['name']}](https://www.roblox.com/catalog/{item['asset_id']})"


def checkout_container(package: dict, hold: dict, item: dict, rows: list[ui.Item]) -> ui.Container:
    return ui.Container(
        ui.TextDisplay(f"## {BOX} Checkout\n> **{package['name']}** is reserved for you."),
        ui.Separator(),
        ui.TextDisplay(
            f"{ARROW} **Buy this item:** {_item_link(item)}\n"
            f"{ARROW} **Price:** **{_price(package)}**\n"
            f"{ARROW} **Held until:** <t:{int(hold['expires_at'])}:R>\n\n"
            "Buy the item above, then press **I Have Bought This**. The price is only yours while the hold lasts, "
            "so don't leave it."
        ),
        *rows,
    )


def not_found_container(hold: dict, item: dict, account_link: str, rows: list[ui.Item]) -> ui.Container:
    name = hold.get("roblox_name") or hold["roblox_id"]
    return ui.Container(
        ui.TextDisplay(f"## {CROSS} Purchase Not Found\n> We couldn't find a purchase of **{item['name']}** on {account_link}."),
        ui.Separator(),
        ui.TextDisplay(
            f"{ARROW} Buy the item, wait a few seconds, then press **I Have Bought This** again.\n"
            f"{ARROW} If **{name}** isn't your Roblox account, relink it below and try again."
        ),
        *rows,
    )


def receipt_card(package: dict, buyer, owner, zip_name: str, as_gift: bool = False) -> ui.LayoutView:
    gifted = f"\n-# {GIFT} Gifted to you by {buyer.mention}" if as_gift or owner.id != buyer.id else ""
    view = ui.LayoutView()
    view.add_item(ui.Container(
        ui.TextDisplay(
            f"## {BOX} Package Receipt\n"
            f"> Thank you for purchasing **{package['name']}** for **R${package['price']:,}**. "
            f"Your files are below.{gifted}"
        ),
        ui.Separator(),
        ui.TextDisplay("**Contents**\n" + _items(package["items"])),
        ui.File(f"attachment://{zip_name}"),
    ))
    return view


def packer_sold_card(package: dict, buyer, owner) -> ui.LayoutView:
    gift = f"\n{ARROW} **Gifted to:** {owner.mention}" if owner.id != buyer.id else ""
    view = ui.LayoutView()
    view.add_item(ui.Container(
        ui.TextDisplay(f"## {BOX} Your Package Was Bought\n> Someone just purchased **{package['name']}**."),
        ui.Separator(),
        ui.TextDisplay(
            f"{ARROW} **Buyer:** {buyer.mention}{gift}\n"
            f"{ARROW} **Package:** {package['name']}\n"
            f"{ARROW} **Package ID:** {display_id(package)}\n"
            f"{ARROW} **Price:** **{_price(package)}**\n"
            f"{ARROW} **Bought:** <t:{int(time.time())}:F>"
        ),
        ui.Separator(),
        _footer(),
    ))
    return view


def announce_card(package: dict, buyer, owner) -> ui.LayoutView:
    if owner.id != buyer.id:
        heading = f"### {GIFT} {buyer.mention} has gifted the {package['name']} to {owner.mention} with Robux."
    else:
        heading = f"### {GIFT} {buyer.mention} has purchased the {package['name']} with Robux."
    view = ui.LayoutView()
    view.add_item(ui.Container(
        ui.TextDisplay(f"{heading}\nThank you for your purchase! Enjoy your newly acquired assets!"),
        _footer(),
    ))
    return view


def _sale_lines(package: dict, buyer, owner, net: int) -> str:
    gift = f"\n{ARROW} **Gifted to:** {owner.mention}" if owner.id != buyer.id else ""
    return (
        f"{ARROW} **Buyer:** {buyer.mention}{gift}\n"
        f"{ARROW} **Price:** {_price(package)}\n"
        f"{ARROW} **Received After Tax:** {net:,}R$\n"
        f"{ARROW} **Packer Cut:** {packer_cut(net):,}R$ to <@{package['packer_id']}>\n"
        f"{ARROW} **Bought:** <t:{int(time.time())}:F>"
    )


def purchase_log_card(package: dict, buyer, owner, net: int) -> ui.LayoutView:
    view = ui.LayoutView()
    view.add_item(ui.Container(
        ui.TextDisplay(f"## {BOX} Package Purchased\n-# {display_id(package)} - {package['name']}"),
        ui.Separator(),
        ui.TextDisplay(_sale_lines(package, buyer, owner, net)),
        ui.Separator(),
        _footer(),
    ))
    return view


def sold_card(package: dict, buyer, owner, net: int) -> ui.LayoutView:
    view = ui.LayoutView()
    view.add_item(ui.Container(
        ui.TextDisplay(f"## {BOX} Package Sold\n> **{package['name']}** was a one time sell and is now off the shop."),
        ui.Separator(),
        _package_details(package),
        ui.Separator(),
        ui.TextDisplay("**Included Items**\n" + _items(package["items"])),
        ui.Separator(),
        ui.TextDisplay(_sale_lines(package, buyer, owner, net)),
        ui.Separator(),
        _footer(),
    ))
    return view


def result_text(result: str, buyer: discord.abc.User, owner: discord.abc.User) -> str:
    gift = owner.id != buyer.id
    if result == Delivery.DELIVERED:
        return f"{DONE} Delivered to {owner.mention}!" if gift else f"{DONE} Delivered! Check your DMs for the files."
    if result == Delivery.BUYER_DMS_CLOSED:
        return (f"{CROSS} I couldn't DM you. Open your DMs and press **Claim/Purchase Package** again. "
                "Your purchase is saved, so you won't be charged twice.")
    if result == Delivery.RECIPIENT_DMS_CLOSED:
        return (f"{DONE} The purchase went through, but I couldn't DM {owner.mention}. They can open their DMs "
                "and press **Claim/Purchase Package** on the listing to get it for free.")
    return (f"{CROSS} Your purchase is saved, but the package files are missing. Please contact an admin; "
            "the package can be claimed again for free once it's fixed.")


class ListingView(ui.LayoutView):
    def __init__(self, package: dict | None = None, preview_name: str | None = None, sold_out: bool = False):
        super().__init__(timeout=None)
        claim = ui.Button(
            custom_id="pkgshop:claim", style=discord.ButtonStyle.primary,
            label="Sold Out" if sold_out else "Claim/Purchase Package", disabled=sold_out,
        )
        claim.callback = self.claim
        row = ui.ActionRow(claim)
        self.add_item(listing_container(package, preview_name, [row]) if package else row)

    async def claim(self, interaction: discord.Interaction):
        package = find_package(listing_message_id=interaction.message.id)
        if package is None:
            return await interaction.response.send_message(
                view=text_card(f"{CROSS} This package is no longer available."), ephemeral=True
            )
        await interaction.response.send_modal(ClaimModal(package))


class ClaimModal(ui.Modal):
    def __init__(self, package: dict):
        super().__init__(title=f"Purchase {package['name']}"[:45])
        self.package_id = package["id"]
        self.who = ui.Select(placeholder="Choose personal or gift", required=True, options=[
            discord.SelectOption(label="Personal", value="self"),
            discord.SelectOption(label="Gift", value="gift"),
        ])
        self.recipient = ui.UserSelect(placeholder="Select who should receive this", required=False)
        self.agreement = ui.Checkbox()
        self.add_item(ui.Label(text="Recipient", component=self.who))
        self.add_item(ui.Label(text="Gift Recipient (required if Gift)", component=self.recipient))
        self.add_item(ui.Label(
            text="Agreement", description="I agree to the Master Service Agreement and package purchase terms.",
            component=self.agreement,
        ))

    async def on_submit(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True, thinking=True)
        reply = interaction.edit_original_response
        buyer = interaction.user

        if not self.agreement.value:
            return await reply(view=text_card(f"{CROSS} You need to tick the **Agreement** box to purchase."))
        package = get_package(self.package_id)
        if package is None or package["status"] not in ("accepted", "sold"):
            return await reply(view=text_card(f"{CROSS} This package is no longer available."))

        gift = self.who.values[0] == "gift"
        if gift and not self.recipient.values:
            return await reply(view=text_card(f"{CROSS} Pick who you're gifting it to in **Gift Recipient**."))
        owner = self.recipient.values[0] if gift else buyer
        tester = buyer.id in PACKAGE_TEST_USER_IDS
        if gift and owner.id == buyer.id and not tester:
            return await reply(view=text_card(
                f"{CROSS} You can't gift a package to yourself. Choose **Personal** under **Recipient** instead."
            ))
        if owner.bot:
            return await reply(view=text_card(f"{CROSS} You can't gift a package to a bot."))

        if str(owner.id) in package.get("owners", {}):
            if gift:
                return await reply(view=text_card(
                    f"{CROSS} {owner.mention} already owns this package. They can press "
                    "**Claim/Purchase Package** to get the files again."
                ))
            await reply(view=text_card(f"{LOADING} Sending your files again..."))
            result = await deliver(interaction.client, package, buyer, buyer)
            return await reply(view=text_card(result_text(result, buyer, buyer)))

        if package["status"] != "accepted":
            return await reply(view=text_card(f"{CROSS} This package has already sold."))
        if package["packer_id"] == buyer.id and not tester:
            return await reply(view=text_card(f"{CROSS} You can't buy your own package."))

        if tester:
            await reply(view=text_card(f"{LOADING} Test mode: completing the purchase without payment..."))
            result = await deliver(
                interaction.client, package, buyer, owner, paid_net=net_after_tax(package["price"]),
                txn_id="test", as_gift=gift, test=True,
            )
            return await reply(view=text_card(
                result_text(result, buyer, owner) + "\n-# Test purchase, no payment checked."
            ))

        await reply(view=text_card(f"{LOADING} Reserving your checkout..."))
        account = await get_roblox_account(buyer.id, interaction.guild.id)
        if account is None:
            try:
                session = await create_session(buyer.id, interaction.guild.id)
            except DockError as e:
                return await reply(view=text_card(f"{CROSS} {e}"))
            view = ui.LayoutView()
            view.add_item(ui.Container(
                ui.TextDisplay(f"## {CROSS} Roblox Not Linked\n> Link your Roblox account below, then press "
                               "**Claim/Purchase Package** again."),
                ui.ActionRow(ui.Button(label="Link your Roblox", url=session["verifyUrl"])),
            ))
            return await reply(view=view)

        hold, frees_at = await reserve_item(
            buyer.id, package["id"], owner.id, account["roblox_id"], account.get("username"),
            exclusive=package["one_time"],
        )
        if hold is None:
            return await reply(view=text_card(
                f"{CROSS} All checkouts are busy right now. The next one frees up <t:{int(frees_at)}:R>."
            ))
        if not await set_collectible_price(hold["collectible_id"], package["price"]):
            await release_hold(user_id=buyer.id)
            return await reply(view=text_card(f"{CROSS} I couldn't set up the checkout on Roblox. Try again in a moment."))
        await reply(view=CheckoutView(package, hold))


def _verify_button() -> ui.Button:
    return ui.Button(custom_id="pkgshop:verify", style=discord.ButtonStyle.success, label="I Have Bought This")


class CheckoutView(ui.LayoutView):
    def __init__(self, package: dict | None = None, hold: dict | None = None):
        super().__init__(timeout=None)
        verify = _verify_button()
        cancel = ui.Button(custom_id="pkgshop:cancel", style=discord.ButtonStyle.secondary, label="Cancel")
        verify.callback = self.verify
        cancel.callback = self.cancel
        if package is None:
            self.add_item(ui.ActionRow(verify, cancel))
            return
        item = payment_item(hold["asset_id"])
        buy = ui.Button(label=f"Buy {item['name']}", url=f"https://www.roblox.com/catalog/{item['asset_id']}")
        self.add_item(checkout_container(package, hold, item, [ui.ActionRow(buy, verify), ui.ActionRow(cancel)]))

    async def verify(self, interaction: discord.Interaction):
        await interaction.response.defer()
        reply = interaction.edit_original_response
        buyer = interaction.user
        hold = hold_for(buyer.id)
        if hold is None:
            return await reply(view=text_card(
                f"{CROSS} Your checkout expired or was cancelled. Press **Claim/Purchase Package** to start again."
            ))
        package = get_package(hold["package_id"])
        if package is None:
            await release_hold(user_id=buyer.id)
            return await reply(view=text_card(f"{CROSS} This package was removed."))

        await reply(view=text_card(f"{LOADING} Checking your purchase..."))
        await _refresh_linked_account(buyer, interaction.guild.id, hold)
        txn = await find_purchase(hold)
        if txn is None:
            return await reply(view=await _not_found_view(buyer, interaction.guild.id, hold, self))
        if not await claim_transaction(txn["idHash"]):
            return await reply(view=text_card(f"{CROSS} That purchase was already used."))
        await release_hold(user_id=buyer.id)

        await reply(view=text_card(f"{LOADING} Purchase found! Delivering your package..."))
        client = interaction.client
        owner = client.get_user(hold["owner_id"]) or await client.fetch_user(hold["owner_id"])
        result = await deliver(client, package, buyer, owner, paid_net=txn["currency"]["amount"], txn_id=txn["idHash"])
        await reply(view=text_card(result_text(result, buyer, owner)))

    async def cancel(self, interaction: discord.Interaction):
        await release_hold(user_id=interaction.user.id)
        await interaction.response.edit_message(view=text_card(f"{CROSS} Checkout cancelled."))


async def _refresh_linked_account(buyer: discord.abc.User, guild_id: int, hold: dict):
    try:
        roblox_id = await lookup_roblox_id(buyer.id, guild_id)
    except DockError:
        return
    if not roblox_id or str(roblox_id) == hold["roblox_id"]:
        return
    username = await get_username(roblox_id)
    async with store.lock:
        hold["roblox_id"], hold["roblox_name"] = str(roblox_id), username
        store.roblox_links[str(buyer.id)] = {"roblox_id": str(roblox_id), "username": username}
        store.save()


async def _not_found_view(buyer, guild_id: int, hold: dict, checkout: CheckoutView) -> ui.LayoutView:
    item = payment_item(hold["asset_id"])
    name = hold.get("roblox_name") or hold["roblox_id"]
    verify = _verify_button()
    verify.callback = checkout.verify
    buttons: list[ui.Item] = [verify]
    try:
        session = await create_session(buyer.id, guild_id)
        buttons.append(ui.Button(label="Relink Account", url=session["verifyUrl"]))
    except DockError:
        pass
    view = ui.LayoutView(timeout=None)
    view.add_item(not_found_container(hold, item, f"[{name}]({profile_url(hold['roblox_id'])})", [ui.ActionRow(*buttons)]))
    return view


class PackageReviewView(ui.LayoutView):
    def __init__(self, package: dict | None = None, preview_name: str | None = None, superseded: bool = False):
        super().__init__(timeout=None)
        decided = bool(package and package["status"] != "pending" and package.get("decided_by"))
        if superseded:
            row = ui.ActionRow(ui.Button(
                custom_id="pkgreview:superseded", style=discord.ButtonStyle.secondary,
                label="Edited and resubmitted", emoji=EDIT_EMOJI, disabled=True,
            ))
        elif decided:
            accepted = package["status"] in ("accepted", "sold")
            name = package.get("decided_by_name") or "staff"
            row = ui.ActionRow(ui.Button(
                custom_id="pkgreview:decided",
                style=discord.ButtonStyle.success if accepted else discord.ButtonStyle.danger,
                label=f"{'Accepted' if accepted else 'Denied'} by {name}"[:80],
                emoji=DONE_EMOJI if accepted else CROSS_EMOJI,
                disabled=True,
            ))
        else:
            accept = ui.Button(custom_id="pkgreview:accept", style=discord.ButtonStyle.success, label="Accept",
                               emoji=DONE_EMOJI)
            deny = ui.Button(custom_id="pkgreview:deny", style=discord.ButtonStyle.danger, label="Deny",
                             emoji=CROSS_EMOJI)
            accept.callback = self.accept
            deny.callback = self.deny
            row = ui.ActionRow(accept, deny)
        self.add_item(review_container(package, preview_name, [row]) if package else row)

    async def _checked_package(self, interaction: discord.Interaction) -> dict | None:
        package = find_package(review_message_id=interaction.message.id)
        if package is None:
            await interaction.response.send_message("This package no longer exists.", ephemeral=True)
            return None
        if not can_review_packages(interaction.user) or not can_review_type(interaction.user, package["type"]):
            await interaction.response.send_message(NO_PERMS, ephemeral=True)
            return None
        return package

    async def _redraw(self, interaction: discord.Interaction, package: dict):
        try:
            preview = await fetch_stored_file(interaction.client, package["preview_message_id"])
            files = ([preview] if preview else []) + [footer_file()]
            await interaction.edit_original_response(
                view=PackageReviewView(package, preview.filename if preview else None), attachments=files,
                allowed_mentions=discord.AllowedMentions.none(),
            )
        except discord.HTTPException as e:
            print(f"Couldn't redraw package review {interaction.message.id}: {e}")

    async def accept(self, interaction: discord.Interaction):
        package = await self._checked_package(interaction)
        if package is None:
            return
        if not await claim_status(package, "pending", "accepted", decided_by=interaction.user.id,
                                  decided_by_name=interaction.user.display_name):
            return await interaction.response.send_message(f"{CROSS} This package was already decided.", ephemeral=True)
        await interaction.response.defer()

        forum = interaction.guild.get_channel(PACKAGE_FORUM_IDS.get(package["type"], 0))
        thread = None
        if isinstance(forum, discord.ForumChannel):
            thread = await self._list_package(interaction.client, forum, package)
        if thread is None:
            async with store.lock:
                package["status"], package["decided_by"] = "pending", None
                store.save()
            return await interaction.followup.send(
                f"{CROSS} I couldn't post to the **{package['type']}** forum, so the package is still pending. "
                "Check the forum exists and I can create posts there.",
                ephemeral=True,
            )

        await self._redraw(interaction, package)
        schedule_panel_refresh(interaction.client)
        await self._dm_packer(
            interaction.client, package,
            f"{PARTY} Congratulations! Your package **{package['name']}** has been accepted and is now listed here: "
            f"{thread.mention} If you have any questions please create a support ticket.",
        )

    async def _list_package(self, client, forum: discord.ForumChannel, package: dict) -> discord.Thread | None:
        if package.get("thread_id"):
            try:
                old = client.get_channel(package["thread_id"]) or await client.fetch_channel(package["thread_id"])
                await old.delete(reason="Package resubmitted")
            except discord.HTTPException:
                pass
        preview = await fetch_stored_file(client, package["preview_message_id"])
        tags = [t for t in forum.available_tags if str(t.id) == str(package.get("tag_id"))]
        try:
            created = await forum.create_thread(
                name=package["name"][:100], applied_tags=tags, reason=f"{display_id(package)} accepted",
                view=ListingView(package, preview.filename if preview else None),
                allowed_mentions=discord.AllowedMentions.none(),
                **({"file": preview} if preview else {}),
            )
            thread, listing = created.thread, created.message
            await thread.edit(locked=True)
        except discord.HTTPException as e:
            print(f"Couldn't list {display_id(package)}: {e}")
            return None
        async with store.lock:
            package["thread_id"], package["listing_message_id"] = thread.id, listing.id
            store.save()
        return thread

    async def deny(self, interaction: discord.Interaction):
        package = await self._checked_package(interaction)
        if package is None:
            return
        if not await claim_status(package, "pending", "denied", decided_by=interaction.user.id,
                                  decided_by_name=interaction.user.display_name):
            return await interaction.response.send_message(f"{CROSS} This package was already decided.", ephemeral=True)
        await interaction.response.defer()
        await self._redraw(interaction, package)
        await self._dm_packer(
            interaction.client, package,
            f"{DENY} Unfortunately your package **{package['name']}** did not get accepted, feel free to edit it "
            "from the package panel and resubmit!",
        )

    @staticmethod
    async def _dm_packer(client: discord.Client, package: dict, text: str):
        try:
            packer = client.get_user(package["packer_id"]) or await client.fetch_user(package["packer_id"])
            await packer.send(text)
        except discord.HTTPException:
            print(f"Couldn't DM packer {package['packer_id']} about {display_id(package)}")


REQUIRED = [("name", "a package name"), ("items", "at least one item"), ("price", "a price"), ("type", "a type"),
            ("zip", "the package zip"), ("preview", "a preview image")]


def get_draft(user_id: int) -> dict:
    return store.data["package_drafts"].setdefault(str(user_id), {"customizable": False, "one_time": False})


def forum_tags(guild: discord.Guild | None, package_type: str | None) -> list[discord.ForumTag]:
    if guild is None or not package_type:
        return []
    forum = guild.get_channel(PACKAGE_FORUM_IDS.get(package_type, 0))
    return list(forum.available_tags) if isinstance(forum, discord.ForumChannel) else []


def missing_fields(draft: dict, guild: discord.Guild | None) -> list[str]:
    missing = [label for key, label in REQUIRED if not draft.get(key)]
    if draft.get("type") and forum_tags(guild, draft["type"]) and not draft.get("tag_id"):
        missing.append("a tag")
    return missing


def _is_packer(member: discord.Member) -> bool:
    return any(r.id == PACKER_ROLE_ID for r in member.roles)


class PackagePanelView(ui.LayoutView):
    def __init__(self, count: int = 0):
        super().__init__(timeout=None)
        submit = ui.Button(
            custom_id="pkgpanel:submit", style=discord.ButtonStyle.secondary, label="Package Submission",
            emoji=VERIFY_EMOJI,
        )
        submit.callback = self.open_start
        self.add_item(panel_container(count, [ui.ActionRow(submit)]))

    async def open_start(self, interaction: discord.Interaction):
        if not _is_packer(interaction.user):
            return await interaction.response.send_message(f"{CROSS} Only packers can submit packages.", ephemeral=True)
        await interaction.response.send_message(view=StartView(), ephemeral=True)


class StartView(ui.LayoutView):
    def __init__(self, own: list[dict] | None = None, note: str | None = None, template: bool = False):
        super().__init__(timeout=None)
        new = ui.Button(custom_id="pkgstart:new", style=discord.ButtonStyle.primary, label="New Package")
        edit = ui.Button(custom_id="pkgstart:edit", style=discord.ButtonStyle.secondary, label="Edit a Package",
                         emoji=EDIT_EMOJI)
        new.callback = self.new
        edit.callback = self.edit
        rows: list[ui.Item] = [ui.ActionRow(new, edit)]
        if own:
            pick = ui.Select(
                custom_id="pkgstart:pick",
                placeholder="Pick a package to edit",
                options=[
                    discord.SelectOption(label=f"{p['name']}"[:100], value=p["id"],
                                         description=f"{display_id(p)} - {p['status'].title()}")
                    for p in own[:25]
                ],
            )
            pick.callback = self.pick
            rows.append(ui.ActionRow(pick))
        elif template:
            pick = ui.Select(custom_id="pkgstart:pick", options=[discord.SelectOption(label="-")])
            pick.callback = self.pick
            rows.append(ui.ActionRow(pick))
        self.add_item(start_container(rows, note))

    async def new(self, interaction: discord.Interaction):
        drafts = store.data["package_drafts"]
        draft = drafts.get(str(interaction.user.id))
        if not draft or draft.get("editing"):
            draft = drafts[str(interaction.user.id)] = {"customizable": False, "one_time": False}
            store.save()
        await interaction.response.edit_message(view=DraftView(draft, interaction.guild))

    async def edit(self, interaction: discord.Interaction):
        own = packages_of(interaction.user.id)
        if not own:
            return await interaction.response.edit_message(
                view=StartView([], note=f"{CROSS} You haven't submitted any packages yet.")
            )
        await interaction.response.edit_message(view=StartView(own))

    async def pick(self, interaction: discord.Interaction):
        package = get_package(interaction.data["values"][0])
        if not package or package["packer_id"] != interaction.user.id or package["status"] == "sold":
            return await interaction.response.send_message(f"{CROSS} You can't edit that package.", ephemeral=True)
        draft = store.data["package_drafts"][str(interaction.user.id)] = {
            "editing": package["id"],
            "name": package["name"], "price": package["price"], "items": list(package["items"]),
            "type": package["type"], "tag_id": package.get("tag_id"), "tag_name": package.get("tag_name"),
            "customizable": package["customizable"], "one_time": package["one_time"],
            "zip": {"message_id": package["file_message_id"], "filename": package["zip_filename"]},
            "preview": {"message_id": package["preview_message_id"], "filename": package["preview_filename"]},
        }
        store.save()
        await interaction.response.edit_message(view=DraftView(draft, interaction.guild))


class DraftView(ui.LayoutView):
    def __init__(self, draft: dict | None = None, guild: discord.Guild | None = None):
        super().__init__(timeout=None)
        draft = draft or {}

        type_select = ui.Select(
            custom_id="pkgdraft:type",
            placeholder="Package Type",
            options=[discord.SelectOption(label=t, default=draft.get("type") == t) for t in PACKAGE_TYPES],
        )
        type_select.callback = self.set_type

        tags = forum_tags(guild, draft.get("type"))
        tag_select = ui.Select(
            custom_id="pkgdraft:tag",
            placeholder="Package Tag",
            options=[
                discord.SelectOption(label=t.name[:100], value=str(t.id), default=str(t.id) == str(draft.get("tag_id")))
                for t in tags[:25]
            ] or [discord.SelectOption(label="No tags", value="none")],
            disabled=not tags,
        )
        tag_select.callback = self.set_tag

        custom = ui.Button(
            custom_id="pkgdraft:custom", label=f"Customizable: {'Yes' if draft.get('customizable') else 'No'}",
            style=discord.ButtonStyle.success if draft.get("customizable") else discord.ButtonStyle.secondary,
        )
        one_time = ui.Button(
            custom_id="pkgdraft:onetime", label=f"One Time Sell: {'Yes' if draft.get('one_time') else 'No'}",
            style=discord.ButtonStyle.success if draft.get("one_time") else discord.ButtonStyle.secondary,
        )
        details = ui.Button(custom_id="pkgdraft:details", label="Edit Details", emoji=EDIT_EMOJI,
                            style=discord.ButtonStyle.secondary)
        files = ui.Button(custom_id="pkgdraft:files", label="Add Files", emoji=BOX_EMOJI,
                          style=discord.ButtonStyle.secondary)
        missing = missing_fields(draft, guild) if guild else ["everything"]
        send = ui.Button(custom_id="pkgdraft:send", label="Send for Review", emoji=VERIFY_EMOJI,
                         style=discord.ButtonStyle.success, disabled=bool(missing))
        custom.callback = self.toggle_custom
        one_time.callback = self.toggle_one_time
        details.callback = self.open_details
        files.callback = self.open_files
        send.callback = self.send

        self.add_item(draft_container(draft, missing, [
            ui.ActionRow(type_select),
            ui.ActionRow(tag_select),
            ui.ActionRow(custom, one_time),
            ui.ActionRow(details, files, send),
        ]))

    async def _redraw(self, interaction: discord.Interaction, draft: dict):
        store.save()
        await interaction.response.edit_message(view=DraftView(draft, interaction.guild))

    async def set_type(self, interaction: discord.Interaction):
        draft = get_draft(interaction.user.id)
        draft["type"] = interaction.data["values"][0]
        if str(draft.get("tag_id")) not in {str(t.id) for t in forum_tags(interaction.guild, draft["type"])}:
            draft["tag_id"] = draft["tag_name"] = None
        await self._redraw(interaction, draft)

    async def set_tag(self, interaction: discord.Interaction):
        draft = get_draft(interaction.user.id)
        chosen = interaction.data["values"][0]
        tag = next((t for t in forum_tags(interaction.guild, draft.get("type")) if str(t.id) == chosen), None)
        draft["tag_id"], draft["tag_name"] = (tag.id, tag.name) if tag else (None, None)
        await self._redraw(interaction, draft)

    async def toggle_custom(self, interaction: discord.Interaction):
        draft = get_draft(interaction.user.id)
        draft["customizable"] = not draft.get("customizable")
        await self._redraw(interaction, draft)

    async def toggle_one_time(self, interaction: discord.Interaction):
        draft = get_draft(interaction.user.id)
        draft["one_time"] = not draft.get("one_time")
        await self._redraw(interaction, draft)

    async def open_details(self, interaction: discord.Interaction):
        await interaction.response.send_modal(DetailsModal(get_draft(interaction.user.id)))

    async def open_files(self, interaction: discord.Interaction):
        await interaction.response.send_modal(FilesModal())

    async def send(self, interaction: discord.Interaction):
        draft = get_draft(interaction.user.id)
        missing = missing_fields(draft, interaction.guild)
        if missing:
            return await interaction.response.send_message(
                view=text_card(f"{CROSS} Still needed: {', '.join(missing)}."), ephemeral=True
            )
        await interaction.response.edit_message(view=text_card(f"{LOADING} Sending your package for review..."))
        try:
            result = await submit_for_review(interaction, draft)
        except discord.HTTPException as e:
            print(f"Package submission failed for {interaction.user}: {e}")
            result = f"{CROSS} Something went wrong sending your package. Your draft is saved, try again."
        await interaction.edit_original_response(view=text_card(result))


class DetailsModal(ui.Modal):
    def __init__(self, draft: dict):
        super().__init__(title="Package Details")
        self.name = ui.TextInput(default=draft.get("name"), required=True, max_length=80)
        self.items = ui.TextInput(
            style=discord.TextStyle.paragraph, default="\n".join(draft.get("items") or []) or None,
            required=True, max_length=1000,
        )
        self.price = ui.TextInput(
            default=str(draft["price"]) if draft.get("price") else None, required=True, max_length=9,
        )
        self.add_item(ui.Label(text="Package Name", component=self.name))
        self.add_item(ui.Label(text="Package Items (one per line)", component=self.items))
        self.add_item(ui.Label(text="Package Price In Robux", component=self.price))

    async def on_submit(self, interaction: discord.Interaction):
        draft = get_draft(interaction.user.id)
        draft["name"] = self.name.value.strip()
        draft["items"] = [line.strip() for line in self.items.value.splitlines() if line.strip()][:25]
        raw = self.price.value.replace(",", "").strip()
        valid = raw.isdigit() and 1 <= int(raw) <= 1_000_000
        if valid:
            draft["price"] = int(raw)
        store.save()
        await interaction.response.edit_message(view=DraftView(draft, interaction.guild))
        if not valid:
            await interaction.followup.send(view=text_card(
                f"{CROSS} **{discord.utils.escape_markdown(self.price.value)[:50]}** isn't a valid Robux amount. "
                "Press **Edit Details** again and enter a whole number."
            ), ephemeral=True)


class FilesModal(ui.Modal):
    def __init__(self):
        super().__init__(title="Package Files")
        self.zip = ui.FileUpload(required=True, min_values=1, max_values=1)
        self.preview = ui.FileUpload(required=True, min_values=1, max_values=1)
        self.add_item(ui.Label(text="Zip File", component=self.zip))
        self.add_item(ui.Label(text="Preview Image", component=self.preview))

    async def on_submit(self, interaction: discord.Interaction):
        zip_file, preview = self.zip.values[0], self.preview.values[0]
        problem = None
        if not zip_file.filename.lower().endswith(".zip"):
            problem = "The package file must be a **.zip**."
        elif zip_file.size > PACKAGE_MAX_FILE_BYTES:
            problem = f"The zip must be under **{PACKAGE_MAX_FILE_BYTES // (1024 * 1024)} MB** so it can be sent in DMs."
        elif not (preview.content_type or "").startswith("image/"):
            problem = "The preview must be an image."
        if problem:
            return await interaction.response.send_message(view=text_card(f"{CROSS} {problem}"), ephemeral=True)

        draft = get_draft(interaction.user.id)
        draft["zip"] = {"url": zip_file.url, "filename": zip_file.filename}
        draft["preview"] = {"url": preview.url, "filename": preview.filename}
        store.save()
        await interaction.response.edit_message(view=DraftView(draft, interaction.guild))


async def _store_file(client: discord.Client, ref: dict, content: str, filename: str) -> int | None:
    if ref.get("message_id"):
        return ref["message_id"]
    data = await download(ref["url"])
    if data is None:
        return None
    channel = client.get_channel(PACKAGE_FILE_CHANNEL_ID) or await client.fetch_channel(PACKAGE_FILE_CHANNEL_ID)
    message = await channel.send(content, file=discord.File(io.BytesIO(data), filename),
                                 allowed_mentions=discord.AllowedMentions.none())
    return message.id


async def submit_for_review(interaction: discord.Interaction, draft: dict) -> str:
    client, user = interaction.client, interaction.user
    editing = get_package(draft["editing"]) if draft.get("editing") else None
    if editing and (editing["packer_id"] != user.id or editing["status"] == "sold"):
        return f"{CROSS} You can't edit that package any more."

    async with store.lock:
        package_id = editing["id"] if editing else new_package_id()
    fields = {
        "id": package_id, "packer_id": user.id,
        "name": draft["name"], "price": draft["price"], "items": draft["items"],
        "type": draft["type"], "tag_id": draft.get("tag_id"), "tag_name": draft.get("tag_name"),
        "customizable": draft.get("customizable", False), "one_time": draft.get("one_time", False),
    }
    preview_name = "preview" + (Path(draft["preview"]["filename"]).suffix or ".png")
    zip_id = await _store_file(client, draft["zip"], file_message_text(fields), draft["zip"]["filename"])
    preview_id = await _store_file(client, draft["preview"], f"Preview for `PKG-{package_id}`", preview_name)
    if not zip_id or not preview_id:
        return f"{CROSS} Your uploaded files expired. Press **Add Files** and upload them again."

    async with store.lock:
        if editing:
            package = editing
            old_review = package.get("review_message_id")
            before = dict(package)
            package["edited"] = True
        else:
            package = {"owners": {}, "sales": [], "thread_id": None, "created_at": int(time.time())}
            store.data["packages"][package_id] = package
            old_review = before = None
        package.update(fields)
        package.update({
            "file_message_id": zip_id, "zip_filename": draft["zip"]["filename"],
            "preview_message_id": preview_id,
            "preview_filename": draft["preview"]["filename"],
            "status": "pending", "decided_by": None,
        })
        store.data["package_drafts"].pop(str(user.id), None)
        store.save()

    review_channel = client.get_channel(PACKAGE_REVIEW_CHANNEL_ID) or await client.fetch_channel(PACKAGE_REVIEW_CHANNEL_ID)
    old = None
    if old_review:
        try:
            old = await review_channel.fetch_message(old_review)
            old_preview = await fetch_stored_file(client, before.get("preview_message_id"))
            await old.edit(
                view=PackageReviewView(before, old_preview.filename if old_preview else None, superseded=True),
                attachments=([old_preview] if old_preview else []) + [footer_file()],
                allowed_mentions=discord.AllowedMentions.none(),
            )
        except discord.HTTPException as e:
            print(f"Couldn't update the old review of {display_id(package)}: {e}")

    preview = await fetch_stored_file(client, package["preview_message_id"])
    files = ([preview] if preview else []) + [footer_file()]
    message = await review_channel.send(
        view=PackageReviewView(package, preview.filename if preview else None),
        files=files, allowed_mentions=discord.AllowedMentions.none(),
        **({"reference": old, "mention_author": False} if old else {}),
    )
    async with store.lock:
        package["review_message_id"] = message.id
        store.save()
    return f"{DONE} **{package['name']}** has been sent for review. You'll get a DM once it's decided."


def _pending_application(user_id: int) -> dict | None:
    return next(
        (a for a in store.data["packer_applications"].values() if a["user_id"] == user_id and a["status"] == "pending"),
        None,
    )


class PackerDashboardView(ui.LayoutView):
    def __init__(self):
        super().__init__(timeout=None)
        apply_btn = ui.Button(custom_id="packerapp:apply", style=discord.ButtonStyle.secondary, label="Apply now")
        apply_btn.callback = self.apply
        self.add_item(dashboard_container([ui.ActionRow(apply_btn)]))

    async def apply(self, interaction: discord.Interaction):
        if any(r.id == PACKER_ROLE_ID for r in interaction.user.roles):
            return await interaction.response.send_message(f"{CROSS} You're already a packer.", ephemeral=True)
        if _pending_application(interaction.user.id):
            return await interaction.response.send_message(
                f"{CROSS} You already have an application waiting for review.", ephemeral=True
            )
        await interaction.response.send_modal(PackerApplicationModal())


class PackerApplicationModal(ui.Modal):
    def __init__(self):
        super().__init__(title="Packer Application")
        self.packages = ui.TextInput(style=discord.TextStyle.paragraph, required=True, max_length=1000)
        self.fields = ui.Select(
            placeholder="Select your fields",
            min_values=1,
            max_values=len(PACKAGE_TYPES),
            required=True,
            options=[discord.SelectOption(label=t) for t in PACKAGE_TYPES],
        )
        self.showcase = ui.FileUpload(required=True, min_values=1, max_values=1)
        self.add_item(ui.Label(text="What packages do you have ready?", component=self.packages))
        self.add_item(ui.Label(text="What fields are you applying for?", component=self.fields))
        self.add_item(ui.Label(
            text="Showcase", description="An image showing your work.", component=self.showcase
        ))

    async def on_submit(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True, thinking=True)
        if _pending_application(interaction.user.id):
            return await interaction.followup.send(f"{CROSS} You already have an application waiting.", ephemeral=True)

        showcase = self.showcase.values[0]
        try:
            channel = interaction.client.get_channel(PACKER_APPLICATION_LOG_CHANNEL_ID) or await interaction.client.fetch_channel(
                PACKER_APPLICATION_LOG_CHANNEL_ID
            )
            file = await showcase.to_file()
            file.filename = "showcase" + (("." + showcase.filename.rsplit(".", 1)[-1]) if "." in showcase.filename else ".png")
        except discord.HTTPException:
            return await interaction.followup.send(f"{CROSS} Applications aren't set up right now.", ephemeral=True)

        async with store.lock:
            store.data["packer_application_count"] = store.data.get("packer_application_count", 0) + 1
            number = store.data["packer_application_count"]
            store.save()
        app = {
            "number": number,
            "user_id": interaction.user.id,
            "user_name": interaction.user.name,
            "fields": self.fields.values,
            "packages": self.packages.value,
            "showcase": file.filename,
            "status": "pending",
            "decided_by": None,
            "submitted_at": int(time.time()),
        }
        message = await channel.send(
            view=PackerApplicationLogView(app), files=[file, footer_file()],
            allowed_mentions=discord.AllowedMentions(roles=True, users=False),
        )
        async with store.lock:
            store.data["packer_applications"][str(message.id)] = app
            store.save()
        await interaction.followup.send(f"{DONE} Your packer application has been submitted!", ephemeral=True)


class PackerApplicationLogView(ui.LayoutView):
    def __init__(self, app: dict | None = None):
        super().__init__(timeout=None)
        decided = bool(app and app["status"] != "pending")
        accept = ui.Button(
            custom_id="packerapp:accept", style=discord.ButtonStyle.success, label="Accept", emoji=DONE_EMOJI,
            disabled=decided,
        )
        deny = ui.Button(
            custom_id="packerapp:deny", style=discord.ButtonStyle.danger, label="Deny", emoji=CROSS_EMOJI,
            disabled=decided,
        )
        accept.callback = self.accept
        deny.callback = self.deny
        row = ui.ActionRow(accept, deny)
        if app is None:
            self.add_item(row)
            return
        self.add_item(ui.TextDisplay(" ".join(f"<@&{r}>" for r in PACKER_APPLICATION_PING_ROLE_IDS)))
        self.add_item(application_container(app, [row]))

    async def accept(self, interaction: discord.Interaction):
        await self._decide(interaction, accepted=True)

    async def deny(self, interaction: discord.Interaction):
        await self._decide(interaction, accepted=False)

    async def _decide(self, interaction: discord.Interaction, accepted: bool):
        if not any(r.id in PACKER_APPLICATION_REVIEW_ROLE_IDS for r in interaction.user.roles):
            return await interaction.response.send_message(NO_PERMS, ephemeral=True)
        app = store.data["packer_applications"].get(str(interaction.message.id))
        if app is None:
            return await interaction.response.send_message("This application no longer exists.", ephemeral=True)
        status = "accepted" if accepted else "denied"
        if not await claim_status(app, "pending", status, decided_by=interaction.user.id):
            return await interaction.response.send_message(
                f"{CROSS} This application was already {app['status']} by <@{app['decided_by']}>.", ephemeral=True
            )
        await interaction.response.defer()

        try:
            files = await reupload_attachments(interaction.message)
            shown = app if app.get("showcase") in {f.filename for f in files} else {**app, "showcase": None}
            await interaction.edit_original_response(
                view=PackerApplicationLogView(shown), attachments=files, allowed_mentions=discord.AllowedMentions.none()
            )
        except discord.HTTPException as e:
            print(f"Couldn't redraw packer application {interaction.message.id}: {e}")

        member = interaction.guild.get_member(app["user_id"])
        if accepted:
            role = interaction.guild.get_role(PACKER_ROLE_ID)
            if member and role:
                try:
                    await member.add_roles(role, reason=f"Packer application accepted by {interaction.user}")
                except discord.HTTPException as e:
                    print(f"Couldn't give packer role to {member}: {e}")
                    await interaction.followup.send(f"{CROSS} I couldn't give them the packer role.", ephemeral=True)
            dm = (
                f"{PARTY} Congratulations! You are now officially a packer here at Verdant Customs! "
                "You can submit your packages from the package panel."
            )
        else:
            dm = f"{DENY} Unfortunately your packer application did not get accepted, feel free to reapply!"

        try:
            user = member or await interaction.client.fetch_user(app["user_id"])
            await user.send(dm)
        except discord.HTTPException:
            print(f"Couldn't DM packer applicant {app['user_id']} about their decision")


STATUS_ORDER = ["pending", "accepted", "sold", "denied"]


def _is_admin(interaction: discord.Interaction) -> bool:
    return interaction.user.guild_permissions.administrator


class Packages(commands.GroupCog, group_name="package", group_description="Manage the package marketplace"):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    async def cog_load(self):
        for view in (PackerDashboardView(), PackerApplicationLogView(), PackagePanelView(), StartView(template=True), DraftView(),
                     PackageReviewView(), ListingView(), CheckoutView()):
            self.bot.add_view(view)
        self.expire_loop.start()

    async def cog_unload(self):
        self.expire_loop.cancel()

    @commands.Cog.listener()
    async def on_ready(self):
        if not store.data.get("package_tags_created"):
            await self._create_forum_tags()

    async def _create_forum_tags(self):
        all_done = True
        for package_type, names in PACKAGE_FORUM_TAGS.items():
            forum = self.bot.get_channel(PACKAGE_FORUM_IDS.get(package_type, 0))
            if not isinstance(forum, discord.ForumChannel):
                print(f"Package forum for {package_type} not found; its tags weren't created")
                all_done = False
                continue
            existing = {t.name.lower() for t in forum.available_tags}
            new = [discord.ForumTag(name=n) for n in names if n.lower() not in existing]
            if not new:
                continue
            try:
                await forum.edit(available_tags=(list(forum.available_tags) + new)[:20],
                                 reason="Package tags")
            except discord.HTTPException as e:
                print(f"Couldn't create tags on the {package_type} forum: {e}")
                all_done = False
        if all_done:
            async with store.lock:
                store.data["package_tags_created"] = True
                store.save()

    @tasks.loop(seconds=30)
    async def expire_loop(self):
        await expire_holds()

    async def _send_to(
        self, interaction: discord.Interaction, channel_id: int, view: discord.ui.LayoutView,
        banner_path: Path = PACKAGE_BANNER_PATH,
    ):
        channel = interaction.guild.get_channel(channel_id)
        if channel is None:
            await interaction.response.send_message(f"{CROSS} I can't find <#{channel_id}>.", ephemeral=True)
            return None
        message = await channel.send(view=view, files=package_files(banner_path))
        await interaction.response.send_message(f"{DONE} Sent in {channel.mention}.", ephemeral=True)
        return message

    @app_commands.command(name="panel", description="Send the package panel")
    @app_commands.guild_only()
    async def panel(self, interaction: discord.Interaction):
        if not _is_admin(interaction):
            return await send_denied(interaction)
        message = await self._send_to(interaction, PACKAGE_PANEL_CHANNEL_ID, PackagePanelView(listed_count()))
        if message:
            async with store.lock:
                store.data["package_panels"].append([message.channel.id, message.id])
                store.save()

    @app_commands.command(name="application", description="Send the packer application dashboard")
    @app_commands.guild_only()
    async def application(self, interaction: discord.Interaction):
        if not _is_admin(interaction):
            return await send_denied(interaction)
        await self._send_to(interaction, PACKAGE_DASHBOARD_CHANNEL_ID, PackerDashboardView(), PACKER_BANNER_PATH)

    @app_commands.command(name="list", description="List every package and its status")
    @app_commands.guild_only()
    async def list(self, interaction: discord.Interaction):
        if not _is_admin(interaction):
            return await send_denied(interaction)
        packages = sorted(store.data["packages"].values(),
                          key=lambda p: (STATUS_ORDER.index(p["status"]) if p["status"] in STATUS_ORDER else 9, int(p["id"])))
        if not packages:
            return await interaction.response.send_message("There are no packages yet.", ephemeral=True)
        lines = [
            f"`{display_id(p)}` **{p['name']}** — {p['type']} — {p['price']:,} R$ — {p['status'].title()} — <@{p['packer_id']}>"
            + (f" — {len(p.get('sales', []))} sold" if p.get("sales") else "")
            for p in packages
        ]
        chunks, current = [], ""
        for line in lines:
            if len(current) + len(line) > 3800:
                chunks.append(current)
                current = ""
            current += line + "\n"
        chunks.append(current)
        views = []
        for i, chunk in enumerate(chunks):
            view = discord.ui.LayoutView()
            view.add_item(discord.ui.Container(discord.ui.TextDisplay(("# Packages\n" if i == 0 else "") + chunk)))
            views.append(view)
        await interaction.response.send_message(view=views[0], ephemeral=True, allowed_mentions=discord.AllowedMentions.none())
        for view in views[1:]:
            await interaction.followup.send(view=view, ephemeral=True, allowed_mentions=discord.AllowedMentions.none())

    @app_commands.command(name="delete", description="Remove a package")
    @app_commands.guild_only()
    @app_commands.describe(id="The package id (PKG-123456), from /package list")
    async def delete(self, interaction: discord.Interaction, id: str):
        if not _is_admin(interaction):
            return await send_denied(interaction)
        package = get_package(id)
        if package is None:
            return await interaction.response.send_message(f"{CROSS} There's no package `{id}`.", ephemeral=True)
        await interaction.response.defer(ephemeral=True, thinking=True)

        async with store.lock:
            store.data["packages"].pop(package["id"], None)
            store.save()
        await release_hold(package_id=package["id"])
        if package.get("thread_id"):
            try:
                thread = self.bot.get_channel(package["thread_id"]) or await self.bot.fetch_channel(package["thread_id"])
                await thread.delete(reason=f"Package deleted by {interaction.user}")
            except discord.HTTPException:
                pass
        schedule_panel_refresh(self.bot)
        await interaction.followup.send(f"{DONE} Deleted `{display_id(package)}` **{package['name']}**.", ephemeral=True)

    @delete.autocomplete("id")
    async def delete_autocomplete(self, interaction: discord.Interaction, current: str):
        current = current.lower().removeprefix("pkg-")
        return [
            app_commands.Choice(name=f"{display_id(p)} {p['name']} ({p['status']})"[:100], value=p["id"])
            for p in store.data["packages"].values()
            if current in p["id"] or current in p["name"].lower()
        ][:25]


async def setup(bot: commands.Bot):
    await bot.add_cog(Packages(bot))
