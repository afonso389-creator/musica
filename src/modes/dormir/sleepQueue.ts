// Junta o filtro de dormir com o motor de recomendação da app.
import { filterForSleep } from './sleepFilter';
import type { SleepOptions, SleepTrack } from './types';

export const LISTEN_CONTEXT = 'sleep';

/** O mínimo do Recommender da app de que precisamos (estrutural, sem dependência). */
export interface RecommenderLike<T, E> {
  recommend(input: {
    candidates: T[]; history: E[]; seedTrackIds?: string[]; limit: number; mode?: 'autoplay' | 'forYou';
    now?: number; random?: () => number; activity?: string; modeContext?: string;
  }): { trackId: string; score: number; reason?: string }[];
}

export interface SleepQueueInput<T extends SleepTrack, E> {
  candidates: T[];
  history: E[];
  recommender?: RecommenderLike<T, E>;
  seedTrackIds?: string[];
  limit: number;
  options?: SleepOptions;
  /** Ids a não repetir (ex.: o que já está na fila). */
  excludeIds?: Iterable<string>;
  now?: number;
  random?: () => number;
}

export interface SleepPick<T> { track: T; trackId: string; score: number; sleep: number; reason: string }

/**
 * Fila do modo dormir: só entram faixas aprovadas pelo filtro; o motor ordena-as pelo teu gosto.
 * Pontuação = 65% adequação ao sono + 35% gosto. Depois, "descida suave": a segunda metade
 * da fila é reordenada para as faixas mais calmas ficarem no fim.
 */
export function sleepQueue<T extends SleepTrack, E>(input: SleepQueueInput<T, E>): SleepPick<T>[] {
  const exclude = new Set(input.excludeIds ?? []);
  const approved = filterForSleep(input.candidates.filter((c) => !exclude.has(c.id)), input.options);
  if (!approved.length || input.limit <= 0) return [];
  const byId = new Map(approved.map((a) => [a.track.id, a]));

  let picks: SleepPick<T>[];
  if (!input.recommender) {
    picks = approved.map((a) => ({ track: a.track, trackId: a.track.id, score: a.verdict.score, sleep: a.verdict.score, reason: 'Boa para adormecer' }));
  } else {
    const recs = input.recommender.recommend({
      candidates: approved.map((a) => a.track),
      history: input.history,
      seedTrackIds: input.seedTrackIds,
      limit: Math.min(approved.length, Math.max(input.limit * 3, 20)),
      mode: input.seedTrackIds?.length ? 'autoplay' : 'forYou',
      now: input.now,
      random: input.random,
      // Eventos com context 'sleep' pesam por inteiro aqui (fora do modo pesam 0.3).
      activity: LISTEN_CONTEXT,
      modeContext: LISTEN_CONTEXT,
    });
    const n = recs.length;
    picks = recs.flatMap((r, i) => {
      const a = byId.get(r.trackId);
      if (!a) return [];
      const taste = n > 1 ? 1 - i / (n - 1) : 1;
      const sleep = a.verdict.score;
      return [{ track: a.track, trackId: r.trackId, score: 0.65 * sleep + 0.35 * taste, sleep, reason: r.reason ?? 'Boa para adormecer' }];
    });
  }

  // Máximo 2 seguidas do mesmo artista, ordenado pela pontuação.
  picks.sort((a, b) => b.score - a.score);
  const chosen: SleepPick<T>[] = [];
  const perArtist = new Map<string, number>();
  for (const p of picks) {
    const k = p.track.artist.toLowerCase();
    if ((perArtist.get(k) ?? 0) >= 2) continue;
    perArtist.set(k, (perArtist.get(k) ?? 0) + 1);
    chosen.push(p);
    if (chosen.length >= input.limit) break;
  }
  return windDown(chosen);
}

/** Mantém a primeira metade (o teu gosto primeiro) e põe as mais calmas no fim. */
export function windDown<P extends { sleep: number }>(list: P[]): P[] {
  if (list.length < 4) return list;
  const half = Math.ceil(list.length / 2);
  const tail = list.slice(half).sort((a, b) => a.sleep - b.sleep);
  return [...list.slice(0, half), ...tail];
}
