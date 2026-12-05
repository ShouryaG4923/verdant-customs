import asyncio
import math
import random
import re
import time
from datetime import datetime
from urllib.parse import urlparse

import discord
from discord import app_commands, ui
from discord.ext import commands, tasks

from config import (
    ADVERT_REVIEW_CHANNEL_ID, ADVERT_REVIEW_PING_ROLE_ID, ARROW, ASSETS_DIR, BELL, CALENDAR, CHEERS, CLIP, CROSS, DONE,
    GIFT, GIFT_BOX, GIVEAWAY_SLOT_DAYS, INSTANT_WINDOW_HOURS, MARKETPLACE_GIFT_ROLE_ID, MARKETPLACE_LOG_CHANNEL_ID,
    MARKETPLACE_PAYMENT_ITEMS, MARKETPLACE_RESERVATION_MINUTES, MARKETPLACE_TEST_USER_IDS, NO_PERMISSION,
    PAID_AD_CHANNEL_ID, PARTY, PEOPLE, PLANE, PREMIUM_ROLE_ID, PRODUCTS, PURCHASE_CLAIM_HOURS, ROBLOX_GROUP_ID, ROBUX,
    SLOT_ANCHOR, SPONSORED_GIVEAWAY_CHANNEL_ID, STAR_FILLED, TAP, WARNING, WINNER, partial_emoji,
)
from ledger import net_after_tax
from roblox import RobloxError, get_group_sales, get_roblox_account, set_collectible_price
from storage import store
from utils import big_separator, card, send_denied, text_card


HOLD_SECONDS = MARKETPLACE_RESERVATION_MINUTES * 60
CLAIM_SECONDS = PURCHASE_CLAIM_HOURS * 3600
INSTANT_GAP = INSTANT_WINDOW_HOURS * 3600
ANCHOR = datetime.fromisoformat(SLOT_ANCHOR).timestamp()
QUEUE = "queue"
INTERVAL = {QUEUE: GIVEAWAY_SLOT_DAYS * 86400}
LANES = (QUEUE,)
CLOCK_SKEW = 10
FALLBACK_DURATION = 7 * 86400

KIND_NAME = {"giveaway": "Sponsored Giveaway", "advert": "Paid Advertisement"}
UPGRADE_NAME = {"priority": "Priority", "instant": "Instant Postage"}


def market() -> dict:
    return store.data["marketplace"]


def normalise_invite(raw: str) -> str | None:
    text = raw.strip().strip("<>")
    if not text or " " in text:
        return None
    if not re.match(r"^https?://", text, re.I):
        if re.fullmatch(r"[A-Za-z0-9-]{2,32}", text):
            text = f"https://discord.gg/{text}"
        else:
            text = f"https://{text}"
    parsed = urlparse(text)
    if parsed.scheme not in ("http", "https") or "." not in parsed.netloc or len(text) > 400:
        return None
    return text


_UNITS = {"w": 604800, "d": 86400, "h": 3600, "m": 60}


def parse_duration(raw: str) -> int:
    total = 0
    for amount, unit in re.findall(r"(\d+(?:\.\d+)?)\s*(w|d|h|m)", raw.lower()):
        total += float(amount) * _UNITS[unit]
    if not total and raw.strip().isdigit():
        total = int(raw.strip()) * 86400
    if not 3600 <= total <= 60 * 86400:
        return FALLBACK_DURATION
    return int(total)


def parse_winners(raw: str) -> int:
    digits = re.sub(r"\D", "", raw)
    return min(max(int(digits), 1), 20) if digits else 1


def payment_item(asset_id) -> dict:
    return next(i for i in MARKETPLACE_PAYMENT_ITEMS if str(i["asset_id"]) == str(asset_id))


def _drop_expired(now: float):
    data = market()
    for asset in [a for a, h in data["holds"].items() if h["expires_at"] <= now]:
        del data["holds"][asset]
    for cid in [c for c, v in data["checkouts"].items() if v["started_at"] + CLAIM_SECONDS <= now]:
        del data["checkouts"][cid]


async def open_checkout(user_id: int, owner_id: int, product_id: str, roblox_id: str, roblox_name: str | None):
    async with store.lock:
        now = time.time()
        data = market()
        _drop_expired(now)
        for asset, hold in list(data["holds"].items()):
            if hold["user_id"] == user_id:
                del data["holds"][asset]
        free = [i for i in MARKETPLACE_PAYMENT_ITEMS if str(i["asset_id"]) not in data["holds"]]
        if not free:
            store.save()
            return None, min(h["expires_at"] for h in data["holds"].values())
        item = free[0]
        checkout_id = f"{user_id}-{int(now * 1000)}"
        checkout = {
            "id": checkout_id,
            "user_id": user_id,
            "owner_id": owner_id,
            "product": product_id,
            "price": PRODUCTS[product_id]["price"],
            "asset_id": item["asset_id"],
            "collectible_id": item["collectible_id"],
            "roblox_id": str(roblox_id),
            "roblox_name": roblox_name,
            "started_at": now,
            "hold_expires_at": now + HOLD_SECONDS,
            "status": "open",
        }
        data["checkouts"][checkout_id] = checkout
        data["holds"][str(item["asset_id"])] = {
            "user_id": user_id, "checkout_id": checkout_id, "expires_at": now + HOLD_SECONDS,
        }
        store.save()
        return checkout, None


async def release_hold(user_id: int | None = None, checkout_id: str | None = None):
    async with store.lock:
        holds = market()["holds"]
        for asset, hold in list(holds.items()):
            if hold["user_id"] == user_id or hold["checkout_id"] == checkout_id:
                del holds[asset]
        store.save()


async def cancel_checkout(checkout_id: str):
    async with store.lock:
        data = market()
        data["checkouts"].pop(checkout_id, None)
        for asset, hold in list(data["holds"].items()):
            if hold["checkout_id"] == checkout_id:
                del data["holds"][asset]
        store.save()


async def expire():
    async with store.lock:
        before = (len(market()["holds"]), len(market()["checkouts"]))
        _drop_expired(time.time())
        if before != (len(market()["holds"]), len(market()["checkouts"])):
            store.save()


def open_checkouts(user_id: int) -> list[dict]:
    now = time.time()
    found = [
        c for c in market()["checkouts"].values()
        if c["user_id"] == user_id and c["status"] == "open" and c["started_at"] + CLAIM_SECONDS > now
    ]
    return sorted(found, key=lambda c: c["started_at"], reverse=True)


def _created(sale: dict) -> float:
    return datetime.fromisoformat(sale["created"].replace("Z", "+00:00")).timestamp()


def match_sale(checkout: dict, sales: list[dict]) -> dict | None:
    claimed = set(market()["claimed"])
    expected = net_after_tax(checkout["price"])
    matches = [
        s for s in sales
        if str(s["details"]["id"]) == str(checkout["asset_id"])
        and str(s["agent"]["id"]) == checkout["roblox_id"]
        and _created(s) >= checkout["started_at"] - CLOCK_SKEW
        and s["currency"]["amount"] == expected
        and s["idHash"] not in claimed
    ]
    return min(matches, key=_created) if matches else None


async def claim_sale(checkout: dict, id_hash: str) -> bool:
    async with store.lock:
        data = market()
        if id_hash in data["claimed"] or checkout["status"] != "open":
            return False
        data["claimed"].append(id_hash)
        checkout["status"] = "claimed"
        for asset, hold in list(data["holds"].items()):
            if hold["checkout_id"] == checkout["id"]:
                del data["holds"][asset]
        store.save()
        return True


async def add_grant(owner_id: int, product_id: str, gifted_by: int | None = None) -> dict:
    async with store.lock:
        data = market()
        grant_id = str(data["next_id"])
        data["next_id"] += 1
        grant = {"id": grant_id, "owner_id": owner_id, "product": product_id, "gifted_by": gifted_by,
                 "created_at": time.time()}
        data["grants"][grant_id] = grant
        store.save()
        return grant


def pending_grants(user_id: int, kinds: tuple[str, ...] = ("giveaway", "advert", "upgrade")) -> list[dict]:
    found = [g for g in market()["grants"].values()
             if g["owner_id"] == user_id and PRODUCTS[g["product"]]["kind"] in kinds]
    return sorted(found, key=lambda g: g["created_at"])


async def take_grant(grant_id: str) -> dict | None:
    async with store.lock:
        grant = market()["grants"].pop(str(grant_id), None)
        store.save()
        return grant


async def restore_grant(grant: dict):
    async with store.lock:
        market()["grants"][grant["id"]] = grant
        store.save()


def get_entry(entry_id) -> dict | None:
    return market()["entries"].get(str(entry_id))


def find_entry(**match) -> dict | None:
    for entry in market()["entries"].values():
        if all(entry.get(k) == v for k, v in match.items()):
            return entry
    return None


