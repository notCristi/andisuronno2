import { defineConfig } from 'vite';

// GitHub Pages serves the site from /<repo>/, so every URL is kept relative
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false }
  }
});
