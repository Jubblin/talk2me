/**
 * ARASAAC pictogram library (https://arasaac.org).
 *
 * Licence: CC BY-NC-SA 4.0. Pictograms are the property of the Government of
 * Aragón, created by Sergio Palao for ARASAAC. Attribution is shown in the
 * carer area. The NC (non-commercial) term blocks any paid release until
 * cleared: see risk R1 in docs/RISKS.md.
 */
export const ARASAAC_CREDIT =
  'Pictograms: Sergio Palao. Origin: ARASAAC (https://arasaac.org). Licence: CC (BY-NC-SA). Owner: Government of Aragón (Spain).';

const API = 'https://api.arasaac.org/v1';
const STATIC = 'https://static.arasaac.org/pictograms';

export interface Pictogram {
  id: number;
  keyword: string;
}

type Fetch = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Image URL for a pictogram. 300px is crisp on tablets and small to download. */
export function pictogramUrl(id: number | string, size: 300 | 500 = 300): string {
  return `${STATIC}/${id}/${id}_${size}.png`;
}

/** First two letters of a BCP-47 tag, which is what ARASAAC uses. */
export function arasaacLocale(language: string): string {
  return language.slice(0, 2).toLowerCase() || 'en';
}

function parse(json: unknown, fallback: string): Pictogram[] {
  if (!Array.isArray(json)) return [];
  const out: Pictogram[] = [];
  for (const item of json) {
    const id = (item as { _id?: unknown })?._id;
    if (typeof id !== 'number') continue;
    const kw = (item as { keywords?: { keyword?: unknown }[] }).keywords?.[0]?.keyword;
    out.push({ id, keyword: typeof kw === 'string' ? kw : fallback });
  }
  return out;
}

/** Search pictograms by word. Returns [] when nothing matches; throws when offline. */
export async function searchPictograms(
  term: string,
  language = 'en',
  fetcher: Fetch = fetch,
): Promise<Pictogram[]> {
  const q = term.trim();
  if (!q) return [];
  const res = await fetcher(
    `${API}/pictograms/${arasaacLocale(language)}/search/${encodeURIComponent(q)}`,
  );
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`ARASAAC search failed (${res.status})`);
  return parse(await res.json(), q).slice(0, 60);
}

/** Single best pictogram for a word, or null. Never throws (used for background fills). */
export async function bestPictogram(
  term: string,
  language = 'en',
  fetcher: Fetch = fetch,
): Promise<Pictogram | null> {
  try {
    const q = term.trim();
    if (!q) return null;
    const res = await fetcher(
      `${API}/pictograms/${arasaacLocale(language)}/bestsearch/${encodeURIComponent(q)}`,
    );
    if (!res.ok) return null;
    return parse(await res.json(), q)[0] ?? null;
  } catch {
    return null;
  }
}
