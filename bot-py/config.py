"""Verdant Customs bot configuration.

The original bot hardcoded ~100 snowflakes from another server. This version
resolves channels, roles and emoji **by name** from the guild at startup, so
renaming a channel does not break the bot. Every resolved value can still be
overridden with an environment variable of the same name.
"""

import json
import os
import re
import urllib.request
from pathlib import Path

import discord


BASE_DIR = Path(__file__).parent
ASSETS_DIR = BASE_DIR / "assets"
DATA_FILE = BASE_DIR / "data.json"
BANNER_PATH = BASE_DIR / "assets" / "banner.png"
FOOTER_PATH = BASE_DIR / "assets" / "footer.png"
REVIEW_BANNER_PATH = BASE_DIR / "assets" / "review_banner.png"
WATERMARK_PATH = BASE_DIR / "assets" / "watermark.png"
VERIFY_BANNER_PATH = BASE_DIR / "assets" / "verify_banner.png"
DASHBOARD_BANNER_PATH = BASE_DIR / "assets" / "dashboard_banner.png"
SUPPORT_BANNER = "support_banner.png"
GUIDELINES_BANNER = "guidelines_banner.png"
TERMS_BANNER = "terms_banner.png"
INFORMATION_BANNER = "information_banner.png"
PORTFOLIO_BANNER_PATH = BASE_DIR / "assets" / "portfolio_banner.png"


def _load_env():
    env_file = BASE_DIR / ".env"
    if not env_file.exists():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_env()

BOT_TOKEN = os.environ["DISCORD_TOKEN"]
GUILD_ID = int(os.environ.get("GUILD_ID", "0"))
COOKIE_API_KEY = os.environ.get("COOKIE_API_KEY", "")
DOCK_API_KEY = os.environ.get("DOCK_API_KEY", "")
ROBLOX_COOKIE = os.environ.get("ROBLOX_COOKIE", "")

PREFIX = os.environ.get("PREFIX", "-")
SERVER_NAME = os.environ.get("SERVER_NAME", "Verdant Customs")
SITE_URL = os.environ.get("BASE_URL", "https://verdant-customs.onrender.com")
TAGLINE = "Details That Defines Style."


# --------------------------------------------------------------------------
# Guild inventory (fetched once at import so `from config import X` works)
# --------------------------------------------------------------------------

def _api(path: str):
    request = urllib.request.Request(
        f"https://discord.com/api/v10{path}",
        headers={
            "Authorization": f"Bot {BOT_TOKEN}",
            "User-Agent": "VerdantCustomsBot/1.0",
        },
    )
    with urllib.request.urlopen(request, timeout=20) as response:
        return json.load(response)


def _normalise(name: str) -> str:
    """`🖥️┃dashboard` -> `dashboard`, `💼┃portfolios` -> `portfolios`."""
    name = name.lower()
    name = re.sub(r"[^a-z0-9_-]+", "-", name)
    return name.strip("-")


try:
    _CHANNELS = _api(f"/guilds/{GUILD_ID}/channels")
    _ROLES = _api(f"/guilds/{GUILD_ID}/roles")
    _EMOJIS = _api(f"/guilds/{GUILD_ID}/emojis")
except Exception as exc:  # noqa: BLE001 - the bot must still import
    print(f"[config] could not read guild inventory: {exc}")
    _CHANNELS, _ROLES, _EMOJIS = [], [], []

_CHANNEL_BY_NAME: dict[str, int] = {}
for _channel in _CHANNELS:
    _CHANNEL_BY_NAME.setdefault(_normalise(_channel["name"]), int(_channel["id"]))

_ROLE_BY_NAME = {r["name"].strip().lower(): int(r["id"]) for r in _ROLES}
_EMOJI_BY_NAME = {e["name"].lower(): int(e["id"]) for e in _EMOJIS}


def _id(env_key: str, *names: str, default: int = 0) -> int:
    raw = os.environ.get(env_key)
    if raw and raw.isdigit():
        return int(raw)
    for name in names:
        found = _CHANNEL_BY_NAME.get(_normalise(name))
        if found:
            return found
    return default