def queued_entries() -> list[dict]:
    return [e for e in market()["entries"].values() if e["status"] in ("review", "approved")]


def unposted_entries(user_id: int) -> list[dict]:
    return sorted((e for e in queued_entries() if e["user_id"] == user_id), key=lambda e: e["created_at"])


async def create_entry(grant: dict, fields: dict) -> dict:
    async with store.lock:
        data = market()
        product = PRODUCTS[grant["product"]]
        entry_id = str(data["next_id"])
        data["next_id"] += 1
        now = time.time()
        entry = {
            "id": entry_id, "user_id": grant["owner_id"], "product": grant["product"], "kind": product["kind"],
            "ping": product["ping"], "gifted_by": grant.get("gifted_by"), "created_at": now,
            "priority_at": None, "instant_at": None, "status": "review", **fields,
        }
        for upgrade in data["owed_upgrades"].pop(str(grant["owner_id"]), []):
            entry[f"{upgrade}_at"] = now
        data["entries"][entry_id] = entry
        store.save()
        return entry


async def apply_upgrade(entry: dict, upgrade: str) -> bool:
    async with store.lock:
        if entry["status"] not in ("review", "approved") or entry.get(f"{upgrade}_at"):
            return False
        entry[f"{upgrade}_at"] = time.time()
        store.save()
        return True


async def owe_upgrade(user_id: int, upgrade: str):
    async with store.lock:
        owed = market()["owed_upgrades"].setdefault(str(user_id), [])
        if upgrade not in owed:
            owed.append(upgrade)
        store.save()


async def remove_upgrade(user_id: int, upgrade: str) -> int:
    async with store.lock:
        changed = 0
        for entry in unposted_entries(user_id):
            if entry.get(f"{upgrade}_at"):
                entry[f"{upgrade}_at"] = None
                changed += 1
        owed = market()["owed_upgrades"].get(str(user_id), [])
        if upgrade in owed:
            owed.remove(upgrade)
            changed += 1
        store.save()
        return changed


async def claim_status(entry: dict, expected: str | tuple[str, ...], new: str, **fields) -> bool:
    expected = (expected,) if isinstance(expected, str) else expected
    async with store.lock:
        if entry["status"] not in expected:
            return False
        entry["status"] = new
        entry.update(fields)
        store.save()
        return True


def slot_floor(when: float, lane: str) -> float:
    step = INTERVAL[lane]
    return ANCHOR + math.floor((when - ANCHOR) / step) * step


def _order(entry: dict) -> tuple:
    if entry.get("instant_at"):
        return (0, entry["instant_at"])
    if entry.get("priority_at"):
        return (1, entry["priority_at"])
    return (2, entry["created_at"])


def _last_slot() -> float:
    return max(market()["last_slot"].values(), default=0)


def _next_free_slot(lane: str, now: float) -> float:
    current = slot_floor(now, lane)
    last = _last_slot()
    return current if last < current else last + INTERVAL[lane]


def _pick(entries: list[dict], slot: float) -> dict | None:
    return next((e for e in sorted(entries, key=_order) if e["created_at"] <= slot), None)


def schedule(now: float | None = None, extra: list[dict] | None = None) -> dict[str, float]:
    now = time.time() if now is None else now
    entries = queued_entries() + (extra or [])
    times: dict[str, float] = {}

    last_instant = market()["last_instant_at"]
    when = max(now, last_instant + INSTANT_GAP) if last_instant else now
    used = 0
    for entry in sorted((e for e in entries if e.get("instant_at")), key=_order):
        times[entry["id"]] = when
        when += INSTANT_GAP
        used += 1

    for lane in LANES:
        waiting = [e for e in entries if not e.get("instant_at")]
        slot = _next_free_slot(lane, now) + used * INTERVAL[lane]
        while waiting:
            entry = _pick(waiting, slot)
            if entry:
                times[entry["id"]] = slot
                waiting.remove(entry)
            slot += INTERVAL[lane]
    return times


def queue_view(now: float | None = None) -> list[tuple[dict, float]]:
    times = schedule(now)
    return sorted(((e, times[e["id"]]) for e in queued_entries()), key=lambda pair: (pair[1], _order(pair[0])))


def position_of(entry_id: str, now: float | None = None) -> tuple[int, float]:
    view = queue_view(now)
    for index, (entry, when) in enumerate(view, start=1):
        if entry["id"] == str(entry_id):
            return index, when
    return len(view), time.time()


def calculator(now: float | None = None) -> dict[str, tuple[int, float]]:
    now = time.time() if now is None else now
    result = {}
    for label, priority in (("normal", None), ("priority", now)):
        ghost = {"id": "ghost", "kind": "giveaway", "created_at": now, "priority_at": priority, "instant_at": None}
        times = schedule(now, [ghost])
        ordered = sorted(times.items(), key=lambda pair: pair[1])
        result[label] = ([i for i, _ in ordered].index("ghost") + 1, times["ghost"])
    return result


def next_instant(now: float) -> tuple[dict | None, str]:
    ready = sorted((e for e in queued_entries() if e.get("instant_at") and e["status"] == "approved"), key=_order)
    if not ready:
        waiting = [e for e in queued_entries() if e.get("instant_at")]
        return None, "instant waiting on review" if waiting else "no instant entries"
    last = market()["last_instant_at"]
    if last and now - last < INSTANT_GAP:
        return None, f"instant holding for the {INSTANT_WINDOW_HOURS}h gap"
    return ready[0], "instant ready"


def next_for_slot(lane: str, now: float) -> tuple[dict | None, float, str]:
    slot = slot_floor(now, lane)
    if _last_slot() >= slot:
        return None, slot, "slot already used"
    lane_entries = [e for e in queued_entries() if not e.get("instant_at")]
    if not lane_entries:
        return None, slot, "nothing queued"
    approved = [e for e in lane_entries if e["status"] == "approved"]
    if not approved:
        return None, slot, "nothing approved"
    entry = _pick(approved, slot)
    if entry is None:
        return None, slot, "nothing queued before the slot"
    return entry, slot, "ready"


async def fail_post(entry: dict, before: dict, reason: str):
    async with store.lock:
        data = market()
        data["last_slot"] = {QUEUE: before["last_slot"]}
        data["last_instant_at"] = before["last_instant_at"]
        entry["status"] = "failed"
        entry["fail_reason"] = reason
        store.save()


async def claim_post(entry: dict, slot: float | None, now: float, consume: bool = True) -> dict | None:
    async with store.lock:
        if entry["status"] != "approved":
            return None
        data = market()
        lane = QUEUE
        before = {"last_slot": _last_slot(), "last_instant_at": data["last_instant_at"]}
        if not consume:
            slot = before["last_slot"]
        elif slot is None:
            data["last_instant_at"] = now
            slot = _next_free_slot(lane, now)
        data["last_slot"] = {QUEUE: max(_last_slot(), slot)}
        entry["status"] = "posted"
        entry["posted_at"] = now
        store.save()
        return before


async def start_giveaway(entry: dict, message_id: int, channel_id: int, end_at: float):
    async with store.lock:
        market()["giveaways"][str(message_id)] = {
            "entry_id": entry["id"], "channel_id": channel_id, "end_at": end_at, "entrants": [], "ended": False,
        }
        entry["message_id"], entry["channel_id"] = message_id, channel_id
        store.save()


async def toggle_entry(message_id: int, user_id: int) -> tuple[str, int]:
    async with store.lock:
        giveaway = market()["giveaways"].get(str(message_id))
        if giveaway is None or giveaway["ended"] or giveaway["end_at"] <= time.time():
            return "ended", len(giveaway["entrants"]) if giveaway else 0
        if user_id in giveaway["entrants"]:
            giveaway["entrants"].remove(user_id)
            state = "withdrawn"
        else:
            giveaway["entrants"].append(user_id)
            state = "entered"
        store.save()
        return state, len(giveaway["entrants"])


async def end_giveaway(message_id: str) -> list[int] | None:
    async with store.lock:
        giveaway = market()["giveaways"].get(str(message_id))
        if giveaway is None or giveaway["ended"]:
            return None
        giveaway["ended"] = True
        entry = get_entry(giveaway["entry_id"]) or {}
        count = min(entry.get("winners", 1), len(giveaway["entrants"]))
        giveaway["winner_ids"] = random.sample(giveaway["entrants"], count)
        store.save()
        return giveaway["winner_ids"]


def due_giveaways(now: float) -> list[str]:
    return [mid for mid, g in market()["giveaways"].items() if not g["ended"] and g["end_at"] <= now]


BANNER = "marketplace_banner.png"
FOOTER = "marketplace_footer.png"
PROMOTIONS_FOOTER = "promotions_footer.png"
QUEUE_PAGE_SIZE = 5


