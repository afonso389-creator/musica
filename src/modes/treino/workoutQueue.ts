// Junta o filtro de treino com o motor de recomendação e dá forma à energia da sessão.
import { filterForWorkout } from './workoutFilter';
import type { EnergyCurve, WorkoutOptions, WorkoutTrack } from './types';

/** O mínimo do Recommender da app de que precisamos. */
export interface RecommenderLike<T, E> {
  recommend(input: { candidates: T[]; history: E[]; seedTrackIds?: string[]; limit: number; mode?: 'autoplay' | 'forYou'; now?: number; random?: () => number }):
    { trackId: string; score: number; reason?: string }[];
}

export interface WorkoutQueueInput<T extends WorkoutTrack, E> {
  candidates: T[];
  history: E[];
  /** O Recommender da app (estrutural, para não prender o filtro ao Track da app). */
  recommender?: RecommenderLike<T, E>;
  /** Faixa a tocar agora (para o autoplay seguir o ambiente). */
  seedTrackIds?: string[];
  /** Ids a não repetir (ex.: o que já está na fila). */
  excludeIds?: Iterable<string>;
  limit: number;
  options?: WorkoutOptions;
  now?: number;
  random?: () => number;
}

export interface WorkoutPick<T> { track: T; trackId: string; score: number; energy: number; reason: string }

/**
 * Fila do modo de treino: só entram faixas enérgicas; o motor ordena-as pelo teu gosto.
 * Pontuação = 55% adequação ao treino + 45% gosto (posição no motor). Depois aplica a curva de energia.
 */
export function workoutQueue<T extends WorkoutTrack, E>(input: WorkoutQueueInput<T, E>): WorkoutPick<T>[] {
  const exclude = new Set(input.excludeIds ?? []);
  // Mesma faixa vinda de duas fontes (ISRC): fica a primeira (o host põe as completas primeiro).
  const seenIsrc = new Set<string>();
  const cands = input.candidates.filter((t) => {
    if (exclude.has(t.id)) return false;
    if (t.isrc) { if (seenIsrc.has(t.isrc)) return false; seenIsrc.add(t.isrc); }
    return true;
  });
  const approved = filterForWorkout(cands, input.options);
  if (!approved.length) return [];
  const byId = new Map(approved.map((a) => [a.track.id, a]));
  const fitReason = (id: string) => byId.get(id)!.verdict.reasons.find((r) => r.startsWith('Ritmo certo')) ?? 'Boa para treinar';

  let picks: WorkoutPick<T>[];
  if (!input.recommender) {
    picks = approved.slice(0, input.limit).map((a) => ({
      track: a.track, trackId: a.track.id, score: a.verdict.score, energy: a.verdict.energy, reason: fitReason(a.track.id),
    }));
  } else {
    const recs = input.recommender.recommend({
      candidates: approved.map((a) => a.track),
      history: input.history,
      seedTrackIds: input.seedTrackIds,
      limit: Math.min(approved.length, Math.max(input.limit * 3, 20)),
      mode: input.seedTrackIds?.length ? 'autoplay' : 'forYou',
      now: input.now,
      random: input.random,
    });
    const n = recs.length;
    picks = recs
      .filter((r) => byId.has(r.trackId))
      .map((r, i) => {
        const a = byId.get(r.trackId)!;
        const taste = n > 1 ? 1 - i / (n - 1) : 1;
        return {
          track: a.track, trackId: a.track.id, energy: a.verdict.energy,
          score: 0.55 * a.verdict.score + 0.45 * taste,
          reason: r.reason ?? fitReason(a.track.id),
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, input.limit);
  }
  return shapeEnergy(picks, input.options?.curve ?? 'piramide');
}

/**
 * Ordena a fila segundo a curva de energia:
 * - constante: pela pontuação (as melhores primeiro);
 * - subida: da menos para a mais enérgica;
 * - piramide: ~20% a aquecer (energia a subir), pico pela pontuação, ~15% a arrefecer (energia a descer).
 */
export function shapeEnergy<P extends { energy: number; score: number }>(picks: P[], curve: EnergyCurve): P[] {
  if (curve === 'constante' || picks.length < 3) return [...picks].sort((a, b) => b.score - a.score);
  const byEnergy = [...picks].sort((a, b) => a.energy - b.energy || b.score - a.score);
  if (curve === 'subida') return byEnergy;
  const nWarm = Math.max(1, Math.round(picks.length * 0.2));
  const nCool = picks.length >= 6 ? Math.max(1, Math.round(picks.length * 0.15)) : 0;
  const warm = byEnergy.slice(0, nWarm); // já a subir
  const cool = byEnergy.slice(nWarm, nWarm + nCool).reverse(); // a descer
  const used = new Set<P>([...warm, ...cool]);
  const peak = picks.filter((p) => !used.has(p)).sort((a, b) => b.score - a.score);
  return [...warm, ...peak, ...cool];
}
