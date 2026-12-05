# Showcase preview tool

Puts a Roblox shirt and pants template onto a preview render, so designers can
show customers how a set will look before it is uploaded.

Created by joy, on behalf of Nuri Studio. Do not sell or redistribute this
software.

## Setup

1. Install Python 3.10+.
2. Install Pillow:

   ```powershell
   py -m pip install -r requirements.txt
   ```

3. Put `base.png` in this folder, next to `showcase.py`.
   The script exits with `base.png is missing` until it is there.

## Run

Use local template images:

```powershell
py showcase.py shirt.png pants.png -o showcase.png
```

Or use Roblox clothing asset IDs:

```powershell
py showcase.py 123456789 987654321 -o showcase.png
```

If Roblox returns 401 or 403 for an asset, set a `.ROBLOSECURITY` cookie:

```powershell
$env:ROBLOX_COOKIE = "your-cookie-value"
py showcase.py 123456789 987654321 -o showcase.png
```

The output is a PNG in the current folder (or the path passed to `-o`).
