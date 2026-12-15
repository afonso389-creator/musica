// Junta o filtro de estudo com o motor de recomendação da app.
import { filterForStudy } from './studyFilter';
import type { StudyOptions, StudyTrack } from './types';

/** O mínimo do Recommender da app de que precisamos (estrutural, para não criar dependência). */
export interface RecommenderLike<T, E> {
  recommend(input: { candidates: T[]; history: E[]; seedTrackIds?: string[]; limit: number; mode?: 'autoplay' | 'forYou'; now?: number; random?: () => number; studyMode?: boolean }):
    { trackId: string; score: number; reason?: string }[];
}

export interface StudyQueueInput<T extends StudyTrack, E> {
  candidates: T[];
  history: E[];
  recommender?: RecommenderLike<T, E>;
  /** Faixa a tocar agora (para o autoplay seguir o ambiente). */
  seedTrackIds?: string[];
  /** Ids a não repetir (já na fila). */
  excludeIds?: Set<string>;
  limit: number;
  options?: StudyOptions;
  now?: number;
  random?: () => number;
}

export interface StudyPick { trackId: string; score: number; reason: string }

/**
 * Fila do modo de estudo: só entram faixas aprovadas pelo filtro; o motor ordena-as pelo teu gosto.
 * Pontuação final = 55% adequação ao estudo + 45% gosto (posição no motor).
 */
export function studyQueue<T extends StudyTrack, E>(input: StudyQueueInput<T, E>): StudyPick[] {
  const pool = input.excludeIds ? input.candidates.filter((c) => !input.excludeIds!.has(c.id)) : input.candidates;
  const approved = filterForStudy(pool, input.options);
  if (!approved.length) return [];
  const studyById = new Map(approved.map((a) => [a.track.id, a.verdict.score]));

  if (!input.recommender) {
    return approved.slice(0, input.limit).map((a) => ({ trackId: a.track.id, score: a.verdict.score, reason: 'Boa para estudar' }));
  }

  const recs = input.recommender.recommend({
    candidates: approved.map((a) => a.track),
    history: input.history,
    seedTrackIds: input.seedTrackIds,
    limit: Math.min(approved.length, Math.max(input.limit * 3, 20)),
    mode: input.seedTrackIds?.length ? 'autoplay' : 'forYou',
    now: input.now,
    random: input.random,
    // Eventos com context 'study' pesam por inteiro (fora do modo de estudo pesam 0.3).
    studyMode: true,
  });
  const n = recs.length;
  const out = recs.map((r, i) => {
    const taste = n > 1 ? 1 - i / (n - 1) : 1;
    const study = studyById.get(r.trackId) ?? 0;
    return { trackId: r.trackId, score: 0.55 * study + 0.45 * taste, reason: r.reason ?? 'Boa para estudar' };
  });
  return out.sort((a, b) => b.score - a.score).slice(0, input.limit);
}