def _role(env_key: str, *names: str, default: int = 0) -> int:
    raw = os.environ.get(env_key)
    if raw and raw.isdigit():
        return int(raw)
    for name in names:
        found = _ROLE_BY_NAME.get(name.strip().lower())
        if found:
            return found
    return default


def emoji(name: str, fallback: str = "") -> str:
    """Return `<:name:id>` when the emoji is uploaded, else a unicode fallback."""
    emoji_id = _EMOJI_BY_NAME.get(name.lower())
    return f"<:{name}:{emoji_id}>" if emoji_id else fallback


def partial(name: str, fallback: str = "") -> discord.PartialEmoji | str:
    emoji_id = _EMOJI_BY_NAME.get(name.lower())
    return discord.PartialEmoji(name=name, id=emoji_id) if emoji_id else fallback


# --------------------------------------------------------------------------
# Channels and roles
# --------------------------------------------------------------------------

TRANSCRIPT_LOG_CHANNEL_ID = _id("TRANSCRIPT_LOG_CHANNEL_ID", "ticket-logs")
REVIEW_CHANNEL_ID = _id("REVIEW_CHANNEL_ID", "reviews")
REVIEW_ROLE_ID = _role("REVIEW_ROLE_ID", "quality assurance team")
FORCE_ROLE_ID = _role("FORCE_ROLE_ID", "manager", "executive board")

WELCOME_CHANNEL_ID = _id("WELCOME_CHANNEL_ID", "welcome")
SERVICES_CHANNEL_ID = _id("SERVICES_CHANNEL_ID", "services")
DASHBOARD_CHANNEL_ID = _id("DASHBOARD_CHANNEL_ID", "dashboard")
SUPPORT_CHANNEL_ID = _id("SUPPORT_CHANNEL_ID", "support")
SERVICES_CHANNEL_URL = f"https://discord.com/channels/{GUILD_ID}/{SERVICES_CHANNEL_ID}"
DASHBOARD_CHANNEL_URL = f"https://discord.com/channels/{GUILD_ID}/{DASHBOARD_CHANNEL_ID}"
SUPPORT_CHANNEL_URL = f"https://discord.com/channels/{GUILD_ID}/{SUPPORT_CHANNEL_ID}"

DOCK_PID = os.environ.get("DOCK_PID", "")
VERIFIED_ROLE_ID = _role("VERIFIED_ROLE_ID", "verified")
UNVERIFIED_ROLE_ID = _role("UNVERIFIED_ROLE_ID", "unverified")
COMMUNITY_ROLE_ID = _role("COMMUNITY_ROLE_ID", "community member")
VERIFY_LOG_CHANNEL_ID = _id("VERIFY_LOG_CHANNEL_ID", "verify-logs")
COMMAND_LOG_CHANNEL_ID = _id("COMMAND_LOG_CHANNEL_ID", "audit-logs")
PORTFOLIO_FORUM_ID = _id("PORTFOLIO_FORUM_ID", "portfolios")
BOOST_CHANNEL_ID = _id("BOOST_CHANNEL_ID", "shouts", "general")
SALES_CHANNEL_ID = _id("SALES_CHANNEL_ID", "order-logs")
SAY_ROLE_ID = _role("SAY_ROLE_ID", "manager", "executive board")
BOOSTER_ROLE_ID = _role("BOOSTER_ROLE_ID", "server booster")
PORTFOLIO_SPECIALTIES = ["Graphics", "Liveries", "Clothing", "Discord Services", "Development"]