def files(*names: str) -> list[discord.File]:
    return [discord.File(ASSETS_DIR / n, n) for n in dict.fromkeys(names) if (ASSETS_DIR / n).exists()]


def _image(name: str) -> list[ui.Item]:
    if not (ASSETS_DIR / name).exists():
        return []
    return [ui.MediaGallery(discord.MediaGalleryItem(f"attachment://{name}"))]


def inline(text: str, limit: int = 200) -> str:
    return "`" + (text.replace("`", "'").replace("\n", " ")[:limit] or " ") + "`"


def quote(text: str, limit: int) -> str:
    return "\n".join(f"> {line}" for line in text[:limit].splitlines() or [""])


def ping_text(ping: str) -> str:
    return f"@{ping}"


def price_text(product_id: str) -> str:
    return f"{PRODUCTS[product_id]['price']:,} R$"


def panel_container(rows: list[ui.Item]) -> ui.Container:
    return ui.Container(
        *_image(BANNER),
        big_separator(),
        ui.TextDisplay(
            "# Marketplace\nBrowse everything we have on offer below, whether that's a sponsored giveaway for your "
            "server or one of our membership plans. Keep in mind that every sale is final, so we are unable to "
            "refund a purchase for any reason.\n"
        ),
        *rows,
        big_separator(),
        *_image(FOOTER),
    )


def booster_card() -> ui.LayoutView:
    return card(
        *_image(BANNER),
        big_separator(),
        ui.TextDisplay(
            "# Booster Perks\nLook below to see what you can get from supporting us a booster!\n\n"
            "- 5% off all orders\n- Access to spotlights channel\n- Custom Role"
        ),
        big_separator(),
        *_image(FOOTER),
    )


def premium_container(rows: list[ui.Item]) -> ui.Container:
    return ui.Container(
        *_image(BANNER),
        big_separator(),
        ui.TextDisplay(
            "# Premium Perks\nSupport us by purchasing premium, look below to see all the perks you get by being a "
            "premium member.\n\n- -10% Off all orders\n- Access to spotlights channel\n- 100 free credits\n- Custom Role"
        ),
        *rows,
        big_separator(),
        *_image(FOOTER),
    )


def promotions_container(everyone: ui.Button, here: ui.Button, upgrade_row: ui.ActionRow) -> ui.Container:
    return ui.Container(
        *_image(BANNER),
        big_separator(),
        ui.TextDisplay(
            "\nEvery promotion below is paid for through its linked game pass. When you've bought one, go back to "
            "the Marketplace Panel and press Claim Purchase to activate it. Your promotion then joins the queue, "
            "and how long it waits there depends on how many others are ahead of you at the time."
        ),
        big_separator(),
        ui.Section(ui.TextDisplay("## Everyone Ping\nPromote your server to all of our members at once."), accessory=everyone),
        big_separator(),
        ui.Section(ui.TextDisplay("## Here Ping\nPromote your server to every member who is online."), accessory=here),
        big_separator(),
        ui.TextDisplay(
            "## Priority & Instant Postage\nPriority moves you ahead of most of the queue. Instant Postage gets "
            "your advertisement or sponsored giveaway posted within 12 hours of buying it, or within 24 hours "
            "when another instant post is already waiting ahead of yours."
        ),
        upgrade_row,
        big_separator(),
        *_image(PROMOTIONS_FOOTER),
    )


def ping_choice_container(ping: str, rows: list[ui.Item]) -> ui.Container:
    giveaway, advert = f"giveaway_{ping}", f"ad_{ping}"
    return ui.Container(
        ui.TextDisplay(
            f"## {ping.title()} Ping\nChoose what you'd like to promote your server with.\n\n"
            f"{GIFT_BOX} **Sponsored Giveaway** - {price_text(giveaway)}\n"
            f"{CALENDAR} **Paid Advertisement** - {price_text(advert)}"
        ),
        *rows,
    )


def purchase_container(checkout: dict, rows: list[ui.Item]) -> ui.Container:
    product = PRODUCTS[checkout["product"]]
    if product["kind"] in ("giveaway", "advert"):
        after = "click the claim button, then fill out the form so your server can be advertised!"
    else:
        after = "click the claim button."
    return ui.Container(
        ui.TextDisplay(
            f"## Purchase {product['name']}\nOnce you have completed your purchase {after}\n"
            f"-# {price_text(checkout['product'])} - reserved until <t:{int(checkout['hold_expires_at'])}:R>"
        ),
        ui.Separator(),
        *rows,
        *_image(FOOTER),
    )


def purchase_url(checkout: dict) -> str:
    return f"https://www.roblox.com/catalog/{payment_item(checkout['asset_id'])['asset_id']}"


def confirmed_container(product_id: str, gifted_by: int | None, rows: list[ui.Item]) -> ui.Container:
    name = PRODUCTS[product_id]["name"]
    if gifted_by:
        text = f"{DONE} <@{gifted_by}> gifted you a **{name},** press below to set it up."
    else:
        text = f"{DONE} We have confirmed your payment for **{name},** press below to set it up."
    return ui.Container(ui.TextDisplay(text), ui.Separator(), *rows)


def upgrade_picker_container(rows: list[ui.Item]) -> ui.Container:
    return ui.Container(
        ui.TextDisplay(
            "## Priority & Instant Postage\nLook below to find adverts and giveaways you can use priority and "
            "instant postage with."
        ),
        *rows,
    )


GIVEAWAY_NOTICE = (
    "To remain eligible for the giveaway prize, you must join the listed server below before the giveaway ends, as "
    "participation in the server prior to its conclusion is required to qualify; please note that this giveaway is "
    "not affiliated with or sponsored by **Verdant Customs.**"
)


def giveaway_items(entry: dict, entries: int, end_at: float, rows: list[ui.Item]) -> list[ui.Item]:
    prize = entry["prize"]
    return [
        ui.TextDisplay(ping_text(entry["ping"])),
        ui.Container(
            ui.TextDisplay(f"# {GIFT_BOX} {prize}\n{GIVEAWAY_NOTICE}"),
            ui.Separator(),
            ui.TextDisplay(
                f"{GIFT_BOX} **Prize:** {prize}\n"
                f"{CHEERS} **Winners:** {entry['winners']}\n"
                f"{PEOPLE} **Entries:** {entries}\n"
                f"{CALENDAR} **Duration:** <t:{int(end_at)}:R>\n"
                f"{CLIP} **Invite:** {entry['invite']}"
            ),
            *rows,
        ),
    ]


def winners_card(entry: dict, winner_ids: list[int]) -> ui.LayoutView:
    mentions = ", ".join(f"<@{w}>" for w in winner_ids)
    return text_card(
        f"*Congratulations {mentions} on winning {entry['prize']}. Head over to {entry['invite']} to claim your prize.*"
    )


def advert_content(entry: dict, advertiser_name: str) -> str:
    text = entry["text"]
    link = "" if entry["invite"].lower() in text.lower() else f"\n{entry['invite']}"
    return f"{ping_text(entry['ping'])}\n\n{text}{link}\n\n-# Advertised by {advertiser_name}"[:2000]


def review_items(entry: dict, rows: list[ui.Item], ping_role_id: int | None) -> list[ui.Item]:
    buyer = f"<@{entry['user_id']}>"
    if entry["kind"] == "giveaway":
        heading = f"# {GIFT_BOX} Sponsored Giveaway Review"
        details = (
            f"{GIFT_BOX} **Prize:** {inline(entry['prize'])}\n"
            f"{CHEERS} **Winners:** `{entry['winners']}`\n"
            f"{CALENDAR} **Duration:** {inline(entry['duration_text'], 60)}\n"
            f"{CLIP} **Invite:** {entry['invite']}"
        )
    else:
        heading = f"# {CALENDAR} Paid Advertisement Review"
        details = f"{quote(entry['text'], 1500)}\n{CLIP} **Invite:** {entry['invite']}"
    items: list[ui.Item] = [ui.TextDisplay(f"<@&{ping_role_id}>")] if ping_role_id else []
    items.append(ui.Container(
        ui.TextDisplay(f"{heading}\n-# Entry #{entry['id']} - submitted by {buyer}"),
        ui.Separator(),
        ui.TextDisplay(f"{PEOPLE} **Buyer:** {buyer}\n{BELL} **Ping:** {ping_text(entry['ping'])}"),
        ui.Separator(),
        ui.TextDisplay(details),
        ui.ActionRow(ui.Button(label="Check Server", url=entry["invite"])),
        ui.Separator(),
        *rows,
    ))
    return items


def review_verdict(entry: dict) -> ui.TextDisplay:
    if entry["status"] == "denied":
        return ui.TextDisplay(f"{CROSS} Denied by <@{entry['decided_by']}> - removed from the queue.")
    return ui.TextDisplay(f"{DONE} Accepted by <@{entry['decided_by']}> - this will post at its queue slot.")


