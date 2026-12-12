// The bottle's artwork, in assets/textures (copied as-is into the site by Vite)
export const TEX = 'assets/textures/';

// Start downloading the artwork while three.js itself is still loading.
// bottle.js asks for the same files a moment later and gets them from the browser cache.
export const FILES = ['label-front.jpg', 'cap-mask.webp', 'cap-height.webp', 'cap-crest.webp', 'exepublisher-word.webp',
  'exepublisher-icon.webp', 'label-front-mr.webp', 'label-front-height.webp', 'label-back.jpg', 'label-back-mr.webp', 'label-back-height.webp'];
export const prefetchTextures = () => FILES.map(f => { const im = new Image(); im.decoding = 'async'; im.src = TEX + f; return im; });
