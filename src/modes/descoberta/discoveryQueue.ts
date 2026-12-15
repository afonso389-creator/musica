// Fila do modo Descoberta: só artistas novos, ordenados pelo teu gosto (motor de recomendação).
import type { ListenEvent, Recommender, Track } from '../../recommender/types';
import { buildArtistMemory, isNewArtist, mainArtistKey, type ArtistMemory, type Novelty, type TrackWithRef } from './artists';

export type Distance = 'perto' | 'equilibrado' | 'aventureiro';

export interface DiscoveryOptions {
  /** Quão longe do teu gosto: perto = parecido com o que ouves; aventureiro = mais surpresas. */
  distance: Distance;
  /** 'nunca' = só artistas nunca ouvidos; 'segunda' = também os ouvidos 1-2 vezes sem opinião. */
  novelty: Novelty;
  /** Só artistas pouco conhecidos (popularidade baixa). */
  hiddenGems: boolean;
  /** Só faixas completas (sem previews de 30 s). */
  fullOnly: boolean;
  /** Máximo de faixas por artista na fila. */
  perArtist: 1 | 2;
}

export const DEFAULT_OPTIONS: DiscoveryOptions = {
  distance: 'equilibrado',
  novelty: 'nunca',
  hiddenGems: false,
  fullOnly: false,
  perArtist: 1,
};

/** Peso do acaso face ao gosto, por distância. */
export const ADVENTURE: Record<Distance, number> = { perto: 0.1, equilibrado: 0.3, aventureiro: 0.6 };
/** Parte máxima da fila do mesmo género, por distância (variedade). */
export const GENRE_SHARE: Record<Distance, number> = { perto: 0.7, equilibrado: 0.5, aventureiro: 0.35 };
/** Popularidade máxima (0..1) com "Só pouco conhecidos". */
export const GEM_MAX_POPULARITY = 0.35;

export interface DiscoveryQueueInput {
  candidates: TrackWithRef[];
  history: ListenEvent[];
  /** Faixas conhecidas, para saber o artista de cada evento do histórico. */
  catalog: TrackWithRef[];
  recommender?: Pick<Recommender, 'recommend'>;
  limit: number;
  options?: Partial<DiscoveryOptions>;
  /** Se false, faixas Deezer são previews de 30 s. Por omissão true. */
  fullLengthDeezer?: boolean;
  /** Já na fila (para reabastecer sem repetir). */
  excludeTrackIds?: Iterable<string>;
  excludeArtistKeys?: Iterable<string>;
  /** Memória já calculada (evita recalcular). */
  memory?: ArtistMemory;
  now?: number;
  random?: () => number;
}

export interface DiscoveryPick {
  track: TrackWithRef;
  score: number;
  /** PT-PT, para mostrar na fila. */
  reason: string;
  artistKey: string;
}

export function isPreviewTrack(t: Track, fullLengthDeezer = true): boolean {
  return t.isPreview ?? (t.source === 'deezer' && !fullLengthDeezer);
}

function songKey(t: Track): string {
  if (t.isrc) return 'isrc:' + t.isrc.toUpperCase();
  return (mainArtistKey(t) + '|' + t.title.toLowerCase().replace(/\s*[([].*?[)\]]\s*/g, ' ').replace(/\s+/g, ' ').trim());
}

function genreKey(t: Track): string {
  return (t.genres[0] ?? t.tags.find((x) => !x.startsWith('playlist:')) ?? '').toLowerCase().trim();
}

/** Filtro: o que pode entrar na Descoberta (sem ordenar). */
export function discoveryCandidates(input: DiscoveryQueueInput): TrackWithRef[] {
  const o = { ...DEFAULT_OPTIONS, ...input.options };
  const full = input.fullLengthDeezer ?? true;
  const mem = input.memory ?? buildArtistMemory(input.history, input.catalog, { now: input.now });
  const exTracks = new Set(input.excludeTrackIds ?? []);
  const exArtists = new Set(input.excludeArtistKeys ?? []);
  const heardIds = new Set(input.history.map((e) => e.trackId));
  const bySong = new Map<string, TrackWithRef>();

  for (const t of input.candidates) {
    if (exTracks.has(t.id) || heardIds.has(t.id)) continue;
    if (exArtists.has(mainArtistKey(t))) continue;
    if (!isNewArtist(t, mem, o.novelty)) continue;
    const preview = isPreviewTrack(t, full);
    if (o.fullOnly && preview) continue;
    if (!preview && t.durationSec > 0 && t.durationSec < 60) continue; // jingles, intros
    if (o.hiddenGems && t.popularity !== undefined && t.popularity > GEM_MAX_POPULARITY) continue;
    // A mesma música de várias fontes: fica a versão completa.
    const k = songKey(t);
    const prev = bySong.get(k);
    if (!prev || (isPreviewTrack(prev, full) && !preview)) bySong.set(k, t);
  }
  return [...bySong.values()];
}

