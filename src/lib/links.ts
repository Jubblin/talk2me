/**
 * Third-party links a symbol can open: web pages (https/http) or another
 * app's deep link (e.g. `spotify:`, `whatsapp://send`). Script and local-file
 * schemes are refused.
 */
const BLOCKED_SCHEMES = new Set(['javascript', 'data', 'file', 'blob', 'vbscript', 'about']);

export function normaliseUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  const match = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(raw);
  if (!match) {
    // Bare domain like "youtube.com/kids": assume https.
    return /^[^\s/]+\.[^\s/]+/.test(raw) ? `https://${raw}` : null;
  }
  const scheme = match[1]!.toLowerCase();
  if (BLOCKED_SCHEMES.has(scheme)) return null;
  if ((scheme === 'http' || scheme === 'https') && !/^https?:\/\/[^\s/]+/i.test(raw)) return null;
  if (/\s/.test(raw)) return null;
  return raw;
}
