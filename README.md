# soPhea Nails

Browse nail polish colors by salon, match a shade from a photo, and save favorites to show your nail tech. Live at https://www.sopheanail.com.

## How it's built

A static site (plain HTML, CSS and JavaScript, no build step) hosted on GitHub Pages, with [Supabase](https://supabase.com) for accounts, likes and salons.

| File | What it is |
| --- | --- |
| `index.html` | Color library (home) |
| `camera.html` | Photo color match |
| `settings.html` | Account page |
| `forgot-password.html`, `reset-password.html` | Password reset flow |
| `styles.css` | Shared, mobile-first styles (design tokens at the top) |
| `script.js` | App logic shared by the pages |
| `colors.json` | Exported color catalog the site loads |
| `glitter_images/thumbs/` | WebP thumbnails for glitter shades |
| `CNAME` | Custom domain for GitHub Pages |

## Run it locally

```sh
npx live-server --port=8080
```

Then open http://localhost:8080.

## Deploying

Every push to `main` is published by GitHub Pages (Settings → Pages → "Deploy from a branch", `main` / root). The custom domain comes from `CNAME`.
