import asyncio
import json
from pathlib import Path

from config import DATA_FILE


class Store:
    def __init__(self, path: Path):
        self.path = path
        if path.exists():
            self.data = json.loads(path.read_text(encoding="utf-8"))
        else:
            self.data = {}
        self.data.setdefault("statuses", {})
        self.data.setdefault("tickets", {})
        self.data.setdefault("support_tickets", {})
        self.data.setdefault("applications", {})
        self.data.setdefault("roblox_links", {})
        self.data.setdefault("careers", {})
        self.data.setdefault("packages", {})
        self.data.setdefault("package_next_id", 1)
        self.data.setdefault("package_drafts", {})
        self.data.setdefault("packer_applications", {})
        self.data.setdefault("package_holds", {})
        self.data.setdefault("package_claimed_txns", [])
        self.data.setdefault("package_panels", [])
        market = self.data.setdefault("marketplace", {})
        market.setdefault("holds", {})
        market.setdefault("checkouts", {})
        market.setdefault("claimed", [])
        market.setdefault("grants", {})
        market.setdefault("owed_upgrades", {})
        market.setdefault("entries", {})
        market.setdefault("next_id", 1)
        market.setdefault("giveaways", {})
        market.setdefault("last_slot", {})
        market.setdefault("last_instant_at", 0)
        self.data.setdefault("orders", {})
        self.data.setdefault("next_order_id", 1)
        self.data.setdefault("payment_requests", {})
        self.data.setdefault("payment_holds", {})
        self.data.setdefault("credits", {})
        claimed = self.data.setdefault("claimed_sales", [])
        for old in (self.data["package_claimed_txns"], market["claimed"]):
            claimed.extend(h for h in old if h not in claimed)
        self.data["package_claimed_txns"] = market["claimed"] = claimed
        self.lock = asyncio.Lock()

    def save(self):
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data, indent=2), encoding="utf-8")
        tmp.replace(self.path)

    @property
    def statuses(self) -> dict:
        return self.data["statuses"]

    @property
    def tickets(self) -> dict:
        return self.data["tickets"]

    @property
    def support_tickets(self) -> dict:
        return self.data["support_tickets"]

    @property
    def applications(self) -> dict:
        return self.data["applications"]

    @property
    def roblox_links(self) -> dict:
        return self.data["roblox_links"]

    @property
    def careers(self) -> dict:
        return self.data["careers"]

    def get_ticket(self, channel_id: int):
        return self.tickets.get(str(channel_id))


store = Store(DATA_FILE)
