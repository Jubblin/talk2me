/* Talk2Me cross-origin isolation service worker.
 *
 * expo-sqlite on the web needs SharedArrayBuffer, which browsers only allow on
 * cross-origin isolated pages. Hosts that cannot send response headers (such as
 * GitHub Pages) get isolation from this worker instead: it re-serves the app's
 * own responses with the two headers added. The first visit loads once without
 * it, registers it, and reloads (see the snippet that scripts/web-pwa.js adds
 * to index.html). Hosts that already send the headers do not need it.
 *
 * It does not cache anything; every request still goes to the network.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Chrome bug: only-if-cached requests from other origins throw.
  if (req.cache === 'only-if-cached' && req.mode !== 'same-origin') return;
  // Only touch this site's own files. Cross-origin requests (ARASAAC, Supabase)
  // go straight to the network and are allowed by COEP: credentialless.
  if (new URL(req.url).origin !== self.location.origin) return;

  event.respondWith(
    fetch(req).then((res) => {
      if (res.status === 0) return res;
      const headers = new Headers(res.headers);
      headers.set('Cross-Origin-Embedder-Policy', 'credentialless');
      headers.set('Cross-Origin-Opener-Policy', 'same-origin');
      headers.set('Cross-Origin-Resource-Policy', 'same-origin');
      return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers,
      });
    }),
  );
});
