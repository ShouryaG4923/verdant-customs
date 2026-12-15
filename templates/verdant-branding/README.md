# Verdant Customs — Branding sheet (new banners)

Reference supplied **15 December 2026**: the "Verdant Customs Branding." sheet.
This folder is the source of truth for the **new banners** (site hero, Server Revamp, SG section banners, Discord banners).

## Palette from the sheet

| Swatch | Hex | Role |
| --- | --- | --- |
| Lime | `#B0E607` | Primary accent, logo tiles, buttons, V marks |
| Near-black | `#0E0F0A` | Background and dark tiles |
| Deep forest | `#0A1408` – `#16250F` | Mossy forest photo base / glass panels |
| Off-white | `#F4F6EE` | Headline text |

> The website's live UI accent is `#C7FC00` from the earlier giveaway reference.
> New banners use `#B0E607` from this branding sheet.

## Layout language

- Wide branding sheets with a top title bar: V emblem · "Verdant Customs Branding." · V emblem.
- Rounded rectangles / tiles (radius ~14–20px) on a black canvas.
- Imagery: mossy forest branches lit by lime-green light; big white "Welcome" / "Verdant Customs"
  with a lime italic subtitle and small "Details That Define Style." tagline.
- Server info card: dark rounded card, circular logo tile, server name, online/member stats,
  short text placeholders, green "Join server" pill button.
- Logo tiles in three treatments: full lime `#B0E607` tile with dark V, black tile with lime V,
  and lime V on transparent / dark.
- Small credits: "by @6scend" and "HAVEN" in the corners.
- Type: geometric bold sans (Outfit), tight tracking for headings, italic for lime subtitles,
  JetBrains Mono for labels/credits.

## Files

| File | What it is |
| --- | --- |
| `branding-sheet.html` / `preview.png` | 2400×1350 recreation of the branding sheet (palette, tiles, feature card, server card) |
| `hero-banner.html` / `hero-preview.png` | 2000×600 hero banner → exports `public/assets/theme-banner.png` |
| `revamp-banner.html` / `revamp-preview.png` | 1600×900 Server Revamp banner → exports `public/assets/revamp-banner-lime.png` |

All three are self-contained HTML/CSS (fonts from Google Fonts, V mark drawn in CSS) and render
with headless Chrome:

```powershell
$chrome = "C:\Program Files\Google\Chrome\Application\chrome.exe"
& $chrome --headless=new --disable-gpu --no-sandbox --hide-scrollbars `
  --user-data-dir="$env:TEMP\vc-export" --window-size=2000,600 --force-device-scale-factor=1 `
  --virtual-time-budget=7000 --screenshot="$env:TEMP\theme-banner.png" `
  "file:///C:/Users/Administrator/OneDrive/Documents/Default%20Project/verdant-customs/templates/verdant-branding/hero-banner.html"
```

Use `--window-size=2400,1350` for `branding-sheet.html` and `--window-size=1600,900` for `revamp-banner.html`.
Edit the copy inside each HTML file before rendering to make a new banner variant.

## Use on the site

- Hero visual (`public/index.html`): `/assets/theme-banner.png`
- Server Revamp section: `/assets/revamp-banner-lime.png`

The older green/gold site template (including the Christmas site theme) is archived in
`templates/site-christmas-2026-12-15/`. The Discord server's Christmas role gradients were left untouched.
