import asyncio
import time

import aiohttp

from config import DOCK_API_KEY, DOCK_PID, ROBLOX_COOKIE
from storage import store


BASE_URL = "https://api.docksys.xyz"

MIN_INTERVAL = 1.05
_pace_lock = asyncio.Lock()
_last_request = 0.0


class DockError(Exception):
    pass


class DockRateLimited(DockError):
    def __init__(self, retry_after: int | None = None):
        super().__init__("Dock is rate limiting us.")
        self.retry_after = retry_after


async def _pace():
    global _last_request
    async with _pace_lock:
        wait = _last_request + MIN_INTERVAL - time.monotonic()
        if wait > 0:
            await asyncio.sleep(wait)
        _last_request = time.monotonic()


async def _request(method: str, path: str, *, params=None, json=None, timeout: float = 15) -> tuple[int, dict]:
    for attempt in range(3):
        await _pace()
        try:
            async with aiohttp.ClientSession() as session:
                async with session.request(
                    method,
                    BASE_URL + path,
                    params=params,
                    json=json,
                    headers={"Authorization": f"Bearer {DOCK_API_KEY}"},
                    timeout=aiohttp.ClientTimeout(total=timeout),
                ) as resp:
                    body = await resp.json(content_type=None) or {}
                    if resp.status == 429 and attempt < 2:
                        retry_after = int(resp.headers.get("Retry-After", "2"))
                        if retry_after <= 15:
                            await asyncio.sleep(retry_after)
                            continue
                    return resp.status, body
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as e:
            raise DockError("Dock couldn't be reached.") from e
    raise DockError("Dock is rate limiting us.")


def _error_message(body: dict) -> str:
    error = body.get("error")
    if isinstance(error, dict):
        return error.get("message") or error.get("code") or "Unknown error"
    return str(error or "Unknown error")


async def lookup_roblox_id(discord_id: int, guild_id: int) -> str | None:
    status, body = await _request("GET", "/v2/discord", params={"discordId": str(discord_id), "guildId": str(guild_id)})
    if status == 200:
        return (body.get("data") or {}).get("robloxId")
    if status == 404:
        return None
    if status == 429:
        retry_after = ((body.get("meta") or {}).get("rateLimit") or {}).get("retryAfter")
        raise DockRateLimited(retry_after)
    raise DockError(f"Lookup failed ({status}): {_error_message(body)}")


async def create_session(discord_id: int, guild_id: int) -> dict:
    status, body = await _request(
        "POST", "/v2/sessions",
        json={"pid": DOCK_PID, "clientId": str(discord_id), "guildId": str(guild_id)},
    )
    if status == 200:
        return body["data"]
    if status == 429:
        raise DockError("Too many people are verifying right now, try again in a few seconds.")
    raise DockError(f"Couldn't start verification ({status}): {_error_message(body)}")


async def wait_for_session(session_id: str) -> dict:
    status, body = await _request("GET", f"/v2/sessions/{session_id}", params={"wait": 25}, timeout=40)
    if status == 200:
        return body["data"]
    raise DockError(f"Session check failed ({status}): {_error_message(body)}")


def profile_url(roblox_id: str) -> str:
    return f"https://www.roblox.com/users/{roblox_id}/profile"


async def get_username(roblox_id: str) -> str | None:
    try:
        async with aiohttp.ClientSession() as session:
            async with session.get(
                f"https://users.roblox.com/v1/users/{roblox_id}", timeout=aiohttp.ClientTimeout(total=10)
            ) as resp:
                if resp.status != 200:
                    return None
                return (await resp.json()).get("name")
    except (aiohttp.ClientError, TimeoutError, ValueError):
        return None


async def is_in_group(roblox_id: str, group_id: int) -> bool | None:
    cookies = {".ROBLOSECURITY": ROBLOX_COOKIE} if ROBLOX_COOKIE else None
    try:
        async with aiohttp.ClientSession(cookies=cookies) as session:
            async with session.get(
                f"https://groups.roblox.com/v2/users/{roblox_id}/groups/roles",
                timeout=aiohttp.ClientTimeout(total=10),
            ) as resp:
                if resp.status != 200:
                    return None
                groups = (await resp.json()).get("data", [])
                return any(g["group"]["id"] == group_id for g in groups)
    except (aiohttp.ClientError, TimeoutError, ValueError, KeyError):
        return None


class RobloxError(Exception):
    pass


async def get_group_funds(group_id: int) -> tuple[int, int]:
    cookies = {".ROBLOSECURITY": ROBLOX_COOKIE} if ROBLOX_COOKIE else None
    try:
        async with aiohttp.ClientSession(cookies=cookies, timeout=aiohttp.ClientTimeout(total=10)) as session:
            async with session.get(f"https://economy.roblox.com/v1/groups/{group_id}/currency") as resp:
                if resp.status != 200:
                    raise RobloxError(f"currency lookup returned {resp.status}")
                available = (await resp.json())["robux"]
            async with session.get(f"https://economy.roblox.com/v1/groups/{group_id}/revenue/summary/day") as resp:
                if resp.status != 200:
                    raise RobloxError(f"revenue summary returned {resp.status}")
                pending = (await resp.json())["pendingRobux"]
    except (aiohttp.ClientError, TimeoutError, ValueError, KeyError) as e:
        raise RobloxError(str(e)) from e
    return available, pending


