// Sessão do modo humor, fora do componente React: continua viva quando sais da página do modo.
// O reabastecimento ("fila infinita") é feito pelo host via host.setRefill(): funciona com o ecrã fechado.
import type { ModeHost, ModeTrack } from '../modeTypes';
import { buildMoodQueue, type MoodPick } from './moodQueue';
import { gatherMoodCandidates } from './sources';
import type { MoodOptions, MoodTrack } from './types';

export const LISTEN_CONTEXT = 'mood';
export const BATCH = 20;
export const TRANSITION = 8;

export interface MoodSession {
  opts: MoodOptions;
  pool: MoodTrack[];
  queued: Set<string>;
  index: number;
  picks: Map<string, MoodPick<MoodTrack>>;
}

let current: MoodSession | null = null;
/** Host mais recente (o componente atualiza-o a cada render; o histórico muda ao longo da sessão). */
let latestHost: ModeHost | null = null;
let refilling: Promise<RefillItem[]> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

type RefillItem = { track: ModeTrack; reason?: string };

export function getMoodSession(): MoodSession | null { return current; }
export function subscribeMoodSession(f: () => void): () => void { listeners.add(f); return () => { listeners.delete(f); }; }
export function updateMoodHost(host: ModeHost): void { latestHost = host; }

function nextBatch(host: Pick<ModeHost, 'history' | 'recommender'>, s: MoodSession, nowPlaying: ModeTrack | null): RefillItem[] {
  const picks = buildMoodQueue({
    candidates: s.pool, history: host.history, recommender: host.recommender,
    seedTrackIds: nowPlaying ? [nowPlaying.id] : undefined,
    limit: BATCH, options: s.opts, exclude: s.queued, startIndex: s.index, transitionLength: TRANSITION,
  });
  s.index += picks.length;
  picks.forEach((p) => { s.queued.add(p.trackId); s.picks.set(p.trackId, p); });
  return picks.map((p) => ({ track: p.track as ModeTrack, reason: p.reason }));
}

/**
 * Próximo lote para a fila infinita (o host acrescenta-o). Depois de chegar ao humor-alvo, continua nele.
 * Chamadas em simultâneo partilham o mesmo pedido.
 */
export function moodRefill(host: ModeHost, nowPlaying: ModeTrack | null): Promise<RefillItem[]> {
  const s = current;
  if (!s) return Promise.resolve([]);
  if (refilling) return refilling.then(() => []);
  refilling = (async () => {
    let items = nextBatch(host, s, nowPlaying);
    if (items.length < 5) {
      const target = s.opts.target ?? s.opts.mood;
      const more = await gatherMoodCandidates(host, { ...s.opts, mood: target, target: undefined });
      const ids = new Set(s.pool.map((t) => t.id));
      s.pool.push(...more.filter((t) => !ids.has(t.id)));
      items = [...items, ...nextBatch(host, s, nowPlaying)];
    }
    // A sessão pode ter sido parada ou trocada entretanto.
    if (current !== s) return [];
    emit();
    return items;
  })()
    .catch(() => [] as RefillItem[])
    .finally(() => { refilling = null; });
  return refilling;
}

/** Começa (ou recomeça com outro humor), toca e regista o refill no host. Devolve quantas faixas pôs na fila (0 = nada). */
export async function startMoodSession(host: ModeHost, opts: MoodOptions): Promise<number> {
  latestHost = host;
  const pool = await gatherMoodCandidates(host, opts);
  const s: MoodSession = { opts, pool, queued: new Set(), index: 0, picks: new Map() };
  const items = nextBatch(host, s, host.nowPlaying);
  if (!items.length) return 0;
  current = s;
  refilling = null;
  host.playQueue(items, LISTEN_CONTEXT);
  host.setRefill((np) => moodRefill(latestHost ?? host, np));
  emit();
  return items.length;
}

/** Termina a sessão. Passa null para não mexer no refill do host (ex.: outro modo já tomou conta). */
export function stopMoodSession(host?: ModeHost | null): void {
  current = null;
  refilling = null;
  (host === undefined ? latestHost : host)?.setRefill(null);
  emit();
}
