#
#       _   __           _    _____ __            ___
#      / | / /_  _______(_)  / ___// /___  ______/ (_)___
#     /  |/ / / / / ___/ /   \__ \/ __/ / / / __  / / __ \
#    / /|  / /_/ / /  / /   ___/ / /_/ /_/ / /_/ / / /_/ /
#   /_/ |_/\__,_/_/  /_/   /____/\__/\__,_/\__,_/_/\____/
#
#   Created by joy, on behalf of Nuri Studio, do not
#   attempt to sell or redistribute this software.
#

import argparse
import io
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

from PIL import Image, UnidentifiedImageError

parser = argparse.ArgumentParser(description="Nuri Studio: put a Roblox shirt and pants on a preview.")
parser.add_argument("shirt", help="shirt template image or Roblox clothing ID")
parser.add_argument("pants", help="pants template image or Roblox clothing ID")
parser.add_argument("-o", "--output", default="showcase.png", help="output PNG (default: showcase.png)")
args = parser.parse_args()

templates = {}
for label, source in (("shirt", args.shirt), ("pants", args.pants)):
    try:
        if Path(source).is_file():
            data = Path(source).read_bytes()
        elif source.isdigit():
            asset_id = source
            for _ in range(2):
                request = urllib.request.Request(
                    "https://assetdelivery.roproxy.com/v1/asset/?id=" + asset_id,
                    headers={
                        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                        "(KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
                    },
                )
                if os.environ.get("ROBLOX_COOKIE", "").strip():
                    request.add_header(
                        "Cookie",
                        ".ROBLOSECURITY=" + os.environ["ROBLOX_COOKIE"].strip().removeprefix(".ROBLOSECURITY="),
                    )
                with urllib.request.urlopen(request, timeout=15) as response:
                    data = response.read()
                if asset_id == source:
                    match = re.search(r"<url>.*\?id=(\d+)</url>", data.decode("utf-8", "replace"))
                    if match is None:
                        sys.exit(f"{label}: {source} is not a shirt or pants ID")
                    asset_id = match.group(1)
        else:
            sys.exit(f"{label}: {source} is not a file or a Roblox ID")
        templates[label] = Image.open(io.BytesIO(data)).convert("RGBA")
    except urllib.error.HTTPError as exc:
        sys.exit(f"{label}: Roblox returned {exc.code}" + (" (set ROBLOX_COOKIE)" if exc.code in (401, 403) else ""))
    except UnidentifiedImageError:
        sys.exit(f"{label}: {source} is not an image")
    except OSError as exc:
        sys.exit(f"{label}: {exc}")

try:
    preview = Image.open(Path(__file__).with_name("base.png")).convert("RGBA")
except OSError:
    sys.exit("base.png is missing, keep it in the same folder as showcase.py")

for label, regions in (
    ("pants", [
        (231, 74, 128, 128, 169, 26),
        (427, 74, 128, 128, 454, 26),
        (151, 355, 64, 128, 26, 154),
        (217, 355, 64, 128, 169, 154),
        (308, 355, 64, 128, 233, 154),
        (440, 355, 64, 128, 454, 154),
        (85, 355, 64, 128, 518, 154),
        (374, 355, 64, 128, 661, 154),
    ]),
    ("shirt", [
        (231, 74, 128, 128, 169, 26),
        (427, 74, 128, 128, 454, 26),
        (151, 355, 64, 128, 26, 26),
        (217, 355, 64, 128, 105, 26),
        (308, 355, 64, 128, 297, 26),
        (440, 355, 64, 128, 390, 26),
        (85, 355, 64, 128, 582, 26),
        (374, 355, 64, 128, 661, 26),
    ]),
):
    for x, y, width, height, draw_x, draw_y in regions:
        crop = templates[label].crop((x, y, x + width, y + height))
        preview.paste(crop, (draw_x, draw_y), crop)

try:
    preview.save(args.output, "PNG")
except OSError as exc:
    sys.exit(f"could not save {args.output}: {exc}")
print(f"Saved {args.output}")

# joyclen.codes, on behalf of Nuri Studio
