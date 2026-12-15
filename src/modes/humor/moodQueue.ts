// Fila do modo humor: junta o encaixe no humor com o motor de recomendação (o teu gosto).
// Se houver humor-alvo, a fila começa no teu humor e vai mudando aos poucos (princípio "iso":
// primeiro acompanhar, depois levar), em vez de saltar logo de triste para eufórico.
import type { ListenEvent, Recommender } from '../../recommender/types';
import { MOODS } from './moods';
import { blendPoint, moodScoreAt } from './moodFilter';
import type { MoodOptions, MoodTrack, MoodVerdict } from './types';

export interface MoodQueueInput<T extends MoodTrack> {
  candidates: T[];
  history: ListenEvent[];
  recommender?: Pick<Recommender, 'recommend'>;
  /** Faixa a tocar agora (o autoplay segue-a). */
  seedTrackIds?: string[];
  limit: number;
  options: MoodOptions;
  /** Ids que não devem entrar (já tocaram / já estão na fila). */
  exclude?: Iterable<string>;
  /** Quantas faixas da transição já tocaram (para continuar a fila sem recomeçar). Por omissão 0. */
  startIndex?: number;
  /** Em quantas faixas se faz a mudança de humor. Por omissão 8. */
  transitionLength?: number;
  now?: number;
  random?: () => number;
}

export interface MoodPick<T extends MoodTrack> {
  track: T;
  trackId: string;
  score: number;
  reason: string;
  /** 0..1, quanto da mudança de humor já foi feita nesta faixa (1 = no alvo). */
  progress: number;
}

const STEPS = 10;
const smooth = (x: number) => x * x * (3 - 2 * x);

export function buildMoodQueue<T extends MoodTrack>(input: MoodQueueInput<T>): MoodPick<T>[] {
  const { options } = input;
  const from = MOODS[options.mood];
  const to = MOODS[options.target ?? options.mood];
  const moving = from.id !== to.id;
  const transitionLength = Math.max(2, input.transitionLength ?? 8);
  const startIndex = input.startIndex ?? 0;
  const year = new Date(input.now ?? Date.now()).getFullYear();
  const exclude = new Set(input.exclude ?? []);

  // Deduplica (id e ISRC, preferindo a versão completa) e tira excluídas.
  const byKey = new Map<string, T>();
  for (const t of input.candidates) {
    if (exclude.has(t.id)) continue;
    const key = t.isrc ? `isrc:${t.isrc}` : t.id;
    const prev = byKey.get(key);
    if (!prev || (prev.isPreview && !t.isPreview)) byKey.set(key, t);
  }
  const all = [...byKey.values()];

  // Pontos do caminho (discretizados em STEPS) e veredictos em cache.
  const progressAt = (slot: number) => (moving ? Math.min(1, (startIndex + slot) / (transitionLength - 1)) : 1);
  const step = (p: number) => Math.round(smooth(p) * STEPS);
  const cache = new Map<string, MoodVerdict>();
  const verdict = (t: T, s: number) => {
    const k = `${s}|${t.id}`;
    let v = cache.get(k);
    if (!v) { v = moodScoreAt(t, blendPoint(from, to, s / STEPS), options, year); cache.set(k, v); }
    return v;
  };

  const firstStep = step(progressAt(0));
  const lastStep = step(progressAt(input.limit - 1));
  const probeSteps = [...new Set([firstStep, Math.round((firstStep + lastStep) / 2), lastStep])];
  const pool = all.filter((t) => probeSteps.some((s) => verdict(t, s).accepted));
  if (!pool.length) return [];

  // Gosto: posição no motor de recomendação (1 = topo).
  const taste = new Map<string, { v: number; reason?: string }>();
  if (input.recommender) {
    const recs = input.recommender.recommend({
      candidates: pool,
      history: input.history,
      seedTrackIds: input.seedTrackIds,
      limit: Math.min(pool.length, 200),
      mode: input.seedTrackIds?.length ? 'autoplay' : 'forYou',
      now: input.now,
      random: input.random,
    });
    const n = recs.length;
    recs.forEach((r, i) => taste.set(r.trackId, { v: n > 1 ? 1 - i / (n - 1) : 1, reason: r.reason }));
  }
  const tasteW = input.recommender ? 0.4 : 0;
  const rnd = input.random ?? Math.random;

  const used = new Set<string>();
  const perArtist = new Map<string, number>();
  const out: MoodPick<T>[] = [];
  for (let slot = 0; slot < input.limit; slot++) {
    const p = progressAt(slot);
    const s = step(p);
    const recent = out.slice(-2).map((x) => x.track.artist.toLowerCase());
    let best: { t: T; total: number; v: MoodVerdict } | null = null;
    for (const t of pool) {
      if (used.has(t.id)) continue;
      const v = verdict(t, s);
      if (!v.accepted) continue;
      const artist = t.artist.toLowerCase();
      if ((perArtist.get(artist) ?? 0) >= 2) continue;
      let total = (1 - tasteW) * v.score + tasteW * (taste.get(t.id)?.v ?? 0) + rnd() * 0.02;
      if (recent.includes(artist)) total -= 0.3;
      if (!best || total > best.total) best = { t, total, v };
    }
    if (!best) break;
    used.add(best.t.id);
    const artist = best.t.artist.toLowerCase();
    perArtist.set(artist, (perArtist.get(artist) ?? 0) + 1);
    const tr = taste.get(best.t.id);
    let reason: string;
    if (moving && p < 1) reason = slot === 0 && startIndex === 0 ? `Começa ${from.label.toLowerCase()}` : `A caminho de ${to.label}`;
    else if (tr?.reason && tr.v > 0.6) reason = tr.reason;
    else reason = `Humor: ${to.label}`;
    out.push({ track: best.t, trackId: best.t.id, score: best.total, reason, progress: moving ? p : 1 });
  }
  return out;
}
