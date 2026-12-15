// Fila da festa: só faixas aprovadas, o motor dá o gosto, e a ordem segue uma curva de energia
// sem o mesmo artista seguido e sem saltos bruscos de BPM.
import { filterForParty } from './partyFilter';
import type { EnergyCurve, PartyOptions, PartyPick, PartyTrack } from './types';

/** O mínimo do Recommender da app de que precisamos (estrutural). */
export interface RecommenderLike<T, E> {
  recommend(input: { candidates: T[]; history: E[]; seedTrackIds?: string[]; limit: number; mode?: 'autoplay' | 'forYou'; now?: number; random?: () => number }):
    { trackId: string; score: number; reason?: string }[];
}

export interface PartyQueueInput<T extends PartyTrack, E> {
  candidates: T[];
  history: E[];
  recommender?: RecommenderLike<T, E>;
  /** Faixa a tocar agora (para a continuação seguir o ambiente). */
  seedTrackIds?: string[];
  limit: number;
  options?: PartyOptions;
  /** Posição na festa da 1.ª faixa desta fila (0 no início; nº de faixas já postas ao acrescentar). */
  position?: number;
  /** Ids a não repetir (já tocadas/postas na fila nesta festa). */
  excludeIds?: Iterable<string>;
  /** Últimos artistas da fila (mais recente no fim), para não repetir artista ao acrescentar. */
  recentArtists?: string[];
  /** Energia da última faixa posta, para a transição ser suave ao acrescentar. */
  lastEnergy?: number;
  lastBpm?: number;
  now?: number;
  random?: () => number;
}

/** Energia alvo (0..1) para a faixa número i da festa. */
export function energyTarget(curve: EnergyCurve, i: number): number {
  switch (curve) {
    case 'sempre-alto': return 0.88;
    case 'ondas': return 0.75 + 0.15 * Math.sin(i / 2.5);
    case 'aquecer':
    default:
      // Começa a 0.55, chega ao pico à 10.ª faixa e depois respira de 8 em 8 faixas.
      if (i < 10) return 0.55 + 0.35 * (i / 10);
      return i % 8 === 7 ? 0.72 : 0.9;
  }
}

const ARTIST_GAP = 4;

export function partyQueue<T extends PartyTrack, E>(input: PartyQueueInput<T, E>): PartyPick[] {
  const opts = input.options ?? {};
  const exclude = new Set(input.excludeIds ?? []);
  const approved = filterForParty(input.candidates.filter((c) => !exclude.has(c.id)), opts);
  if (!approved.length) return [];

  // Gosto: posição no ranking do motor (0..1). Sem motor, todas as faixas valem o mesmo.
  const taste = new Map<string, { v: number; reason?: string }>();
  if (input.recommender) {
    const recs = input.recommender.recommend({
      candidates: approved.map((a) => a.track),
      history: input.history,
      seedTrackIds: input.seedTrackIds,
      limit: approved.length,
      mode: input.seedTrackIds?.length ? 'autoplay' : 'forYou',
      now: input.now,
      random: input.random,
    });
    const n = recs.length;
    recs.forEach((r, i) => taste.set(r.trackId, { v: n > 1 ? 1 - i / (n - 1) : 1, reason: r.reason }));
  }
  const tw = Math.max(0, Math.min(1, opts.tasteWeight ?? 0.4));
  const base = approved.map(({ track, verdict }) => {
    const t = taste.get(track.id);
    const tasteV = input.recommender ? (t?.v ?? 0) : 0.5;
    const reason = verdict.reasons.find((r) => r === 'Está nas tabelas' || r === 'Êxito popular') ?? t?.reason ?? verdict.reasons[0] ?? 'Boa para dançar';
    return { track, energy: verdict.energy, score: (1 - tw) * verdict.score + tw * tasteV, reason };
  });

  // Sequenciação gulosa: a cada passo, a faixa que melhor junta pontuação, energia alvo e transição suave.
  const curve = opts.energyCurve ?? 'aquecer';
  const pool = base.sort((a, b) => b.score - a.score).slice(0, Math.max(input.limit * 4, 40));
  const recent = [...(input.recentArtists ?? [])];
  let prevE = input.lastEnergy;
  let prevBpm = input.lastBpm;
  const out: PartyPick[] = [];
  const pos0 = input.position ?? 0;

  while (out.length < input.limit && pool.length) {
    const target = energyTarget(curve, pos0 + out.length);
    const recentSet = new Set(recent.slice(-ARTIST_GAP).map((a) => a.toLowerCase()));
    let best = -1, bestCost = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      let v = c.score - 0.6 * Math.abs(c.energy - target);
      if (prevE !== undefined) v -= 0.25 * Math.max(0, Math.abs(c.energy - prevE) - 0.2);
      if (prevBpm && c.track.bpm) v -= Math.min(0.15, 0.003 * Math.abs(c.track.bpm - prevBpm));
      if (recentSet.has(c.track.artist.toLowerCase())) v -= 1; // só se não houver alternativa
      if (v > bestCost) { bestCost = v; best = i; }
    }
    const [c] = pool.splice(best, 1);
    out.push({ trackId: c.track.id, score: c.score, energy: c.energy, reason: c.reason });
    recent.push(c.track.artist);
    prevE = c.energy;
    prevBpm = c.track.bpm ?? prevBpm;
  }
  return out;
}

/** Recebe o histórico e devolve os ids tocados nas últimas `hours` horas (para não repetir na festa). */
export function recentlyPlayedIds(history: { trackId: string; at: number }[], now = Date.now(), hours = 3): Set<string> {
  const since = now - hours * 3600_000;
  return new Set(history.filter((e) => e.at >= since).map((e) => e.trackId));
}
