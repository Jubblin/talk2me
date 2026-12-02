#!/usr/bin/env node
// Finishes the web export (`expo export --platform web`) as an installable PWA
// that works under a subpath such as GitHub Pages' /talk2me/.
//
//   EXPO_BASE_URL=/talk2me node scripts/web-pwa.js dist
//
// - writes manifest.webmanifest (name, colours and icons from app.json)
// - links it, the touch icon and the cross-origin isolation worker
//   (public/coi-sw.js) from index.html
// - copies index.html to 404.html so deep links and refreshes on any route
//   (e.g. /talk2me/carer/dashboard) load the app on static hosts
// - adds .nojekyll so _expo/ is served as is if the site is ever published
//   from a branch (Actions deployments do not run Jekyll)
const fs = require('fs');
const path = require('path');

const dist = path.resolve(process.argv[2] || 'dist');
const base = (process.env.EXPO_BASE_URL || '').replace(/\/+$/, '');
const { expo } = require('../app.json');
const web = expo.web || {};

const indexPath = path.join(dist, 'index.html');
if (!fs.existsSync(indexPath)) {
  console.error(`web-pwa: ${indexPath} not found. Run the web export first.`);
  process.exit(1);
}
for (const f of ['coi-sw.js', 'icons/icon-192.png', 'icons/icon-512.png']) {
  if (!fs.existsSync(path.join(dist, f))) {
    console.error(`web-pwa: ${f} missing from ${dist}. Is public/ being copied?`);
    process.exit(1);
  }
}

const manifest = {
  name: web.name || expo.name,
  short_name: web.shortName || expo.name,
  description: 'Talk2Me: tap a picture to speak, and let your carers know.',
  id: `${base}/`,
  start_url: `${base}/`,
  scope: `${base}/`,
  display: web.display || 'standalone',
  orientation: 'any',
  theme_color: web.themeColor,
  background_color: web.backgroundColor,
  icons: [
    { src: `${base}/icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: `${base}/icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
  ],
};
fs.writeFileSync(path.join(dist, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));

// Registers coi-sw.js when the host does not already make the page cross-origin
// isolated, then reloads once so the worker's headers apply.
const register = `(function () {
  var base = ${JSON.stringify(base)};
  if (window.crossOriginIsolated || !window.isSecureContext || !('serviceWorker' in navigator)) return;
  var key = 'talk2me-coi-reloaded';
  var reloadOnce = function () {
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch (e) { return; }
    window.location.reload();
  };
  navigator.serviceWorker.register(base + '/coi-sw.js', { scope: base + '/' }).then(function (reg) {
    if (reg.active && !navigator.serviceWorker.controller) return reloadOnce();
    var w = reg.installing || reg.waiting;
    if (w) w.addEventListener('statechange', function () { if (w.state === 'activated') reloadOnce(); });
  }, function (err) { console.error('Talk2Me: service worker registration failed', err); });
})();`;

const tags = [
  `<link rel="manifest" href="${base}/manifest.webmanifest" />`,
  `<link rel="apple-touch-icon" href="${base}/icons/icon-192.png" />`,
  `<meta name="apple-mobile-web-app-capable" content="yes" />`,
  `<script>${register}</script>`,
].join('\n    ');

let html = fs.readFileSync(indexPath, 'utf8');
if (!html.includes('manifest.webmanifest')) {
  html = html.replace('</head>', `    ${tags}\n  </head>`);
  fs.writeFileSync(indexPath, html);
}
fs.copyFileSync(indexPath, path.join(dist, '404.html'));
fs.writeFileSync(path.join(dist, '.nojekyll'), '');

console.log(`web-pwa: PWA files written to ${dist} (base "${base || '/'}")`);
