# Andișuronno Originale

Phone-only site with a 3D bottle (three.js), built with [Vite](https://vite.dev) and published on GitHub Pages.

## Work on it

```sh
npm install
npm run dev       # local server with live reload
npm run build     # production build in dist/
npm run preview   # serve dist/ locally
```

## Publish

Every push to `main` builds the site and deploys `dist/` to GitHub Pages (`.github/workflows/deploy.yml`).
One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Where things are

- `index.html`, `css/style.css`: pages and styles
- `js/app.js`: splash, page switching, dock, reviews, hotspots; loads the 3D bottle after the splash is on screen
- `js/bottle.js`: the three.js scene
- `js/shape.js` + `js/geometry.worker.js`: the bottle's shape and hammered glass, computed in a Web Worker
- `public/assets/textures/`: label and cap artwork (lossless WebP and the original JPGs)
- `public/assets/reviews.json`: the reviews
- `assets/bottle-poster.webp`: still of the bottle, shown instead of the 3D on phones without a real GPU