def deny_confirm_container(rows: list[ui.Item]) -> ui.Container:
    return ui.Container(
        ui.TextDisplay(
            f"### {CROSS} Are you sure you want to deny this?\n"
            "-# The advertisement will be removed from the queue and never posted."
        ),
        *rows,
    )


def queue_container(view: list[tuple[dict, float]], page: int, rows: list[ui.Item]) -> ui.Container:
    children: list[ui.Item] = [ui.TextDisplay("## Live Sponsor Queue"), ui.Separator()]
    if not view:
        children.append(ui.TextDisplay("The queue is empty right now."))
    start = page * QUEUE_PAGE_SIZE
    for number, (entry, when) in enumerate(view[start:start + QUEUE_PAGE_SIZE], start=start + 1):
        star = f"{STAR_FILLED} " if entry.get("priority_at") or entry.get("instant_at") else ""
        children += [
            ui.TextDisplay(
                f"{star}**{number}. [{KIND_NAME[entry['kind']]}]({entry['invite']})**\n"
                f"**User:** <@{entry['user_id']}>\n**Date:** <t:{int(when)}:F>"
            ),
            ui.Separator(),
        ]
    return ui.Container(*children, *rows)


def calculator_card(result: dict[str, tuple[int, float]]) -> ui.LayoutView:
    normal, priority = result["normal"], result["priority"]
    return card(
        ui.TextDisplay("## Queue Calculator\nEstimated posting date if you submitted a giveaway right now."),
        ui.Separator(),
        ui.TextDisplay(
            f"{STAR_FILLED} **Without Priority:** Position {normal[0]} • <t:{int(normal[1])}:F>\n"
            f"{STAR_FILLED} **With Priority:** Position {priority[0]} • <t:{int(priority[1])}:F>"
        ),
    )


def nothing_to_claim(roblox_name: str | None) -> str:
    return (
        "You have no unclaimed purchases. Note that purchases can only be claimed within 48 hours of purchase, if "
        "you believe you're missing one please contact support through a support ticket.\n\n"
        f"**Connected Roblox account:** `{roblox_name or 'not linked'}` If that is the wrong account, re-verify "
        "your Roblox account and try again."
    )


NOTHING_QUEUED = "Oops, looks like you dont have an advert or sponsored giveaway to use this with, buy one above."

PREMIUM_GRANTED = f"{DONE} We have confirmed your payment. You now have **Premium**."
ENTERED = f"{DONE} You're entered! Click Enter again to withdraw."
WITHDREW = "You've withdrawn from this giveaway."
GIVEAWAY_OVER = f"{CROSS} This giveaway has ended."
NOT_VERIFIED = f"{CROSS} You need to verify your Roblox account before you can purchase."
BAD_INVITE = (
    f"{CROSS} That invite isn't a valid link. Your purchase is saved, press the set up button again and enter "
    "your server invite, like `discord.gg/yourserver`."
)


def upgrade_saved(upgrade_name: str) -> str:
    return (
        f"{DONE} We have confirmed your payment for **{upgrade_name}**. You have nothing in the queue to use it "
        "on yet, so it's saved: once you have an advert or sponsored giveaway queued, press **Claim Purchase** on "
        "the marketplace panel to apply it."
    )


def busy(frees_at: float) -> str:
    return f"Both checkouts are busy right now. One frees up <t:{int(frees_at)}:R>, try again then."


def queued(position: int, when: float) -> str:
    return (
        f"{DONE} You're in the queue at position **{position}**, estimated posting <t:{int(when)}:F>.\n"
        "-# Your advert is being reviewed before it posts."
    )


def upgrade_applied(upgrade_name: str, position: int, when: float) -> str:
    return (
        f"{DONE} Applied **{upgrade_name}** - you're now at position **{position}**, "
        f"estimated posting <t:{int(when)}:F>."
    )


async def log_log(
    client: discord.Client,
    emoji: str,
    title: str,
    fields: list[tuple[str, object]],
    advert: str | None = None,
    jump_url: str | None = None,
):
    lines = [f"{ARROW} **{name}** - {value}" for name, value in fields if value not in (None, "")]
    children: list[ui.Item] = [ui.TextDisplay(f"### {emoji} {title}\n" + "\n".join(lines))]
    if advert:
        children += [ui.Separator(), ui.TextDisplay(f"**Advertisement**\n{quote(advert, 1200)}")]
    stamp = f"-# <t:{int(time.time())}:f>" + (f" - [Jump to message]({jump_url})" if jump_url else "")
    children += [ui.Separator(), ui.TextDisplay(stamp), *_image(FOOTER)]
    view = ui.LayoutView()
    view.add_item(ui.Container(*children))
    try:
        channel = client.get_channel(MARKETPLACE_LOG_CHANNEL_ID) or await client.fetch_channel(MARKETPLACE_LOG_CHANNEL_ID)
        await channel.send(view=view, files=files(FOOTER), allowed_mentions=discord.AllowedMentions.none())
    except discord.HTTPException as e:
        print(f"Marketplace log '{title}' failed: {e}")


def _entry_fields(entry: dict) -> list[tuple[str, object]]:
    return [
        ("Entry", f"#{entry['id']}"),
        ("Buyer", f"<@{entry['user_id']}>"),
        ("Type", KIND_NAME[entry["kind"]]),
        ("Ping", ping_text(entry["ping"])),
    ]


def _details(entry: dict) -> list[tuple[str, object]]:
    if entry["kind"] != "giveaway":
        return []
    return [("Prize", entry["prize"]), ("Winners", entry["winners"]), ("Duration", entry["duration_text"]),
            ("Invite", entry["invite"])]


def _upgrade(entry: dict) -> str | None:
    return next((UPGRADE_NAME[u] for u in ("instant", "priority") if entry.get(f"{u}_at")), None)


async def log_purchase_claimed(client, checkout: dict):
    await log_log(client, TAP, "Purchase Claimed", [
        ("Buyer", f"<@{checkout['user_id']}>"),
        ("Roblox", f"{checkout.get('roblox_name') or 'unknown'} ({checkout['roblox_id']})" if checkout.get("roblox_id") else None),
        ("Product", PRODUCTS[checkout["product"]]["name"]),
        ("Price", f"{ROBUX} {checkout['price']:,}"),
    ])


async def log_gift(client, sender_id: int, recipient_id: int, product_id: str, delivered: bool):
    await log_log(client, GIFT, "Gift Delivered" if delivered else "Gift Undeliverable", [
        ("From", f"<@{sender_id}>"),
        ("To", f"<@{recipient_id}>"),
        ("Product", PRODUCTS[product_id]["name"]),
        ("Status", "Sent by DM" if delivered else "DMs closed, saved for them to claim from the panel"),
    ])


async def log_queued(client, entry: dict, position: int, when: float):
    giveaway = entry["kind"] == "giveaway"
    await log_log(
        client, PARTY if giveaway else CALENDAR, f"{KIND_NAME[entry['kind']]} Queued",
        _entry_fields(entry) + [
            ("Position", position),
            ("Estimated posting", f"<t:{int(when)}:F>"),
            ("Gifted by", f"<@{entry['gifted_by']}>" if entry.get("gifted_by") else None),
        ] + _details(entry),
        advert=None if giveaway else entry["text"],
    )


async def log_reviewed(client, entry: dict, reviewer_id: int, accepted: bool):
    await log_log(client, DONE if accepted else CROSS, f"Advertisement {'Accepted' if accepted else 'Denied'}", [
        ("Entry", f"#{entry['id']}"),
        ("Buyer", f"<@{entry['user_id']}>"),
        ("Ping", ping_text(entry["ping"])),
        ("Reviewed by", f"<@{reviewer_id}>"),
        ("Outcome", "Will post at its queue slot" if accepted else "Removed from the queue"),
    ])


async def log_upgrade_applied(client, entry: dict, upgrade: str, position: int, when: float):
    await log_log(client, WARNING, f"{UPGRADE_NAME[upgrade]} Applied", [
        ("Entry", f"#{entry['id']}"),
        ("Buyer", f"<@{entry['user_id']}>"),
        ("New position", position),
        ("Estimated posting", f"<t:{int(when)}:F>"),
    ])


async def log_posted(client, entry: dict, message: discord.Message):
    giveaway = entry["kind"] == "giveaway"
    await log_log(
        client, PLANE, f"{KIND_NAME[entry['kind']]} Posted",
        _entry_fields(entry) + [("Channel", message.channel.mention), ("Upgrade", _upgrade(entry))] + _details(entry),
        advert=None if giveaway else entry["text"],
        jump_url=message.jump_url,
    )


