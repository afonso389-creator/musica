import type { Track } from './types';

/** Vetor esparso: chave de característica -> peso. */
export type SparseVec = Map<string, number>;

const UNKNOWN_ARTISTS = new Set(['', 'unknown', 'unknown artist', 'desconhecido', 'artista desconhecido', 'various artists', 'varios artistas']);

export function norm(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Nomes de géneros diferentes entre Jamendo, Deezer e Spotify -> mesma chave.
const SYNONYMS: Record<string, string> = {
  'hip hop': 'hiphop', 'hip-hop': 'hiphop', rap: 'hiphop', 'r&b': 'rnb', 'r and b': 'rnb', 'r n b': 'rnb',
  electronica: 'electronic', electro: 'electronic', edm: 'electronic', dance: 'dance', 'alternative rock': 'alternative',
  'indie rock': 'indie', 'indie pop': 'indie', 'heavy metal': 'metal', classica: 'classical', 'musica classica': 'classical',
  'trilha sonora': 'soundtrack', 'films/games': 'soundtrack', 'film games': 'soundtrack', latino: 'latin', 'latin music': 'latin',
  'musica portuguesa': 'portuguese', 'pop portugues': 'portuguese', fado: 'fado', kizomba: 'kizomba',
};

/** Divide e canonicaliza um género/tag ("Rap/Hip Hop" -> ["hiphop"]). */
export function canonicalTags(raw: string): string[] {
  const whole = norm(raw);
  if (!whole) return [];
  if (SYNONYMS[whole]) return [SYNONYMS[whole]];
  const parts = whole.includes('r&b') ? [whole] : whole.split(/\s*[\/,;]\s*|\s+&\s+/);
  const out = new Set<string>();
  for (const p of parts) {
    const k = p.trim();
    if (k) out.add(SYNONYMS[k] ?? k.replace(/\s+/g, ' '));
  }
  return [...out];
}

const W = { genre: 1, tag: 0.6, artist: 0.9, album: 0.3, decade: 0.25, bpm: 0.25 };

/** Rótulos legíveis para as chaves (para as razões em PT). */
export const labels = new Map<string, string>();

function setMax(v: SparseVec, key: string, w: number, label?: string) {
  if (w > (v.get(key) ?? 0)) v.set(key, w);
  if (label && !labels.has(key)) labels.set(key, label);
}

export function l2normalize(v: SparseVec): SparseVec {
  let s = 0;
  for (const w of v.values()) s += w * w;
  if (s === 0) return v;
  const n = Math.sqrt(s);
  for (const [k, w] of v) v.set(k, w / n);
  return v;
}

const cache = new WeakMap<Track, SparseVec>();

/** Características de conteúdo de uma faixa, normalizadas (norma 1). */
export function trackFeatures(t: Track): SparseVec {
  const hit = cache.get(t);
  if (hit) return hit;
  const v: SparseVec = new Map();
  for (const g of t.genres ?? []) for (const k of canonicalTags(g)) setMax(v, 'tag:' + k, W.genre, k);
  for (const tag of t.tags ?? []) for (const k of canonicalTags(tag)) setMax(v, 'tag:' + k, W.tag, k);
  const artist = norm(t.artist ?? '');
  if (!UNKNOWN_ARTISTS.has(artist)) {
    setMax(v, 'artist:' + artist, W.artist, t.artist);
    if (t.album) setMax(v, 'album:' + artist + '|' + norm(t.album), W.album, t.album);
  }
  if (t.year && t.year > 1900) {
    const d = Math.floor(t.year / 10) * 10;
    setMax(v, 'decade:' + d, W.decade, `anos ${d % 100 === 0 ? d : String(d).slice(2)}`);
  }
  if (t.bpm && t.bpm > 30) {
    const b = Math.round(t.bpm / 10);
    setMax(v, 'bpm:' + b, W.bpm);
    setMax(v, 'bpm:' + (b - 1), W.bpm * 0.5);
    setMax(v, 'bpm:' + (b + 1), W.bpm * 0.5);
  }
  l2normalize(v);
  cache.set(t, v);
  return v;
}

export function dot(a: SparseVec, b: SparseVec): number {
  const [s, l] = a.size <= b.size ? [a, b] : [b, a];
  let r = 0;
  for (const [k, w] of s) {
    const o = l.get(k);
    if (o !== undefined) r += w * o;
  }
  return r;
}

export function addScaled(target: SparseVec, v: SparseVec, scale: number): void {
  for (const [k, w] of v) target.set(k, (target.get(k) ?? 0) + w * scale);
}

export function mass(v: SparseVec): number {
  let s = 0;
  for (const w of v.values()) s += w * w;
  return Math.sqrt(s);
}

/** Chave que mais contribui para a semelhança entre a e b (para explicar). */
export function topSharedKey(a: SparseVec, b: SparseVec, prefixes: string[]): string | undefined {
  let best: string | undefined;
  let bestW = 0;
  for (const [k, w] of a) {
    if (!prefixes.some((p) => k.startsWith(p))) continue;
    const c = w * (b.get(k) ?? 0);
    if (c > bestW) {
      bestW = c;
      best = k;
    }
  }
  return best;
}

export function primaryArtist(t: Track): string {
  return norm(t.artist ?? '');
}
