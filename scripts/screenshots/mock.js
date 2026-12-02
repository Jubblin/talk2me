// Stand-in for the ARASAAC API, which this environment cannot reach.
const words = new Map();
let next = 90000;
const idFor = (w) => {
  for (const [k, v] of words) if (v === w) return k;
  const id = next++;
  words.set(id, w);
  return id;
};
const palette = ['#1F5FCC', '#2E7D32', '#C2410C', '#7C3AED', '#BE185D', '#0F766E'];
function svg(word) {
  const c = palette[[...word].reduce((a, ch) => a + ch.charCodeAt(0), 0) % palette.length];
  const esc = word.replace(/[<>&"]/g, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">
<circle cx="150" cy="128" r="92" fill="${c}" opacity="0.15"/><circle cx="150" cy="128" r="92" fill="none" stroke="${c}" stroke-width="10"/>
<text x="150" y="162" font-family="DejaVu Sans, sans-serif" font-size="96" font-weight="700" fill="${c}" text-anchor="middle">${esc[0]?.toUpperCase() ?? '?'}</text>

<text x="150" y="268" font-family="DejaVu Sans, sans-serif" font-size="22" fill="#98A2B3" text-anchor="middle">mock symbol</text></svg>`;
}
const variants = (q) => [q, `${q} (2)`, `${q} (3)`, `${q} (4)`, `${q} (5)`, `${q} (6)`];
async function install(context, { offline = () => false } = {}) {
  await context.route('https://api.arasaac.org/**', async (route) => {
    if (offline()) return route.abort();
    const m = new URL(route.request().url()).pathname.match(
      /\/pictograms\/\w+\/(search|bestsearch)\/(.+)$/,
    );
    if (!m) return route.fulfill({ status: 404, body: '[]' });
    const q = decodeURIComponent(m[2]).toLowerCase();
    const list = (m[1] === 'bestsearch' ? [q] : variants(q)).map((w) => ({
      _id: idFor(w),
      keywords: [{ keyword: w }],
    }));
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(list),
    });
  });
  await context.route('https://static.arasaac.org/**', (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/')[2]);
    return route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      },
      body: svg(words.get(id) ?? '?'),
    });
  });
}
module.exports = { install };