async def log_post_failed(client, entry: dict, reason: str):
    await log_log(client, CROSS, "Posting Failed", [
        ("Entry", f"#{entry['id']}"), ("Buyer", f"<@{entry['user_id']}>"), ("Reason", reason),
    ])


async def log_giveaway_ended(client, entry: dict, entries: int, winner_ids: list[int], jump_url: str | None):
    await log_log(client, WINNER, "Sponsored Giveaway Ended", [
        ("Prize", entry["prize"]),
        ("Entries", entries),
        ("Winners", ", ".join(f"<@{w}>" for w in winner_ids) or "None"),
        ("Invite", entry["invite"]),
    ], jump_url=jump_url)


async def log_removed(client, entry: dict, state: str, remover_id: int, message_note: str):
    await log_log(client, CROSS, f"{KIND_NAME[entry['kind']]} Removed", [
        ("Entry", f"#{entry['id']}"),
        ("Buyer", f"<@{entry['user_id']}>"),
        ("Type", KIND_NAME[entry["kind"]]),
        ("State", state),
        ("Removed by", f"<@{remover_id}>"),
        ("Message", message_note),
    ])


REDRAW_SECONDS = 3


def can_review(member: discord.Member) -> bool:
    return member.guild_permissions.administrator or any(r.id == ADVERT_REVIEW_PING_ROLE_ID for r in member.roles)


class BrowseSelect(ui.Select):
    def __init__(self):
        super().__init__(
            custom_id="market:browse", placeholder="Browse our market", min_values=1, max_values=1,
            options=[
                discord.SelectOption(label="Server Promotions", value="promotions"),
                discord.SelectOption(label="Booster Perks", value="booster"),
                discord.SelectOption(label="Our Membership", value="membership"),
            ],
        )

    async def callback(self, interaction: discord.Interaction):
        choice = self.values[0]
        if choice == "promotions":
            view, attach = PromotionsView(), files(BANNER, PROMOTIONS_FOOTER)
        elif choice == "booster":
            view, attach = booster_card(), files(BANNER, FOOTER)
        else:
            view, attach = PremiumView(), files(BANNER, FOOTER)
        await interaction.response.send_message(view=view, files=attach, ephemeral=True)


class PanelView(ui.LayoutView):
    def __init__(self):
        super().__init__(timeout=None)
        claim = ui.Button(custom_id="market:claim", style=discord.ButtonStyle.primary, label="Claim Purchase",
                          emoji=partial_emoji("GIFT_CARD"))
        queue = ui.Button(custom_id="market:queue", style=discord.ButtonStyle.secondary, label="View Queue",
                          emoji=partial_emoji("CALENDAR"))
        claim.callback = claim_purchase
        queue.callback = self.queue
        self.add_item(panel_container([ui.ActionRow(BrowseSelect()), ui.ActionRow(claim, queue)]))

    async def queue(self, interaction: discord.Interaction):
        await interaction.response.send_message(view=QueueView(0), ephemeral=True,
                                                allowed_mentions=discord.AllowedMentions.none())


def _buy_button(product_id: str, label: str) -> ui.Button:
    button = ui.Button(custom_id=f"market:buy:{product_id}", style=discord.ButtonStyle.secondary, label=label)

    async def callback(interaction: discord.Interaction):
        await interaction.response.send_modal(PurchaseModal(product_id))

    button.callback = callback
    return button


class PromotionsView(ui.LayoutView):
    def __init__(self):
        super().__init__(timeout=None)
        everyone = ui.Button(custom_id="market:ping:everyone", style=discord.ButtonStyle.secondary, label="Purchase")
        here = ui.Button(custom_id="market:ping:here", style=discord.ButtonStyle.secondary, label="Purchase")
        everyone.callback = self.pick_everyone
        here.callback = self.pick_here
        upgrades = ui.ActionRow(
            _buy_button("priority", "Purchase Priority"), _buy_button("instant", "Purchase Instant Postage")
        )
        self.add_item(promotions_container(everyone, here, upgrades))

    async def pick_everyone(self, interaction: discord.Interaction):
        await interaction.response.send_message(view=PingChoiceView("everyone"), ephemeral=True)

    async def pick_here(self, interaction: discord.Interaction):
        await interaction.response.send_message(view=PingChoiceView("here"), ephemeral=True)


class PingChoiceView(ui.LayoutView):
    def __init__(self, ping: str):
        super().__init__(timeout=None)
        self.add_item(ping_choice_container(ping, [ui.ActionRow(
            _buy_button(f"giveaway_{ping}", f"Sponsored Giveaway - {price_text(f'giveaway_{ping}')}"),
            _buy_button(f"ad_{ping}", f"Paid Advertisement - {price_text(f'ad_{ping}')}"),
        )]))


class PremiumView(ui.LayoutView):
    def __init__(self):
        super().__init__(timeout=None)
        self.add_item(premium_container([ui.ActionRow(_buy_button("premium", "Purchase Premium"))]))


class PurchaseModal(ui.Modal):
    def __init__(self, product_id: str):
        super().__init__(title=f"Purchase {PRODUCTS[product_id]['name']}"[:45])
        self.product_id = product_id
        self.who = ui.Select(placeholder="Choose personal or gift", required=True, options=[
            discord.SelectOption(label="Personal", value="self"),
            discord.SelectOption(label="Gift", value="gift"),
        ])
        self.recipient = ui.UserSelect(placeholder="Select who should receive this", required=False)
        self.add_item(ui.Label(text="Recipient", component=self.who))
        self.add_item(ui.Label(text="Gift Recipient (required if Gift)", component=self.recipient))

    async def on_submit(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True, thinking=True)
        reply = interaction.edit_original_response
        buyer = interaction.user
        product = PRODUCTS[self.product_id]

        gift = self.who.values[0] == "gift"
        if gift and not self.recipient.values:
            return await reply(view=text_card(f"{CROSS} Choose who the gift is for in **Gift Recipient**."))
        owner = self.recipient.values[0] if gift else buyer
        if owner.bot or (gift and owner.id == buyer.id):
            return await reply(view=text_card(f"{CROSS} Pick another member to gift this to."))

        if buyer.id in MARKETPLACE_TEST_USER_IDS:
            link = store.roblox_links.get(str(buyer.id)) or {}
            checkout = {"product": self.product_id, "user_id": buyer.id, "owner_id": owner.id,
                        "price": product["price"], "roblox_id": link.get("roblox_id"),
                        "roblox_name": link.get("username")}
            await log_purchase_claimed(interaction.client, checkout)
            return await fulfil(interaction, checkout)

        account = await get_roblox_account(buyer.id, interaction.guild.id)
        if account is None:
            return await reply(view=text_card(NOT_VERIFIED))

        checkout, frees_at = await open_checkout(
            buyer.id, owner.id, self.product_id, account["roblox_id"], account.get("username")
        )
        if checkout is None:
            return await reply(view=text_card(busy(frees_at)))
        if not await set_collectible_price(checkout["collectible_id"], checkout["price"]):
            await cancel_checkout(checkout["id"])
            return await reply(view=text_card(
                f"{CROSS} Roblox wouldn't let me set up your checkout. Nothing was charged, try again in a moment."
            ))
        await reply(view=PurchaseView(checkout), attachments=files(FOOTER))


class PurchaseView(ui.LayoutView):
    def __init__(self, checkout: dict):
        super().__init__(timeout=None)
        claim = ui.Button(custom_id="market:claim", style=discord.ButtonStyle.secondary, label="Claim Purchase")
        claim.callback = claim_purchase
        self.add_item(purchase_container(checkout, [ui.ActionRow(
            ui.Button(label="Purchase", url=purchase_url(checkout)), claim,
        )]))


async def claim_purchase(interaction: discord.Interaction):
    await interaction.response.defer(ephemeral=True, thinking=True)
    user = interaction.user
    checkouts = open_checkouts(user.id)

    if checkouts:
        try:
            sales = await get_group_sales(ROBLOX_GROUP_ID, limit=100)
        except RobloxError as e:
            print(f"Marketplace couldn't read group sales: {e}")
            return await interaction.followup.send(
                view=text_card(f"{CROSS} I couldn't reach Roblox to check your purchase. Try again in a minute."),
                ephemeral=True,
            )
        for checkout in checkouts:
            sale = match_sale(checkout, sales)
            if sale and await claim_sale(checkout, sale["idHash"]):
                await log_purchase_claimed(interaction.client, checkout)
                return await fulfil(interaction, checkout)

    grants = pending_grants(user.id)
    if grants:
        return await interaction.followup.send(view=grant_view(grants[0], user.id), ephemeral=True)

    link = store.roblox_links.get(str(user.id)) or {}
    name = checkouts[0].get("roblox_name") if checkouts else link.get("username")
    await interaction.followup.send(view=text_card(nothing_to_claim(name)), ephemeral=True)