async def get_group_sales(group_id: int, limit: int = 25) -> list[dict]:
    cookies = {".ROBLOSECURITY": ROBLOX_COOKIE} if ROBLOX_COOKIE else None
    try:
        async with aiohttp.ClientSession(cookies=cookies, timeout=aiohttp.ClientTimeout(total=15)) as session:
            async with session.get(
                f"https://economy.roblox.com/v2/groups/{group_id}/transactions",
                params={"transactionType": "Sale", "limit": limit},
            ) as resp:
                if resp.status != 200:
                    raise RobloxError(f"transactions returned {resp.status}")
                return (await resp.json())["data"]
    except (aiohttp.ClientError, TimeoutError, ValueError, KeyError) as e:
        raise RobloxError(str(e)) from e


def item_url(details: dict) -> str:
    if details.get("type") == "GamePass":
        return f"https://www.roblox.com/game-pass/{details['id']}"
    return f"https://www.roblox.com/catalog/{details['id']}"


async def get_item_price(details: dict) -> int | None:
    if details.get("type") == "GamePass":
        url = f"https://apis.roblox.com/game-passes/v1/game-passes/{details['id']}/product-info"
    else:
        url = f"https://economy.roblox.com/v2/assets/{details['id']}/details"
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=10)) as session:
            async with session.get(url) as resp:
                if resp.status != 200:
                    return None
                return (await resp.json()).get("PriceInRobux")
    except (aiohttp.ClientError, TimeoutError, ValueError):
        return None


async def get_headshot_url(user_id: int) -> str | None:
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=10)) as session:
            async with session.get(
                "https://thumbnails.roblox.com/v1/users/avatar-headshot",
                params={"userIds": user_id, "size": "150x150", "format": "Png", "isCircular": "false"},
            ) as resp:
                if resp.status != 200:
                    return None
                data = (await resp.json()).get("data") or []
                return data[0].get("imageUrl") if data else None
    except (aiohttp.ClientError, TimeoutError, ValueError):
        return None


class RobloxRateLimited(RobloxError):
    pass


async def reprice_collectible(collectible_id: str, price: int) -> None:
    body = {
        "isFree": False,
        "priceInRobux": price,
        "priceOffset": 0,
        "quantityLimitPerUser": 0,
        "resaleRestriction": 2,
        "saleLocationConfiguration": {"saleLocationType": 1, "places": []},
        "saleStatus": 0,
    }
    cookies = {".ROBLOSECURITY": ROBLOX_COOKIE} if ROBLOX_COOKIE else None
    headers = {}
    try:
        async with aiohttp.ClientSession(cookies=cookies, timeout=aiohttp.ClientTimeout(total=15)) as session:
            for _ in range(2):
                async with session.patch(
                    f"https://itemconfiguration.roblox.com/v1/collectibles/{collectible_id}", json=body, headers=headers
                ) as resp:
                    if resp.status == 403 and "x-csrf-token" in resp.headers and not headers:
                        headers["x-csrf-token"] = resp.headers["x-csrf-token"]
                        continue
                    if resp.status == 429:
                        raise RobloxRateLimited("rate limited")
                    if resp.status >= 300:
                        raise RobloxError(f"{resp.status} {(await resp.text())[:150]}")
                    return
    except (aiohttp.ClientError, TimeoutError) as e:
        raise RobloxError(repr(e)) from e
    raise RobloxError("Roblox kept refusing the request")


async def set_collectible_price(collectible_id: str, price: int) -> bool:
    try:
        await reprice_collectible(collectible_id, price)
        return True
    except RobloxError as e:
        print(f"Repricing {collectible_id} to {price} failed: {e}")
        return False


async def get_group_sales_page(group_id: int, cursor: str = "") -> tuple[list[dict], str | None]:
    cookies = {".ROBLOSECURITY": ROBLOX_COOKIE} if ROBLOX_COOKIE else None
    try:
        async with aiohttp.ClientSession(cookies=cookies, timeout=aiohttp.ClientTimeout(total=20)) as session:
            async with session.get(
                f"https://economy.roblox.com/v2/groups/{group_id}/transactions",
                params={"transactionType": "Sale", "limit": 100, "cursor": cursor},
            ) as resp:
                if resp.status != 200:
                    raise RobloxError(f"transactions returned {resp.status}")
                body = await resp.json()
                return body["data"], body.get("nextPageCursor")
    except (aiohttp.ClientError, TimeoutError, ValueError, KeyError) as e:
        raise RobloxError(str(e)) from e


async def get_group_info(group_id: int) -> dict:
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=10)) as session:
            async with session.get(f"https://groups.roblox.com/v1/groups/{group_id}") as resp:
                if resp.status == 429:
                    raise RobloxRateLimited("rate limited")
                if resp.status != 200:
                    raise RobloxError(f"{resp.status} {(await resp.text())[:150]}")
                return await resp.json()
    except (aiohttp.ClientError, TimeoutError, ValueError) as e:
        raise RobloxError(repr(e)) from e


def roblox_link(roblox_id: str, username: str | None) -> str:
    return f"[{username or roblox_id}]({profile_url(roblox_id)})"


def format_account(account: dict | None) -> str:
    return roblox_link(account["roblox_id"], account["username"]) if account else "Not verified"


async def get_roblox_account(discord_id: int, guild_id: int) -> dict | None:
    account = store.roblox_links.get(str(discord_id))
    if account:
        return account
    try:
        roblox_id = await lookup_roblox_id(discord_id, guild_id)
    except DockError:
        return None
    if not roblox_id:
        return None
    account = {"roblox_id": roblox_id, "username": await get_username(roblox_id)}
    store.roblox_links[str(discord_id)] = account
    store.save()
    return account