ROBLOX_GROUP_ID = int(os.environ.get("ROBLOX_GROUP_ID", "0"))
ROBLOX_GROUP_URL = os.environ.get("ROBLOX_GROUP_URL", SITE_URL)
TERMS_URL = os.environ.get("TERMS_URL", f"{SITE_URL}/#/terms")
SUPPORT_CATEGORY_ID = _id("SUPPORT_CATEGORY_ID", "tickets")
SUPPORT_ROLE_ID = _role("SUPPORT_ROLE_ID", "helper", "creative team")
APPLICATION_LOG_CHANNEL_ID = _id("APPLICATION_LOG_CHANNEL_ID", "hr-bulletin")
CREATIVE_REVIEWER_ROLE_ID = _role("CREATIVE_REVIEWER_ROLE_ID", "lead designer")
APPLICATION_PING_ROLE_ID = _role("APPLICATION_PING_ROLE_ID", "lead designer")
STAFF_ROLE_ID = _role("STAFF_ROLE_ID", "executive board")
SUPPORT_ACCEPT_ROLE_IDS = [rid for rid in (STAFF_ROLE_ID, SUPPORT_ROLE_ID) if rid]
DESIGN_ACCEPT_ROLE_IDS = [
    rid
    for rid in (
        STAFF_ROLE_ID,
        _role("", "creative team"),
        _role("", "lead designer"),
    )
    if rid
]

NO_PERMS = f"{emoji('cross', '❌')} You don't have permission to do this."
NO_PERMS_PANEL = f"{emoji('cross', '❌')} You don't have permission to use this."

CROSS_EMOJI = partial("cross", "❌")
DONE_EMOJI = partial("check", "✅")
EDIT_EMOJI = partial("ui_pen", "✏️")
COMPLETED_EMOJI = partial("ui_checkbox", "☑️")
ARROW = emoji("arrow", "➜")
CROSS = emoji("cross", "❌")
NO_PERMISSION = f"{CROSS} You do not have permission to do this."
DONE = emoji("check", "✅")
LOADING = emoji("ui_clock", "⏳")
STAR = emoji("ui_star", "⭐")
WAVE = emoji("waving", "👋")
INFO = emoji("ui_info", "ℹ️")
CLIP = emoji("ui_clipboard", "📋")
CLIP_EMOJI = partial("ui_clipboard", "📋")
VERIFY_EMOJI = partial("verified", "✅")
WARNING = emoji("warning", "⚠️")
CMD = emoji("ui_chevron_right", "›")
MEMBER = emoji("member", "👤")
PIN = emoji("ui_link", "📌")
DONEE = emoji("ui_checkbox", "☑️")
BOX = emoji("ui_box", "📦")
BOX_EMOJI = partial("ui_box", "📦")
GIFT = emoji("ui_gift", "🎁")
CONTEXT = emoji("ui_book", "📖")
PRICE = emoji("ui_card", "💳")
PALETTE = emoji("ui_palette", "🎨")
NOTI = emoji("bell", "🔔")
PARTY = emoji("xmas_party_hat", "🎉")
DENY = emoji("ui_cross", "✖️")
DASHBOARD = emoji("ui_home", "🏠")
MSG_EMOJI = partial("ui_mail", "✉️")
CAREER_EMOJI = partial("ui_graduation", "🎓")
PAPER_EMOJI = partial("ui_book", "📄")
TOS_EMOJI = partial("ui_clipboard", "📜")
STUDENT_EMOJI = partial("ui_graduation", "🎓")
GUIDELINE_EMOJIS = {
    "ppl": emoji("ui_people", "👥"),
    "context": emoji("ui_book", "📖"),
    "personn": emoji("ui_user", "👤"),
    "bulb": emoji("ui_info", "💡"),
}
PPL_EMOJI = partial("ui_people", "👥")
DASHBOARD_EMOJI = partial("ui_home", "🏠")
STATUS_EMOJIS = {
    "open": emoji("status_open", "🟢"),
    "delayed": emoji("status_delayed", "🟡"),
    "closed": emoji("status_closed", "🔴"),
}

SERVICES = {
    "graphics": {
        "name": "Graphics",
        "slug": "graphics",
        "role": _role("", "graphic designer"),
        "category": SUPPORT_CATEGORY_ID,
    },
    "liveries": {
        "name": "Liveries",
        "slug": "liveries",
        "role": _role("", "livery designer"),
        "category": SUPPORT_CATEGORY_ID,
    },
    "clothing": {
        "name": "Clothing",
        "slug": "clothing",
        "role": _role("", "uniform designer"),
        "category": SUPPORT_CATEGORY_ID,
    },
    "bot_development": {
        "name": "Bot Development",
        "slug": "bot-development",
        "role": _role("", "developer"),
        "category": SUPPORT_CATEGORY_ID,
    },
    "discord": {
        "name": "Discord",
        "slug": "discord",
        "role": _role("", "discord designer"),
        "category": SUPPORT_CATEGORY_ID,
    },
}


