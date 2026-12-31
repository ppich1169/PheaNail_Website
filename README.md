# soPhea Nails

Browse nail polish colors by salon, match a shade from a photo, and save favorites to show your nail tech. Live at https://ppich1169.github.io/PheaNail_Website.

## How it's built

A static site (plain HTML, CSS and JavaScript, no build step) hosted on GitHub Pages, with [Supabase](https://supabase.com) for accounts, likes and salons.

| File | What it is |
| --- | --- |
| `index.html` | Color library (home) |
| `camera.html` | Photo color match |
| `settings.html` | Account page |
| `forgot-password.html`, `reset-password.html` | Password reset flow |
| `config.js` | Site switches. `ACCOUNTS_ENABLED` is `false`: demo mode, no login. Set it to `true` to bring accounts back |
| `styles.css` | Shared, mobile-first styles (design tokens at the top) |
| `script.js` | App logic shared by the pages |
| `colors.json` | Exported color catalog the site loads |
| `glitter_images/thumbs/` | WebP thumbnails for glitter shades |

## Run it locally

```sh
npx live-server --port=8080
```

Then open http://localhost:8080.

## Deploying

Every push to `main` is published by GitHub Pages (Settings → Pages → "Deploy from a branch", `main` / root). There is no custom domain: the site lives at https://ppich1169.github.io/PheaNail_Website/. To add one later, set it under Settings → Pages and update the addresses in the HTML files, `404.html`, `robots.txt` and `sitemap.xml`.