async def fulfil(interaction: discord.Interaction, checkout: dict):
    client, buyer = interaction.client, interaction.user
    product_id = checkout["product"]
    product = PRODUCTS[product_id]
    owner_id = checkout["owner_id"]
    gift = owner_id != buyer.id
    send = interaction.followup.send

    if product["kind"] == "role":
        member = interaction.guild.get_member(owner_id)
        role = interaction.guild.get_role(PREMIUM_ROLE_ID)
        try:
            await member.add_roles(role, reason=f"Premium purchased by {buyer}")
        except (discord.HTTPException, AttributeError) as e:
            print(f"Couldn't give Premium to {owner_id}: {e}")
            return await send(view=text_card(
                f"{CROSS} Your payment is confirmed but I couldn't give the Premium role. Please open a support ticket."
            ), ephemeral=True)
        if gift:
            await log_gift(client, buyer.id, owner_id, product_id, True)
            return await send(view=text_card(f"{DONE} <@{owner_id}> now has **Premium**, gifted by you."), ephemeral=True)
        return await send(view=text_card(PREMIUM_GRANTED), ephemeral=True)

    grant = await add_grant(owner_id, product_id, gifted_by=buyer.id if gift else None)
    if not gift:
        return await send(view=grant_view(grant, buyer.id), ephemeral=True)

    delivered = await dm_grant(client, grant)
    await log_gift(client, buyer.id, owner_id, product_id, delivered)
    if delivered:
        await send(view=text_card(f"{DONE} Your gift of **{product['name']}** was sent to <@{owner_id}>."), ephemeral=True)
    else:
        await send(view=text_card(
            f"{DONE} Your payment is confirmed, but <@{owner_id}> has their DMs closed. It's saved for them: "
            "they can press **Claim Purchase** on the marketplace panel to set it up."
        ), ephemeral=True)


async def dm_grant(client: discord.Client, grant: dict) -> bool:
    try:
        user = client.get_user(grant["owner_id"]) or await client.fetch_user(grant["owner_id"])
        await user.send(view=grant_view(grant, grant["owner_id"]))
        return True
    except discord.HTTPException:
        return False


def grant_view(grant: dict, user_id: int) -> ui.LayoutView:
    if PRODUCTS[grant["product"]]["kind"] == "upgrade":
        entries = unposted_entries(user_id)
        if not entries:
            return text_card(upgrade_saved(PRODUCTS[grant["product"]]["name"]))
        return UpgradePickerView(entries)
    return SetupView(grant)


class SetupView(ui.LayoutView):
    def __init__(self, grant: dict | None = None):
        super().__init__(timeout=None)
        self.grant_id = grant["id"] if grant else None
        kind = PRODUCTS[grant["product"]]["kind"] if grant else "giveaway"
        setup = ui.Button(custom_id="market:setup", style=discord.ButtonStyle.primary,
                          label=f"Set Up {KIND_NAME[kind]}", emoji=partial_emoji("GIFT_BOX"))
        setup.callback = self.setup
        row = ui.ActionRow(setup)
        self.add_item(confirmed_container(grant["product"], grant.get("gifted_by"), [row]) if grant else row)

    async def setup(self, interaction: discord.Interaction):
        pending = pending_grants(interaction.user.id, ("giveaway", "advert"))
        grant = next((g for g in pending if g["id"] == self.grant_id), None) or (pending[0] if pending else None)
        if grant is None:
            return await interaction.response.send_message(
                view=text_card(f"{CROSS} This has already been set up."), ephemeral=True
            )
        form = GiveawayForm if PRODUCTS[grant["product"]]["kind"] == "giveaway" else AdvertForm
        await interaction.response.send_modal(form(grant))


class _SetupForm(ui.Modal):
    def __init__(self, grant: dict, title: str):
        super().__init__(title=title)
        self.grant = grant

    def fields(self) -> dict:
        raise NotImplementedError

    async def on_submit(self, interaction: discord.Interaction):
        invite = normalise_invite(self.invite.value)
        if invite is None:
            return await interaction.response.send_message(view=text_card(BAD_INVITE), ephemeral=True)
        await interaction.response.defer(ephemeral=True, thinking=True)

        grant = await take_grant(self.grant["id"])
        if grant is None:
            return await interaction.followup.send(view=text_card(f"{CROSS} This has already been set up."), ephemeral=True)
        entry = await create_entry(grant, {"invite": invite, **self.fields()})
        if interaction.user.id in MARKETPLACE_TEST_USER_IDS:
            await claim_status(entry, "review", "approved", decided_by=interaction.user.id)
            message = await post_entry(interaction.client, entry, None, time.time(), consume=False)
            text = f"{DONE} Posted: {message.jump_url}" if message else f"{CROSS} It couldn't be posted, check the log channel."
            return await interaction.followup.send(view=text_card(text), ephemeral=True)
        await send_for_review(interaction.client, entry)
        position, when = position_of(entry["id"])
        await log_queued(interaction.client, entry, position, when)
        await interaction.followup.send(view=text_card(queued(position, when)), ephemeral=True)


class GiveawayForm(_SetupForm):
    def __init__(self, grant: dict):
        super().__init__(grant, "Sponsored Giveaway")
        self.duration = ui.TextInput(default="10 days", required=True, max_length=40)
        self.winners = ui.TextInput(default="1", required=True, max_length=3)
        self.invite = ui.TextInput(placeholder="discord.gg/yourserver", required=True, max_length=200)
        self.prize = ui.TextInput(required=True, max_length=150)
        self.add_item(ui.Label(text="Duration", component=self.duration))
        self.add_item(ui.Label(text="Number of winners", component=self.winners))
        self.add_item(ui.Label(text="Server invite link", component=self.invite))
        self.add_item(ui.Label(text="Prize", component=self.prize))

    def fields(self) -> dict:
        return {
            "prize": self.prize.value.strip(),
            "winners": parse_winners(self.winners.value),
            "duration_text": self.duration.value.strip(),
            "duration_seconds": parse_duration(self.duration.value),
        }


class AdvertForm(_SetupForm):
    def __init__(self, grant: dict):
        super().__init__(grant, "Paid Advertisement")
        self.text = ui.TextInput(style=discord.TextStyle.paragraph, required=True, max_length=1500)
        self.invite = ui.TextInput(placeholder="discord.gg/yourserver", required=True, max_length=200)
        self.add_item(ui.Label(text="Advertisement", component=self.text))
        self.add_item(ui.Label(text="Server invite link", component=self.invite))

    def fields(self) -> dict:
        return {"text": self.text.value.strip()}


class UpgradePickerView(ui.LayoutView):
    def __init__(self, entries: list[dict] | None = None):
        super().__init__(timeout=None)
        options = [
            discord.SelectOption(
                label=f"#{e['id']} {KIND_NAME[e['kind']]}"[:100], value=e["id"],
                description=(e.get("prize") or e.get("text") or "")[:100] or None,
            )
            for e in (entries or [])[:25]
        ] or [discord.SelectOption(label="Nothing queued", value="none")]
        pick = ui.Select(custom_id="market:upgrade", placeholder="Your queued promotions", options=options)
        pick.callback = self.apply
        row = ui.ActionRow(pick)
        self.add_item(upgrade_picker_container([row]) if entries is not None else row)

    async def apply(self, interaction: discord.Interaction):
        user = interaction.user
        entry = get_entry(interaction.data["values"][0])
        grants = pending_grants(user.id, ("upgrade",))
        if not grants:
            return await interaction.response.edit_message(view=text_card(f"{CROSS} You have no upgrade left to use."))
        if entry is None or entry["user_id"] != user.id or entry["status"] not in ("review", "approved"):
            return await interaction.response.send_message(view=text_card(NOTHING_QUEUED), ephemeral=True)
        grant = next((g for g in grants if not entry.get(f"{g['product']}_at")), None)
        if grant is None:
            return await interaction.response.send_message(
                view=text_card(f"{CROSS} That promotion already has this upgrade, pick another."), ephemeral=True
            )
        await interaction.response.defer()
        if await take_grant(grant["id"]) is None:
            return
        upgrade = grant["product"]
        if not await apply_upgrade(entry, upgrade):
            await restore_grant(grant)
            return await interaction.edit_original_response(view=text_card(f"{CROSS} That couldn't be upgraded, try another."))
        position, when = position_of(entry["id"])
        await log_upgrade_applied(interaction.client, entry, upgrade, position, when)
        await interaction.edit_original_response(
            view=text_card(upgrade_applied(UPGRADE_NAME[upgrade], position, when))
        )