def _env_int(name: str, default: int) -> int:
    raw = os.environ.get(name)
    return int(raw) if raw and raw.isdigit() else default


def _env_json(name: str, default):
    raw = os.environ.get(name)
    return json.loads(raw) if raw else default


PACKAGE_PANEL_CHANNEL_ID = _id("PACKAGE_PANEL_CHANNEL_ID", "store")
PACKAGE_DASHBOARD_CHANNEL_ID = _id("PACKAGE_DASHBOARD_CHANNEL_ID", "dashboard")
PACKAGE_REVIEW_CHANNEL_ID = _id("PACKAGE_REVIEW_CHANNEL_ID", "creative-bulletin")
PACKAGE_FILE_CHANNEL_ID = _id("PACKAGE_FILE_CHANNEL_ID", "creative-media")
PACKAGE_SOLD_LOG_CHANNEL_ID = _id("PACKAGE_SOLD_LOG_CHANNEL_ID", "order-logs")
PACKAGE_ANNOUNCE_CHANNEL_ID = _id("PACKAGE_ANNOUNCE_CHANNEL_ID", "shouts")
PACKER_APPLICATION_LOG_CHANNEL_ID = _id("PACKER_APPLICATION_LOG_CHANNEL_ID", "hr-bulletin")

PACKAGES_FORUM_ID = _id("PACKAGES_FORUM_ID", "packages")
PACKAGE_FORUM_IDS = _env_json(
    "PACKAGE_FORUM_IDS",
    {
        "Server Development": PACKAGES_FORUM_ID,
        "Branding": PACKAGES_FORUM_ID,
        "Clothing": PACKAGES_FORUM_ID,
        "Liveries": PACKAGES_FORUM_ID,
    },
)
PACKAGE_TYPES = list(PACKAGE_FORUM_IDS)

PACKAGE_FORUM_TAGS = _env_json(
    "PACKAGE_FORUM_TAGS",
    {
        "Server Development": [".js", ".py", "Website"],
        "Branding": ["Logos", "Bundles", "Banners", "Other"],
        "Clothing": ["Police", "State/Highway", "DOT", "Fire Department/EMS", "Sheriff/County", "Miscellaneous"],
        "Liveries": ["DOT", "Police", "Fire/EMS", "State/Highway", "Misc/Job"],
    },
)

PACKAGE_TEST_USER_IDS = _env_json("PACKAGE_TEST_USER_IDS", [])

PACKAGE_TYPE_ROLE_IDS = _env_json(
    "PACKAGE_TYPE_ROLE_IDS",
    {
        "Server Development": SERVICES["discord"]["role"],
        "Branding": SERVICES["graphics"]["role"],
        "Clothing": SERVICES["clothing"]["role"],
        "Liveries": SERVICES["liveries"]["role"],
    },
)

PACKAGE_REVIEW_ROLE_IDS = _env_json("PACKAGE_REVIEW_ROLE_IDS", [rid for rid in (STAFF_ROLE_ID,) if rid])
PACKER_APPLICATION_REVIEW_ROLE_IDS = _env_json(
    "PACKER_APPLICATION_REVIEW_ROLE_IDS", [rid for rid in (CREATIVE_REVIEWER_ROLE_ID,) if rid]
)
PACKER_APPLICATION_PING_ROLE_IDS = _env_json(
    "PACKER_APPLICATION_PING_ROLE_IDS", [rid for rid in (APPLICATION_PING_ROLE_ID,) if rid]
)
PACKER_ROLE_ID = _role("PACKER_ROLE_ID", "lead designer", "creative team")

