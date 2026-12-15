// Memória de artistas: quem o utilizador já ouviu, quanto, e se gostou.
// Puro (sem React, sem rede). O histórico só traz trackId, por isso usa o catálogo como lookup.
import type { ListenEvent, Track } from '../../recommender/types';

/** O host pode juntar o id do artista na fonte (ex.: id Deezer). */
export type TrackWithRef = Track & { artistRef?: string };

export interface ArtistStats {
  key: string;
  /** Nome como aparece no catálogo (para mostrar). */
  name: string;
  /** Número de vezes que tocou (plays; se não houver, completes + skips). */
  listens: number;
  completes: number;
  skips: number;
  likes: number;
  dislikes: number;
  firstAt: number;
  lastAt: number;
  /** Contexto da primeira audição (ex.: 'discovery'). */
  firstContext?: string;
  /** artistRef por fonte, ex.: { deezer: '27' }. */
  refs: Partial<Record<Track['source'], string>>;
  /** Pontuação de gosto com decaimento (meia-vida 60 dias). */
  affinity: number;
}

export type ArtistMemory = Map<string, ArtistStats>;

const NOISE = new Set(['', 'unknown', 'unknown artist', 'desconhecido', 'artista desconhecido', 'various artists', 'varios artistas', 'va']);

/** Normaliza um nome de artista: sem acentos, minúsculas, sem "The " inicial. */
export function artistKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’'`".]/g, '')
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the /, '');
}

// Separadores de colaborações. Não separamos "e"/"and"/"x" para não partir nomes de bandas.
const SPLIT = /\s*(?:,|;|\/|&|\+|\bfeat\.?|\bft\.?|\bfeaturing\b|\bcom\b|\bwith\b)\s*/i;
const FEAT_IN_TITLE = /[([]\s*(?:feat\.?|ft\.?|featuring|com|with)\s+([^)\]]+)[)\]]/i;

/** Todos os artistas de uma faixa: os do campo artist e os "feat." do título. */
export function trackArtistKeys(t: Pick<Track, 'artist' | 'title'>): string[] {
  const names = (t.artist ?? '').split(SPLIT);
  const feat = FEAT_IN_TITLE.exec(t.title ?? '');
  if (feat) names.push(...feat[1].split(SPLIT));
  const out = new Set<string>();
  for (const n of names) {
    const k = artistKey(n);
    if (!NOISE.has(k)) out.add(k);
  }
  return [...out];
}

/** Artista principal (o primeiro do campo artist). */
export function mainArtistKey(t: Pick<Track, 'artist' | 'title'>): string {
  return trackArtistKeys({ artist: t.artist, title: '' })[0] ?? artistKey(t.artist ?? '');
}

const DAY = 86_400_000;

/**
 * Constrói a memória de artistas a partir do histórico.
 * @param knownArtists nomes extra que contam como "já conhecidos" (ex.: artistas seguidos).
 */
export function buildArtistMemory(
  history: ListenEvent[],
  catalog: TrackWithRef[],
  opts: { now?: number; knownArtists?: string[] } = {},
): ArtistMemory {
  const now = opts.now ?? Date.now();
  const byId = new Map(catalog.map((t) => [t.id, t]));
  const mem: ArtistMemory = new Map();
  const sorted = [...history].sort((a, b) => a.at - b.at);
  const plays = new Map<string, number>();

  for (const e of sorted) {
    const t = byId.get(e.trackId);
    if (!t) continue;
    const keys = trackArtistKeys(t);
    const main = mainArtistKey(t);
    const decay = Math.pow(0.5, Math.max(0, now - e.at) / (60 * DAY));
    for (const k of keys) {
      let s = mem.get(k);
      if (!s) {
        s = { key: k, name: k === main ? t.artist : k, listens: 0, completes: 0, skips: 0, likes: 0, dislikes: 0, firstAt: e.at, lastAt: e.at, firstContext: e.context, refs: {}, affinity: 0 };
        mem.set(k, s);
      }
      s.lastAt = Math.max(s.lastAt, e.at);
      if (k === main) {
        s.name = t.artist;
        if (t.artistRef && !s.refs[t.source]) s.refs[t.source] = t.artistRef;
      }
      switch (e.type) {
        case 'play': plays.set(k, (plays.get(k) ?? 0) + 1); s.affinity += 0.1 * decay; break;
        case 'complete': s.completes++; s.affinity += 1 * decay; break;
        case 'skip': {
          s.skips++;
          const early = e.durationSec > 0 ? e.positionSec / e.durationSec < 0.3 : true;
          s.affinity -= (early ? 0.6 : 0.2) * decay;
          break;
        }
        case 'like': s.likes++; s.affinity += 2.5 * decay; break;
        case 'unlike': s.likes = Math.max(0, s.likes - 1); s.affinity -= 2.5 * decay; break;
        case 'dislike': s.dislikes++; s.affinity -= 3 * decay; break;
      }
    }
  }
  for (const s of mem.values()) s.listens = Math.max(plays.get(s.key) ?? 0, s.completes + s.skips);

  for (const name of opts.knownArtists ?? []) {
    const k = artistKey(name);
    if (NOISE.has(k) || mem.has(k)) continue;
    mem.set(k, { key: k, name, listens: 1, completes: 0, skips: 0, likes: 1, dislikes: 0, firstAt: 0, lastAt: 0, refs: {}, affinity: 1 });
  }
  return mem;
}

export type Novelty = 'nunca' | 'segunda';

/**
 * A faixa é de um artista novo?
 * - 'nunca': nenhum dos artistas da faixa (incluindo "feat.") aparece na memória.
 * - 'segunda': também aceita artistas ouvidos no máximo 2 vezes, sem "Gosto" nem "Não gosto".
 * Artistas marcados com "Não gosto" nunca entram.
 */
export function isNewArtist(t: Pick<Track, 'artist' | 'title'>, mem: ArtistMemory, novelty: Novelty = 'nunca'): boolean {
  const keys = trackArtistKeys(t);
  if (!keys.length) return false;
  return keys.every((k) => {
    const s = mem.get(k);
    if (!s) return true;
    if (novelty === 'nunca' || s.dislikes > 0 || s.likes > 0) return false;
    return s.listens <= 2 && s.completes <= 1;
  });
}

/** Artistas favoritos (maior afinidade), para pedir artistas relacionados. */
export function favoriteArtists(mem: ArtistMemory, limit = 5): ArtistStats[] {
  return [...mem.values()]
    .filter((s) => s.affinity > 0.5 && s.dislikes === 0)
    .sort((a, b) => b.affinity - a.affinity)
    .slice(0, limit);
}

/**
 * "Descobertas que ficaram": artistas ouvidos pela primeira vez no modo Descoberta
 * e de que o utilizador gostou (Gosto, ou 2+ audições até ao fim), mais recentes primeiro.
 */
export function keptDiscoveries(mem: ArtistMemory, discoveryContext = 'discovery'): ArtistStats[] {
  return [...mem.values()]
    .filter((s) => s.firstContext === discoveryContext && s.dislikes === 0 && (s.likes > 0 || s.completes >= 2))
    .sort((a, b) => b.firstAt - a.firstAt);
}
