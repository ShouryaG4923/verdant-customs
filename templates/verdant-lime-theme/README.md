# Verdant Customs — Lime theme template

Saved **15 December 2026** from the "Verdant Giveaways" reference image.
This is the reusable template for the new light-theme look.

## Palette

| Token | Value | Use |
| --- | --- | --- |
| `--lime` | `#C7FC00` | Primary accent, active pills, icons, highlights |
| `--lime-bright` / `--lime-deep` | `#DCFF3A` / `#B8F200` | Button gradient |
| `--lime-ink` | `#0A0F00` | Text on lime buttons |
| `--bg` / `--bg-deep` | `#050805` / `#040603` | Page background |
| `--card` | `#0B1007` | Glass cards |
| `--lime-line` | `rgba(199,252,0,.28)` | Card borders and outlines |

## Files

| File | What it is |
| --- | --- |
| `theme.css` | Colour tokens + reusable pill / button / card / kicker classes for the site |
| `giveaway-banner.html` | Editable 1600×900 "Verdant Giveaways" banner template matching the reference |
| `preview.png` | Rendered preview of `giveaway-banner.html` |

## Export a banner

Open `giveaway-banner.html` or change the copy, then render at fixed size:

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --disable-gpu --hide-scrollbars `
  --user-data-dir="$env:TEMP\vc-export" --window-size=1600,900 --force-device-scale-factor=1 `
  --virtual-time-budget=6000 --screenshot="$env:TEMP\banner.png" "file:///C:/path/to/giveaway-banner.html"
```

The logo is read from `../../public/assets/logo-square.png`; swap the `img` paths if you move the file.

## Site implementation

The live site (`public/index.html`) uses these tokens in its `LIME THEME` CSS block,
with new generated assets `public/assets/theme-banner.png` (hero) and
`public/assets/revamp-banner-lime.png` (Server Revamp section).

The old green/gold site template (including the Christmas site theme) is saved in
`templates/site-christmas-2026-12-15/`. The Discord server's Christmas role gradients
were intentionally left untouched.