PACKAGE_RESERVATION_MINUTES = _env_int("PACKAGE_RESERVATION_MINUTES", 5)
PACKER_SHARE_PERCENT = _env_int("PACKER_SHARE_PERCENT", 90)
ROBLOX_TAX_PERCENT = _env_int("ROBLOX_TAX_PERCENT", 30)
PACKAGE_MAX_FILE_BYTES = _env_int("PACKAGE_MAX_FILE_BYTES", 10 * 1024 * 1024)

# Roblox gamepass IDs belonged to the previous owner; empty until configured.
PACKAGE_PAYMENT_ITEMS = _env_json("PACKAGE_PAYMENT_ITEMS", [])
PACKAGE_BANNER_PATH = ASSETS_DIR / "package_banner.png"
PACKER_BANNER_PATH = ASSETS_DIR / "packer_banner.png"

SPONSORED_GIVEAWAY_CHANNEL_ID = _id("SPONSORED_GIVEAWAY_CHANNEL_ID", "giveaways")
PAID_AD_CHANNEL_ID = _id("PAID_AD_CHANNEL_ID", "shouts", "sub-shouts")
ADVERT_REVIEW_CHANNEL_ID = _id("ADVERT_REVIEW_CHANNEL_ID", "creative-bulletin")
MARKETPLACE_LOG_CHANNEL_ID = _id("MARKETPLACE_LOG_CHANNEL_ID", "order-logs")

ADVERT_REVIEW_PING_ROLE_ID = _role("ADVERT_REVIEW_PING_ROLE_ID", "lead designer")
PREMIUM_ROLE_ID = _role("PREMIUM_ROLE_ID", "notable+", "notable")
MARKETPLACE_GIFT_ROLE_ID = _role("MARKETPLACE_GIFT_ROLE_ID", "giveaway")

MARKETPLACE_RESERVATION_MINUTES = _env_int("MARKETPLACE_RESERVATION_MINUTES", 5)
PURCHASE_CLAIM_HOURS = _env_int("PURCHASE_CLAIM_HOURS", 48)

GIVEAWAY_SLOT_DAYS = _env_int("GIVEAWAY_SLOT_DAYS", 2)
PAID_AD_SLOT_DAYS = _env_int("PAID_AD_SLOT_DAYS", 2)
INSTANT_WINDOW_HOURS = _env_int("INSTANT_WINDOW_HOURS", 12)

SLOT_ANCHOR = os.environ.get("SLOT_ANCHOR", "2026-12-01T20:30:00+00:00")

MARKETPLACE_PAYMENT_ITEMS = _env_json("MARKETPLACE_PAYMENT_ITEMS", [])

PRODUCTS = {
    "giveaway_here": {"name": "Sponsored Giveaway, @here", "price": 250, "kind": "giveaway", "ping": "here"},
    "giveaway_everyone": {"name": "Sponsored Giveaway, @everyone", "price": 450, "kind": "giveaway", "ping": "everyone"},
    "ad_here": {"name": "Paid Advertisement, @here", "price": 150, "kind": "advert", "ping": "here"},
    "ad_everyone": {"name": "Paid Advertisement, @everyone", "price": 320, "kind": "advert", "ping": "everyone"},
    "priority": {"name": "Priority", "price": 600, "kind": "upgrade", "ping": None},
    "instant": {"name": "Instant Postage", "price": 1000, "kind": "upgrade", "ping": None},
    "premium": {"name": "Premium", "price": 240, "kind": "role", "ping": None},
}

MARKETPLACE_TEST_USER_IDS = _env_json("MARKETPLACE_TEST_USER_IDS", [])

GIVEAWAY_ROLE_ID = _role("GIVEAWAY_ROLE_ID", "giveaway")

STATS_CHANNELS = _env_json("STATS_CHANNELS", {})

ORDER_LOG_CHANNEL_ID = _id("ORDER_LOG_CHANNEL_ID", "order-logs")

PAYMENT_SETPRICE_ROLE_ID = _role("PAYMENT_SETPRICE_ROLE_ID", "manager", "executive board")
PAYOUT_VIEW_ROLE_ID = _role("PAYOUT_VIEW_ROLE_ID", "executive board")
PAYOUT_MANAGE_ROLE_ID = _role("PAYOUT_MANAGE_ROLE_ID", "executive", "co-executive")
CREDIT_MANAGE_ROLE_ID = _role("CREDIT_MANAGE_ROLE_ID", "executive board", "manager")