async def post_entry(client: discord.Client, entry: dict, slot: float | None, now: float, consume: bool = True):
    before = await claim_post(entry, slot, now, consume)
    if before is None:
        return None
    giveaway = entry["kind"] == "giveaway"
    channel_id = SPONSORED_GIVEAWAY_CHANNEL_ID if giveaway else PAID_AD_CHANNEL_ID
    pings = discord.AllowedMentions(everyone=True, users=False, roles=False)
    try:
        channel = client.get_channel(channel_id) or await client.fetch_channel(channel_id)
        if giveaway:
            end_at = now + entry["duration_seconds"]
            message = await channel.send(view=GiveawayView(entry, 0, end_at), allowed_mentions=pings)
        else:
            buyer = client.get_user(entry["user_id"]) or await client.fetch_user(entry["user_id"])
            message = await channel.send(advert_content(entry, buyer.name), allowed_mentions=pings)
    except discord.HTTPException as e:
        print(f"[marketplace] posting entry #{entry['id']} failed: {e}")
        await fail_post(entry, before, str(e)[:200])
        await log_post_failed(client, entry, str(e)[:300])
        return None
    if giveaway:
        await start_giveaway(entry, message.id, channel.id, end_at)
    else:
        async with store.lock:
            entry["message_id"], entry["channel_id"] = message.id, channel.id
            store.save()
    await log_posted(client, entry, message)
    return message


async def send_for_review(client: discord.Client, entry: dict):
    try:
        channel = client.get_channel(ADVERT_REVIEW_CHANNEL_ID) or await client.fetch_channel(ADVERT_REVIEW_CHANNEL_ID)
        message = await channel.send(
            view=ReviewView(entry, ping=True), allowed_mentions=discord.AllowedMentions(roles=True, users=False)
        )
    except discord.HTTPException as e:
        print(f"Couldn't send entry #{entry['id']} for review: {e}")
        return
    async with store.lock:
        entry["review_message_id"] = message.id
        store.save()


class ReviewView(ui.LayoutView):
    def __init__(self, entry: dict | None = None, ping: bool = False):
        super().__init__(timeout=None)
        accept = ui.Button(custom_id="advert_review_accept", style=discord.ButtonStyle.success, label="Accept")
        deny = ui.Button(custom_id="advert_review_deny", style=discord.ButtonStyle.danger, label="Deny")
        accept.callback = self.accept
        deny.callback = self.deny
        row = ui.ActionRow(accept, deny)
        if entry is None:
            self.add_item(row)
            return
        rows = [row] if entry["status"] == "review" else [review_verdict(entry)]
        for item in review_items(entry, rows, ADVERT_REVIEW_PING_ROLE_ID if ping else None):
            self.add_item(item)

    async def _entry(self, interaction: discord.Interaction) -> dict | None:
        if not can_review(interaction.user):
            await interaction.response.send_message(view=text_card(NO_PERMISSION), ephemeral=True)
            return None
        entry = find_entry(review_message_id=interaction.message.id)
        if entry is None or entry["status"] != "review":
            await interaction.response.send_message(view=text_card(f"{CROSS} This has already been decided."), ephemeral=True)
            return None
        return entry

    async def accept(self, interaction: discord.Interaction):
        entry = await self._entry(interaction)
        if entry is None:
            return
        if not await claim_status(entry, "review", "approved", decided_by=interaction.user.id):
            return await interaction.response.send_message(view=text_card(f"{CROSS} This has already been decided."), ephemeral=True)
        await interaction.response.edit_message(view=ReviewView(entry), allowed_mentions=discord.AllowedMentions.none())
        await log_reviewed(interaction.client, entry, interaction.user.id, True)

    async def deny(self, interaction: discord.Interaction):
        entry = await self._entry(interaction)
        if entry is None:
            return
        await interaction.response.send_message(view=DenyConfirmView(entry, interaction.message), ephemeral=True)


class DenyConfirmView(ui.LayoutView):
    def __init__(self, entry: dict, review_message: discord.Message):
        super().__init__(timeout=300)
        self.entry, self.review_message = entry, review_message
        yes = ui.Button(style=discord.ButtonStyle.danger, label="Yes, deny it")
        cancel = ui.Button(style=discord.ButtonStyle.secondary, label="Cancel")
        yes.callback = self.confirm
        cancel.callback = self.cancel
        self.add_item(deny_confirm_container([ui.ActionRow(yes, cancel)]))

    async def confirm(self, interaction: discord.Interaction):
        entry = self.entry
        if not await claim_status(entry, "review", "denied", decided_by=interaction.user.id):
            return await interaction.response.edit_message(view=text_card(f"{CROSS} This has already been decided."))
        await interaction.response.edit_message(view=text_card(f"{CROSS} Denied and removed from the queue."))
        try:
            await self.review_message.edit(view=ReviewView(entry), allowed_mentions=discord.AllowedMentions.none())
        except discord.HTTPException as e:
            print(f"Couldn't rewrite the review card for entry #{entry['id']}: {e}")
        await log_reviewed(interaction.client, entry, interaction.user.id, False)

    async def cancel(self, interaction: discord.Interaction):
        await interaction.response.edit_message(view=text_card("Cancelled, nothing was denied."))


