import re
import time
from datetime import datetime, timezone

from config import CREDIT_HISTORY_LIMIT, DESIGNER_SHARE_PERCENT, ROBLOX_TAX_PERCENT
from storage import store


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def iso_ts(value: str | None) -> int:
    return int(datetime.fromisoformat(value).timestamp()) if value else 0


def _price(order: dict) -> int:
    price = order.get("price", 0)
    if isinstance(price, str):
        price = re.sub(r"[^\d]", "", price) or 0
    return int(price)


def received_amount(order: dict) -> int:
    gross = _price(order)
    if order.get("source") in ("package", "payment"):
        return gross * (100 - ROBLOX_TAX_PERCENT) // 100
    return gross


def designer_share(amount: int, percent: int) -> int:
    return (amount * percent + 50) // 100


def order_share_percent(order: dict) -> int:
    explicit = order.get("share_percent")
    return int(explicit) if explicit else DESIGNER_SHARE_PERCENT


def order_payout(order: dict) -> int:
    return designer_share(received_amount(order), order_share_percent(order))


def payout_row(order_id: str, order: dict) -> dict:
    received = received_amount(order)
    percent = order_share_percent(order)
    share = designer_share(received, percent)
    return {
        "id": order_id,
        "amount": share,
        "gross": _price(order),
        "received": received,
        "server_cut": received - share,
        "share_percent": percent,
        **order,
    }


def get_orders_for_payout(designer_id: int | None = None) -> list[dict]:
    rows = [
        payout_row(order_id, order)
        for order_id, order in store.data["orders"].items()
        if designer_id is None or order["designer_id"] == designer_id
    ]
    return sorted(rows, key=lambda r: int(r["id"]))


def unpaid_rows(designer_id: int | None = None) -> list[dict]:
    return [r for r in get_orders_for_payout(designer_id) if not r.get("paid")]


def paid_rows(designer_id: int | None = None) -> list[dict]:
    return [r for r in get_orders_for_payout(designer_id) if r.get("paid")]


async def add_order(order: dict) -> str:
    async with store.lock:
        order_id = str(store.data["next_order_id"])
        store.data["next_order_id"] += 1
        store.data["orders"][order_id] = order
        store.save()
        return order_id


def get_order(order_id) -> dict | None:
    return store.data["orders"].get(str(order_id))


def get_order_by_log_message(message_id: int) -> tuple[str, dict] | None:
    for order_id, order in store.data["orders"].items():
        if order.get("log_message_id") == message_id:
            return order_id, order
    return None


async def update_order(order_id, **fields) -> dict | None:
    async with store.lock:
        order = get_order(order_id)
        if order is not None:
            order.update(fields)
            store.save()
        return order


async def delete_order(order_id) -> dict | None:
    async with store.lock:
        order = store.data["orders"].pop(str(order_id), None)
        store.save()
        return order


def _mark(order: dict, by: int):
    order["paid"], order["paid_by"], order["paid_at"] = True, by, now_iso()


async def mark_order_paid(order_id, by: int) -> dict | None:
    async with store.lock:
        order = get_order(order_id)
        if order is None or order.get("paid"):
            return None
        _mark(order, by)
        store.save()
        return payout_row(str(order_id), order)


async def unmark_order_paid(order_id) -> dict | None:
    async with store.lock:
        order = get_order(order_id)
        if order is None or not order.get("paid"):
            return None
        order["paid"] = False
        order.pop("paid_by", None)
        order.pop("paid_at", None)
        store.save()
        return payout_row(str(order_id), order)


async def mark_all_paid(designer_id: int, by: int) -> dict:
    async with store.lock:
        rows = unpaid_rows(designer_id)
        for row in rows:
            _mark(store.data["orders"][row["id"]], by)
        store.save()
        return {"paid": rows, "total": sum(r["amount"] for r in rows)}


