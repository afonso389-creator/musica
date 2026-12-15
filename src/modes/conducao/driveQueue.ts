// Junta o filtro de condução com o motor de recomendação da app.
import { buildFamiliarity, filterForDriving, norm } from './driveFilter';
import type { DriveListenEvent, DriveOptions, DrivePick, DriveTrack } from './types';

/** O mínimo do Recommender da app (estrutural, para não criar dependência). */
export interface RecommenderLike<T, E> {
  recommend(input: { candidates: T[]; history: E[]; seedTrackIds?: string[]; limit: number; mode?: 'autoplay' | 'forYou'; now?: number; random?: () => number }):
    { trackId: string; score: number; reason?: string }[];
}

export interface DriveQueueInput<T extends DriveTrack, E extends DriveListenEvent> {
  candidates: T[];
  history: E[];
  recommender?: RecommenderLike<T, E>;
  seedTrackIds?: string[];
  limit: number;
  options?: DriveOptions;
  /** Faixas que já tocaram nesta viagem (não repetem). */
  exclude?: Iterable<string>;
  /** trackId → artista, para ligar o histórico a artistas. Por omissão usa os candidatos. */
  artistOf?: (trackId: string) => string | undefined;
  now?: number;
  random?: () => number;
}

/** Pesos da pontuação final. */
export const WEIGHTS = { energy: 0.45, familiarity: 0.3, taste: 0.25 } as const;

/**
 * Fila do modo condução. Só entram faixas animadas aprovadas pelo filtro; ordena por
 * 45% energia + 30% familiaridade + 25% gosto (posição no motor), e afasta o mesmo artista
 * (nunca dois seguidos, idealmente 3 faixas de intervalo).
 */
export function driveQueue<T extends DriveTrack, E extends DriveListenEvent>(input: DriveQueueInput<T, E>): DrivePick[] {
  const now = input.now ?? Date.now();
  const byId = new Map(input.candidates.map((c) => [c.id, c]));
  const artistOf = input.artistOf ?? ((id: string) => byId.get(id)?.artist);
  const idx = buildFamiliarity(input.history, artistOf, now);
  const exclude = new Set(input.exclude ?? []);

  // Mesma música de fontes diferentes (ISRC ou artista+título) só entra uma vez.
  const seen = new Set<string>();
  const unique = input.candidates.filter((c) => {
    if (exclude.has(c.id)) return false;
    const key = c.isrc ? `isrc:${c.isrc}` : `${norm(c.artist)}|${norm(c.title).replace(/\s*\(.*?\)\s*/g, '')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const approved = filterForDriving(unique, input.options, idx);
  if (!approved.length) return [];

  let ranked: DrivePick[];
  if (input.recommender) {
    const recs = input.recommender.recommend({
      candidates: approved.map((a) => a.track),
      history: input.history,
      seedTrackIds: input.seedTrackIds,
      limit: Math.min(approved.length, Math.max(input.limit * 3, 30)),
      mode: input.seedTrackIds?.length ? 'autoplay' : 'forYou',
      now,
      random: input.random,
    });
    const n = recs.length;
    const tasteById = new Map(recs.map((r, i) => [r.trackId, { taste: n > 1 ? 1 - i / (n - 1) : 1, reason: r.reason }]));
    // Faixas aprovadas que o motor deixou de fora (limite/diversidade) ficam com gosto 0, mas podem entrar se forem muito conhecidas.
    ranked = approved.map((a) => {
      const v = a.verdict;
      const t = tasteById.get(a.track.id);
      return { trackId: a.track.id, score: WEIGHTS.energy * v.energy + WEIGHTS.familiarity * v.familiarity + WEIGHTS.taste * (t?.taste ?? 0), reason: pickReason(v.familiarity, t?.reason) };
    });
  } else {
    ranked = approved.map((a) => ({
      trackId: a.track.id,
      score: (WEIGHTS.energy * a.verdict.energy + WEIGHTS.familiarity * a.verdict.familiarity) / (WEIGHTS.energy + WEIGHTS.familiarity),
      reason: pickReason(a.verdict.familiarity),
    }));
  }
  ranked.sort((a, b) => b.score - a.score);
  return spaceArtists(ranked, (id) => byId.get(id)?.artist ?? '', input.limit);
}

function pickReason(fam: number, recReason?: string): string {
  if (fam >= 0.7) return 'Conheces bem';
  if (recReason) return recReason;
  if (fam >= 0.4) return 'Um êxito conhecido';
  return 'Animada para a estrada';
}

/** Reordena para o mesmo artista não aparecer nas últimas `gap` posições, mantendo a ordem o mais possível. */
export function spaceArtists(picks: DrivePick[], artistOf: (id: string) => string, limit: number, gap = 3): DrivePick[] {
  const pool = [...picks];
  const out: DrivePick[] = [];
  while (out.length < limit && pool.length) {
    const recent = new Set(out.slice(-gap).map((p) => norm(artistOf(p.trackId))));
    let i = pool.findIndex((p) => !recent.has(norm(artistOf(p.trackId))));
    if (i < 0) {
      // Só restam artistas recentes: aceita se não for o mesmo da faixa anterior; senão pára.
      const last = out.length ? norm(artistOf(out[out.length - 1].trackId)) : '';
      i = pool.findIndex((p) => norm(artistOf(p.trackId)) !== last);
      if (i < 0) break;
    }
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}