class QueueView(ui.LayoutView):
    def __init__(self, page: int):
        super().__init__(timeout=600)
        view = queue_view()
        pages = max(1, -(-len(view) // QUEUE_PAGE_SIZE))
        self.page = min(max(page, 0), pages - 1)
        previous = ui.Button(style=discord.ButtonStyle.secondary, label="Previous", disabled=self.page == 0)
        counter = ui.Button(style=discord.ButtonStyle.secondary, label=f"{self.page + 1}/{pages}", disabled=True)
        following = ui.Button(style=discord.ButtonStyle.secondary, label="Next", disabled=self.page >= pages - 1)
        calculator = ui.Button(style=discord.ButtonStyle.primary, label="Calculator", emoji=partial_emoji("CALENDAR"))
        previous.callback = self.previous
        following.callback = self.following
        calculator.callback = self.calculator
        self.add_item(queue_container(view, self.page, [ui.ActionRow(previous, counter, following, calculator)]))

    async def _turn(self, interaction: discord.Interaction, page: int):
        await interaction.response.edit_message(view=QueueView(page), allowed_mentions=discord.AllowedMentions.none())

    async def previous(self, interaction: discord.Interaction):
        await self._turn(interaction, self.page - 1)

    async def following(self, interaction: discord.Interaction):
        await self._turn(interaction, self.page + 1)

    async def calculator(self, interaction: discord.Interaction):
        await interaction.response.send_message(view=calculator_card(calculator()), ephemeral=True)


class GiveawayView(ui.LayoutView):
    def __init__(self, entry: dict | None = None, entries: int = 0, end_at: float = 0, ended: bool = False):
        super().__init__(timeout=None)
        enter = ui.Button(custom_id="sponsored_enter", style=discord.ButtonStyle.primary, label="Enter Giveaway",
                          emoji=partial_emoji("GIFT_BOX"), disabled=ended)
        count = ui.Button(custom_id="sponsored_count", style=discord.ButtonStyle.secondary, label=str(entries),
                          emoji=partial_emoji("PEOPLE"), disabled=True)
        enter.callback = self.enter
        if entry is None:
            self.add_item(ui.ActionRow(enter, count))
            return
        row = ui.ActionRow(ui.Button(label="Join Server", url=entry["invite"]), enter, count)
        for item in giveaway_items(entry, entries, end_at, [row]):
            self.add_item(item)

    async def enter(self, interaction: discord.Interaction):
        state, _ = await toggle_entry(interaction.message.id, interaction.user.id)
        text = {"entered": ENTERED, "withdrawn": WITHDREW}.get(state, GIVEAWAY_OVER)
        await interaction.response.send_message(view=text_card(text), ephemeral=True)
        if state != "ended":
            schedule_redraw(interaction.message)


_redraws: dict[int, asyncio.Task] = {}


def schedule_redraw(message: discord.Message):
    if message.id in _redraws and not _redraws[message.id].done():
        return
    _redraws[message.id] = asyncio.create_task(_redraw(message))


async def _redraw(message: discord.Message):
    await asyncio.sleep(REDRAW_SECONDS)
    giveaway = market()["giveaways"].get(str(message.id))
    entry = get_entry(giveaway["entry_id"]) if giveaway else None
    if not entry or giveaway["ended"]:
        return
    try:
        await message.edit(
            view=GiveawayView(entry, len(giveaway["entrants"]), giveaway["end_at"]),
            allowed_mentions=discord.AllowedMentions.none(),
        )
    except discord.HTTPException as e:
        print(f"Couldn't redraw giveaway {message.id}: {e}")


def persistent_views() -> list[ui.LayoutView]:
    return [PanelView(), PromotionsView(), PingChoiceView("everyone"), PingChoiceView("here"), PremiumView(),
            SetupView(), UpgradePickerView(), ReviewView(), GiveawayView()]


QUEUE_PRODUCTS = [p for p, v in PRODUCTS.items() if v["kind"] in ("giveaway", "advert")]
UPGRADE_CHOICES = [app_commands.Choice(name=name, value=key) for key, name in UPGRADE_NAME.items()]


def _can_gift(member: discord.Member) -> bool:
    return member.guild_permissions.administrator or any(r.id == MARKETPLACE_GIFT_ROLE_ID for r in member.roles)


class Marketplace(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot
        self._last_reasons: dict[str, str] = {}

    async def cog_load(self):
        for view in persistent_views():
            self.bot.add_view(view)
        self.post_loop.start()
        self.giveaway_loop.start()
        self.expire_loop.start()

    async def cog_unload(self):
        self.post_loop.cancel()
        self.giveaway_loop.cancel()
        self.expire_loop.cancel()

    def _note(self, lane: str, reason: str):
        if self._last_reasons.get(lane) != reason:
            self._last_reasons[lane] = reason
            print(f"[marketplace] {lane}: {reason}")

    @tasks.loop(minutes=5)
    async def post_loop(self):
        now = time.time()
        entry, reason = next_instant(now)
        self._note("instant", reason)
        if entry and await self._post(entry, None, now):
            return
        for lane in LANES:
            entry, slot, reason = next_for_slot(lane, now)
            self._note(lane, reason)
            if entry:
                await self._post(entry, slot, now)

    @post_loop.before_loop
    async def _before_post(self):
        await self.bot.wait_until_ready()

    async def _post(self, entry: dict, slot: float | None, now: float) -> bool:
        return await post_entry(self.bot, entry, slot, now) is not None

    @tasks.loop(seconds=30)
    async def giveaway_loop(self):
        for message_id in due_giveaways(time.time()):
            winners = await end_giveaway(message_id)
            if winners is None:
                continue
            giveaway = market()["giveaways"][message_id]
            entry = get_entry(giveaway["entry_id"])
            if entry is None:
                continue
            jump = None
            try:
                channel = self.bot.get_channel(giveaway["channel_id"]) or await self.bot.fetch_channel(giveaway["channel_id"])
                partial = channel.get_partial_message(int(message_id))
                jump = partial.jump_url
                try:
                    await partial.edit(
                        view=GiveawayView(entry, len(giveaway["entrants"]), giveaway["end_at"], ended=True),
                        allowed_mentions=discord.AllowedMentions.none(),
                    )
                except discord.HTTPException:
                    pass
                reference = partial.to_reference(fail_if_not_exists=False)
                if winners:
                    await channel.send(view=winners_card(entry, winners), reference=reference,
                                       allowed_mentions=discord.AllowedMentions(users=True))
                else:
                    await channel.send(f"{CROSS} **{entry['prize']}** ended with no entries.", reference=reference,
                                       allowed_mentions=discord.AllowedMentions.none())
            except discord.HTTPException as e:
                print(f"[marketplace] announcing giveaway {message_id} failed: {e}")
            await log_giveaway_ended(self.bot, entry, len(giveaway["entrants"]), winners, jump)

    @giveaway_loop.before_loop
    async def _before_giveaways(self):
        await self.bot.wait_until_ready()

    @tasks.loop(seconds=30)
    async def expire_loop(self):
        await expire()

    @app_commands.command(name="marketplace", description="Send the marketplace panel")
    @app_commands.guild_only()
    async def marketplace(self, interaction: discord.Interaction):
        if not interaction.user.guild_permissions.administrator:
            return await send_denied(interaction, NO_PERMISSION)
        await interaction.channel.send(view=PanelView(), files=files(BANNER, FOOTER))
        await interaction.response.send_message(view=text_card(f"{DONE} Marketplace panel sent."), ephemeral=True)

    @app_commands.command(name="giftgiveaway", description="Give someone a free giveaway or advert")
    @app_commands.guild_only()
    @app_commands.describe(user="Who gets it", product="What to give (defaults to a @here giveaway)",
                           upgrade="An upgrade to put on it once they set it up")
    @app_commands.choices(
        product=[app_commands.Choice(name=PRODUCTS[p]["name"], value=p) for p in QUEUE_PRODUCTS],
        upgrade=UPGRADE_CHOICES,
    )
    async def giftgiveaway(self, interaction: discord.Interaction, user: discord.Member,
                           product: app_commands.Choice[str] | None = None,
                           upgrade: app_commands.Choice[str] | None = None):
        if not _can_gift(interaction.user):
            return await send_denied(interaction, NO_PERMISSION)
        await interaction.response.defer(ephemeral=True, thinking=True)
        product_id = product.value if product else "giveaway_here"
        if upgrade:
            await owe_upgrade(user.id, upgrade.value)
        grant = await add_grant(user.id, product_id, gifted_by=interaction.user.id)
        delivered = await dm_grant(self.bot, grant)
        await log_gift(self.bot, interaction.user.id, user.id, product_id, delivered)
        extra = f" with **{upgrade.name}**" if upgrade else ""
        note = "" if delivered else " Their DMs are closed, so they can set it up from **Claim Purchase** on the panel."
        await interaction.followup.send(view=text_card(
            f"{DONE} Gifted **{PRODUCTS[product_id]['name']}**{extra} to {user.mention}.{note}"
        ), ephemeral=True)

    @app_commands.command(name="giftupgrade", description="Give someone Priority or Instant Postage")
    @app_commands.guild_only()
    @app_commands.choices(upgrade=UPGRADE_CHOICES)
    async def giftupgrade(self, interaction: discord.Interaction, user: discord.Member, upgrade: app_commands.Choice[str]):
        if not _can_gift(interaction.user):
            return await send_denied(interaction, NO_PERMISSION)
        await interaction.response.defer(ephemeral=True, thinking=True)
        entry = next((e for e in unposted_entries(user.id) if not e.get(f"{upgrade.value}_at")), None)
        if entry and await apply_upgrade(entry, upgrade.value):
            position, when = position_of(entry["id"])
            await log_upgrade_applied(self.bot, entry, upgrade.value, position, when)
            text = (f"{DONE} Applied **{upgrade.name}** to {user.mention}'s entry #{entry['id']} - now position "
                    f"**{position}**, estimated posting <t:{int(when)}:F>.")
        else:
            await owe_upgrade(user.id, upgrade.value)
            text = (f"{DONE} {user.mention} has nothing queued to upgrade, so **{upgrade.name}** is saved and "
                    "will apply to their next entry.")
        await interaction.followup.send(view=text_card(text), ephemeral=True)

    @app_commands.command(name="removeupgrade", description="Take Priority or Instant Postage off someone's entries")
    @app_commands.guild_only()
    @app_commands.choices(upgrade=UPGRADE_CHOICES)
    async def removeupgrade(self, interaction: discord.Interaction, user: discord.Member, upgrade: app_commands.Choice[str]):
        if not _can_gift(interaction.user):
            return await send_denied(interaction, NO_PERMISSION)
        changed = await remove_upgrade(user.id, upgrade.value)
        text = (f"{DONE} Removed **{upgrade.name}** from {user.mention} ({changed} changed)." if changed
                else f"{CROSS} {user.mention} doesn't have **{upgrade.name}** on anything.")
        await interaction.response.send_message(view=text_card(text), ephemeral=True)

    @app_commands.command(name="removeentry", description="Remove a queued or posted advert or giveaway")
    @app_commands.guild_only()
    @app_commands.describe(entry="The entry number, shown on its review card and in the logs")
    async def removeentry(self, interaction: discord.Interaction, entry: int):
        if not _can_gift(interaction.user):
            return await send_denied(interaction, NO_PERMISSION)
        record = get_entry(entry)
        if record is None or record["status"] == "removed":
            return await interaction.response.send_message(
                view=text_card(f"{CROSS} There's no entry #{entry}."), ephemeral=True
            )
        await interaction.response.defer(ephemeral=True, thinking=True)
        state = record["status"]
        if not await claim_status(record, state, "removed", removed_by=interaction.user.id):
            return await interaction.followup.send(view=text_card(f"{CROSS} That entry just changed, try again."), ephemeral=True)

        note = "Nothing was posted"
        if record.get("message_id"):
            try:
                channel = self.bot.get_channel(record["channel_id"]) or await self.bot.fetch_channel(record["channel_id"])
                await channel.get_partial_message(record["message_id"]).delete()
                note = "Posted message deleted"
            except discord.HTTPException:
                note = "Posted message was already gone"
            async with store.lock:
                giveaway = market()["giveaways"].get(str(record["message_id"]))
                if giveaway:
                    giveaway["ended"] = True
                store.save()
        await log_removed(self.bot, record, state.title(), interaction.user.id, note)
        await interaction.followup.send(view=text_card(f"{DONE} Removed entry #{entry}. {note}."), ephemeral=True)


async def setup(bot: commands.Bot):
    await bot.add_cog(Marketplace(bot))