DESIGNER_SHARE_PERCENT = _env_int("DESIGNER_SHARE_PERCENT", 80)

PAYMENT_HOLD_MINUTES = _env_int("PAYMENT_HOLD_MINUTES", 5)
CREDIT_HISTORY_LIMIT = _env_int("CREDIT_HISTORY_LIMIT", 50)

PAYMENT_ITEMS = _env_json("PAYMENT_ITEMS", {})

CARD_ID = _EMOJI_BY_NAME.get("ui_card")
CARD = f"<:ui_card:{CARD_ID}> " if CARD_ID else "💳 "

DESIGNER_ROLE_ID = _role("DESIGNER_ROLE_ID", "creative team")
INACTIVE_REPORT_ROLE_ID = _role("INACTIVE_REPORT_ROLE_ID", "creative team")
QUOTA_MANAGE_ROLE_ID = _role("QUOTA_MANAGE_ROLE_ID", "executive board", "manager")

QUALITY_CONTROL_CHANNEL_ID = _id("QUALITY_CONTROL_CHANNEL_ID", "creative-bulletin")
QUALITY_CONTROL_ROLE_ID = _role("QUALITY_CONTROL_ROLE_ID", "quality assurance team")
QUALITY_REQUEST_ROLE_ID = _role("QUALITY_REQUEST_ROLE_ID", "creative team")

FREE_RELEASE_ROLE_ID = _role("FREE_RELEASE_ROLE_ID", "executive board", "manager")

ACTIVE_ORDERS_PER_WEEK = _env_int("ACTIVE_ORDERS_PER_WEEK", 3)

JSONV2_ROLE_ID = _role("JSONV2_ROLE_ID", "developer", "executive board")

ORDER_PANEL_ROLE_ID = _role("ORDER_PANEL_ROLE_ID", "creative team")
ORDER_PRODUCTS = _env_json("ORDER_PRODUCTS", ["Graphics", "Liveries", "Clothing", "Bot Development", "Discord"])


# --------------------------------------------------------------------------
# Text emoji (resolved by name so re-uploads keep working)
# --------------------------------------------------------------------------

GIFT_CARD = emoji("ui_card", "💳")
CALENDAR = emoji("ui_clock", "📅")
GIFT_BOX = emoji("ui_gift", "🎁")
CHEERS = emoji("xmas_party_hat", "🎉")
PEOPLE = emoji("ui_people", "👥")

BELL = emoji("bell", "🔔")
STAR_FILLED = emoji("ui_star", "⭐")

ROBUX = emoji("ui_coins", "💰")
TAP = emoji("ui_cursor", "👆")

PLANE = emoji("ui_upload", "✈️")
WINNER = emoji("ui_star", "🏆")

_EMOJI_KEYS = {
    "GIFT_CARD": ("ui_card", "💳"),
    "CALENDAR": ("ui_clock", "📅"),
    "GIFT_BOX": ("ui_gift", "🎁"),
    "PEOPLE": ("ui_people", "👥"),
    "CLIP": ("ui_clipboard", "📋"),
    "STAR_FILLED": ("ui_star", "⭐"),
    "DONE": ("check", "✅"),
    "CROSS": ("cross", "❌"),
    "ARROW": ("arrow", "➜"),
    "GIFT": ("ui_gift", "🎁"),
    "PARTY": ("xmas_party_hat", "🎉"),
    "WARNING": ("warning", "⚠️"),
    "CHEERS": ("xmas_party_hat", "🎉"),
    "BELL": ("bell", "🔔"),
    "ROBUX": ("ui_coins", "💰"),
    "TAP": ("ui_cursor", "👆"),
    "PLANE": ("ui_upload", "✈️"),
    "WINNER": ("ui_star", "🏆"),
}


def partial_emoji(key: str):
    name, fallback = _EMOJI_KEYS[key]
    return partial(name, fallback)