/**
 * Fila da Descoberta.
 * Pontuação = (1 - acaso) x gosto + acaso x sorte, onde "gosto" é a posição dada pelo motor de
 * recomendação e "acaso" depende da distância escolhida. Previews valem um pouco menos.
 * No máximo `perArtist` faixas por artista e uma parte limitada da fila do mesmo género (GENRE_SHARE).
 */
export function discoveryQueue(input: DiscoveryQueueInput): DiscoveryPick[] {
  const o = { ...DEFAULT_OPTIONS, ...input.options };
  const rng = input.random ?? Math.random;
  const full = input.fullLengthDeezer ?? true;
  const mem = input.memory ?? buildArtistMemory(input.history, input.catalog, { now: input.now });
  const pool = discoveryCandidates({ ...input, memory: mem });
  if (!pool.length || input.limit <= 0) return [];

  const byId = new Map(pool.map((t) => [t.id, t]));
  let ranked: { t: TrackWithRef; taste: number; why?: string }[] = [];

  if (input.recommender) {
    // O motor só conhece as faixas que recebe: junta as do histórico para ele saber o teu gosto
    // (não entram na fila, filtramos pelo pool a seguir).
    const heard = new Set(input.history.map((e) => e.trackId));
    const context = input.catalog.filter((t) => heard.has(t.id) && !byId.has(t.id));
    const recs = input.recommender.recommend({
      candidates: [...pool, ...context],
      history: input.history,
      limit: Math.min(pool.length + context.length, Math.max(input.limit * 4, 40) + context.length),
      mode: 'forYou',
      now: input.now,
      random: input.random,
      activity: 'discovery',
    });
    const n = recs.length;
    ranked = recs
      .filter((r) => byId.has(r.trackId))
      .map((r, i) => ({ t: byId.get(r.trackId)!, taste: n > 1 ? 1 - i / (n - 1) : 1, why: r.reason }));
  }
  if (!ranked.length) {
    // Sem motor (ou sem resultados): popularidade como desempate.
    ranked = pool.map((t) => ({ t, taste: 0.5 + 0.3 * (t.popularity ?? 0.3) }));
  }

  const a = ADVENTURE[o.distance];
  const scored = ranked.map(({ t, taste, why }) => {
    let score = (1 - a) * taste + a * rng();
    if (isPreviewTrack(t, full)) score *= 0.85;
    if (o.hiddenGems && t.popularity !== undefined) score += 0.05 * (1 - t.popularity);
    return { t, score, why };
  });
  scored.sort((x, y) => y.score - x.score);

  const perArtist = new Map<string, number>();
  const perGenre = new Map<string, number>();
  const genreCap = Math.max(2, Math.ceil(input.limit * GENRE_SHARE[o.distance]));
  const out: DiscoveryPick[] = [];
  const leftovers: typeof scored = [];

  for (const s of scored) {
    if (out.length >= input.limit) break;
    const ak = mainArtistKey(s.t);
    if ((perArtist.get(ak) ?? 0) >= o.perArtist) continue;
    const g = genreKey(s.t);
    if (g && (perGenre.get(g) ?? 0) >= genreCap) { leftovers.push(s); continue; }
    perArtist.set(ak, (perArtist.get(ak) ?? 0) + 1);
    if (g) perGenre.set(g, (perGenre.get(g) ?? 0) + 1);
    out.push(pick(s.t, s.score, s.why, ak, mem));
  }
  // Se o limite de género deixou a fila curta, completa com o que sobrou.
  for (const s of leftovers) {
    if (out.length >= input.limit) break;
    const ak = mainArtistKey(s.t);
    if ((perArtist.get(ak) ?? 0) >= o.perArtist) continue;
    perArtist.set(ak, (perArtist.get(ak) ?? 0) + 1);
    out.push(pick(s.t, s.score, s.why, ak, mem));
  }
  return out;
}

function pick(t: TrackWithRef, score: number, why: string | undefined, artistKey: string, mem: ArtistMemory): DiscoveryPick {
  const second = mem.has(artistKey);
  const head = second ? 'Segunda oportunidade' : 'Artista novo para ti';
  const reason = why && !/descobr/i.test(why) ? `${head} · ${why}` : head;
  return { track: t, score, reason, artistKey };
}