async def hold_payment_item(names: list[str], held_by: int, minutes: int) -> str | None:
    async with store.lock:
        holds = store.data["payment_holds"]
        now = time.time()
        for name in names:
            if holds.get(name, {}).get("expires_at", 0) <= now:
                holds[name] = {"held_by": held_by, "expires_at": now + minutes * 60}
                store.save()
                return name
        return None


async def release_payment_item(name: str):
    async with store.lock:
        store.data["payment_holds"].pop(name, None)
        store.save()


async def create_payment_request(message_id: int, request: dict):
    async with store.lock:
        store.data["payment_requests"][str(message_id)] = request
        store.save()


def get_payment_request(message_id: int) -> dict | None:
    return store.data["payment_requests"].get(str(message_id))


async def update_payment_request(message_id: int, **fields) -> dict | None:
    async with store.lock:
        request = get_payment_request(message_id)
        if request is not None:
            request.update(fields)
            store.save()
        return request


async def claim_payment_request(message_id: int, method: str) -> dict | None:
    async with store.lock:
        request = get_payment_request(message_id)
        if request is None or request.get("paid"):
            return None
        request["paid"], request["method"], request["paid_at"] = True, method, now_iso()
        store.save()
        return request


def claimed_sales() -> set[str]:
    return set(store.data["claimed_sales"])


async def add_claimed_sale(id_hash: str) -> bool:
    async with store.lock:
        if id_hash in store.data["claimed_sales"]:
            return False
        store.data["claimed_sales"].append(id_hash)
        store.save()
        return True


def _account(user_id: int) -> dict:
    return store.data["credits"].setdefault(str(user_id), {"balance": 0, "spent": 0, "history": []})


def _record(account: dict, kind: str, amount: int, by: int | None, reason: str | None):
    account["history"].append({"type": kind, "amount": amount, "by": by, "reason": reason, "at": now_iso()})
    del account["history"][:-CREDIT_HISTORY_LIMIT]


def get_credits(user_id: int) -> dict:
    account = store.data["credits"].get(str(user_id), {})
    return {"balance": account.get("balance", 0), "spent": account.get("spent", 0)}


async def add_credits(user_id: int, amount: int, by: int | None, reason: str | None) -> int:
    async with store.lock:
        account = _account(user_id)
        account["balance"] += amount
        _record(account, "add", amount, by, reason)
        store.save()
        return account["balance"]


async def remove_credits(user_id: int, amount: int, by: int | None, reason: str | None) -> dict:
    async with store.lock:
        account = _account(user_id)
        removed = min(amount, account["balance"])
        account["balance"] -= removed
        if removed:
            _record(account, "remove", removed, by, reason)
        store.save()
        return {"removed": removed, "balance": account["balance"]}


async def spend_credits(user_id: int, amount: int, reason: str | None) -> int | None:
    async with store.lock:
        account = _account(user_id)
        if amount <= 0 or account["balance"] < amount:
            return None
        account["balance"] -= amount
        account["spent"] += amount
        _record(account, "spend", amount, None, reason)
        store.save()
        return account["balance"]


def get_credit_history(user_id: int, limit: int) -> list[dict]:
    history = store.data["credits"].get(str(user_id), {}).get("history", [])
    return list(reversed(history))[:limit]


def _order_drafts() -> dict:
    return store.data.setdefault("order_drafts", {})


async def create_order_draft(message_id: int, draft: dict):
    async with store.lock:
        _order_drafts()[str(message_id)] = draft
        store.save()


def get_order_draft(message_id: int) -> dict | None:
    return _order_drafts().get(str(message_id))


async def update_order_draft(message_id: int, **fields) -> dict | None:
    async with store.lock:
        draft = get_order_draft(message_id)
        if draft is not None:
            draft.update(fields)
            store.save()
        return draft


async def pop_order_draft(message_id: int) -> dict | None:
    async with store.lock:
        draft = _order_drafts().pop(str(message_id), None)
        store.save()
        return draft


def net_after_tax(price: int) -> int:
    return price * (100 - ROBLOX_TAX_PERCENT) // 100
