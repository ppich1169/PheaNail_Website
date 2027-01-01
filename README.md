# soPhea Nails

Browse nail polish colors by salon, match a shade from a photo, and save favorites to show your nail tech. Live at https://ppich1169.github.io/PheaNail_Website.

## How it's built

A static site (plain HTML, CSS and JavaScript, no build step) hosted on GitHub Pages, with [Supabase](https://supabase.com) for accounts, likes and salons.

| File | What it is |
| --- | --- |
| `index.html` | Color library (home) |
| `camera.html` | Photo color match (the color picker button on the camera screens) |
| `tryon.html`, `tryon.js`, `tryon.css` | Live camera try-on (the camera button): colors, designs and shapes on your own nails |
| `nails.js` | Guesses nails from hand landmarks and draws colors, designs and shapes (used by the try-on) |
| `polish.js` | Lights the polish from the camera picture, on the graphics chip (WebGL) |
| `follow.js` | Decides which nails the camera can see, what covers them, and keeps them in place while the hand moves |
| `nail-model.js` | Runs a small nail-finding network for the try-on (`NAIL_MODEL` in `tryon.js`; leave it empty to switch the network off) |
| `tryon-debug.js` | Debug view for the try-on: open `tryon.html?debug=1` for frame rate, light and shape readings, why each finger (T I M R L) is painted or not, and old/new paint |
| `vendor/mediapipe/` | Google's MediaPipe hand tracker 1.5.0 (Apache 2.0) and its model, served from the site so photos never leave the phone |
| `vendor/nail-model/nail.pack` | The nail-finding network (0.5 MB), trained for this site. Training photos: [nails_segmentation](https://universe.roboflow.com/personal-projects-jfbag/nails_segmentation) by Personal Projects on Roboflow Universe, labeled [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), filtered. Starting weights: MobileNetV2 from Keras Applications |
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
