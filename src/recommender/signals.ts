import type { ListenEvent, Track } from './types';

export const PREVIEW_SEC = 30;

const BASIC_CONTEXTS = new Set(['library', 'search', 'radio', 'playlist']);

/** Peso dos eventos de um modo quando se recomenda FORA desse modo. */
const OUTSIDE_WEIGHT: Record<string, number> = {
  study: 0.3, sleep: 0.3, workout: 0.5, party: 0.5, driving: 0.7, mood: 1, discovery: 1,
};
/** Multiplicador dos skips dentro de um modo ("não é para agora" em vez de "não gosto"). */
const SKIP_WEIGHT: Record<string, number> = {
  study: 0.5, sleep: 0.5, workout: 0.5, party: 0.5, driving: 0.5, mood: 0.5, discovery: 1,
};

export function contextWeights(context: string | undefined, activity: string | undefined): { all: number; skip: number } {
  if (!context || BASIC_CONTEXTS.has(context)) return { all: 1, skip: 1 };
  const all = context === activity ? 1 : OUTSIDE_WEIGHT[context] ?? 0.5;
  return { all, skip: SKIP_WEIGHT[context] ?? 0.5 };
}

export interface TrackSignal {
  /** Afinidade acumulada com decaimento temporal (positiva = gosta). */
  affinity: number;
  plays: number;
  completes: number;
  skips: number;
  liked: boolean;
  disliked: boolean;
  lastPlayedAt: number;
}

const DAY = 86_400_000;
export const SESSION_GAP_MS = 30 * 60_000;

/**
 * Foi uma pré-visualização? Usa a marca do evento; senão a da faixa; senão deduz
 * (faixa longa que "acabou" por volta dos 30 s).
 */
export function isPreviewEvent(e: ListenEvent, t?: Track): boolean {
  if (e.isPreview !== undefined) return e.isPreview;
  if (t?.isPreview) return true;
  return e.type === 'complete' && e.durationSec > 60 && e.positionSec > 0 && e.positionSec <= PREVIEW_SEC + 1;
}

export function completionOf(e: ListenEvent, preview = false): number {
  if (preview) return Math.min(1, Math.max(0, e.positionSec / Math.min(PREVIEW_SEC, e.durationSec || PREVIEW_SEC)));
  if (e.durationSec > 0) return Math.min(1, Math.max(0, e.positionSec / e.durationSec));
  return e.type === 'complete' ? 1 : 0;
}

function blank(): TrackSignal {
  return { affinity: 0, plays: 0, completes: 0, skips: 0, liked: false, disliked: false, lastPlayedAt: 0 };
}

/**
 * Converte o histórico em sinais por faixa.
 * - complete: +1 (+1.2 se escolhida à mão, que é sinal mais forte)
 * - skip: até -1; skips cedo (<30 s ou <25 %) pesam o máximo; skips em rádio/autoplay
 *   pesam mais porque significam "a recomendação falhou".
 * - like/unlike/dislike são estado (o último ganha) e não decaem com o tempo.
 * - pré-visualizações (30 s) dão sinais mais fracos: ouvir 30 s até ao fim vale 0.6 de
 *   uma faixa completa, e um skip depois de 10 s numa preview vale pouco.
 * - eventos de modos (study, mood, workout...) pesam menos fora do seu modo, e os skips
 *   dentro de um modo pesam metade (ver contextWeights).
 * Todos os outros pesos decaem com meia-vida `halfLifeDays`.
 */
export function buildSignals(
  history: ListenEvent[],
  now: number,
  halfLifeDays: number,
  lookup: (id: string) => Track | undefined = () => undefined,
  activity?: string,
): Map<string, TrackSignal> {
  const out = new Map<string, TrackSignal>();
  const sorted = [...history].sort((a, b) => a.at - b.at);
  const hl = halfLifeDays * DAY;
  for (const e of sorted) {
    let s = out.get(e.trackId);
    if (!s) out.set(e.trackId, (s = blank()));
    const cw = contextWeights(e.context, activity);
    const decay = Math.pow(0.5, Math.max(0, now - e.at) / hl) * cw.all;
    const preview = isPreviewEvent(e, lookup(e.trackId));
    const manual = e.context === 'library' || e.context === 'search' || e.context === 'playlist';
    switch (e.type) {
      case 'play':
        s.plays++;
        s.lastPlayedAt = Math.max(s.lastPlayedAt, e.at);
        break;
      case 'complete':
        s.completes++;
        s.affinity += (manual ? 1.2 : 1) * (preview ? 0.6 : 1) * decay;
        s.lastPlayedAt = Math.max(s.lastPlayedAt, e.at);
        break;
      case 'skip': {
        const c = completionOf(e, preview);
        let w: number;
        if (preview) w = e.positionSec < 10 ? 0.8 : 0.4;
        else w = e.positionSec < 30 || c < 0.25 ? 1 : Math.max(0.3, 1 - c);
        s.skips++;
        // Nos modos (humor, estudo...), saltar costuma ser "não é para agora", não "não gosto".
        s.affinity -= w * (manual ? 0.6 : 1) * cw.skip * decay;
        s.lastPlayedAt = Math.max(s.lastPlayedAt, e.at);
        break;
      }
      case 'like':
        s.liked = true;
        s.disliked = false;
        break;
      case 'unlike':
        s.liked = false;
        break;
      case 'dislike':
        s.disliked = true;
        s.liked = false;
        break;
    }
  }
  for (const s of out.values()) {
    if (s.liked) s.affinity += 2.5;
    if (s.disliked) s.affinity = Math.min(s.affinity, -3);
  }
  return out;
}

/** Comprime afinidades grandes (100 audições não valem 100x uma). */
export function compress(a: number): number {
  return Math.sign(a) * Math.log1p(Math.abs(a));
}

export interface Session {
  events: ListenEvent[];
  skippedIds: string[];
  completedIds: string[];
  /** Fração de skips nas últimas faixas tocadas em rádio/autoplay (0..1). */
  recentSkipRate: number;
  /** Artistas tocados na sessão, ordem cronológica (ids de faixa). */
  playedIds: string[];
}

/** Sessão atual: eventos seguidos sem pausas > 30 min, terminando há < 30 min. */
export function currentSession(history: ListenEvent[], now: number): Session {
  const sorted = [...history].sort((a, b) => a.at - b.at);
  const events: ListenEvent[] = [];
  let last = now;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const e = sorted[i];
    if (last - e.at > SESSION_GAP_MS) break;
    events.unshift(e);
    last = e.at;
  }
  const skippedIds = events.filter((e) => e.type === 'skip').map((e) => e.trackId);
  const completedIds = events.filter((e) => e.type === 'complete').map((e) => e.trackId);
  const ends = events.filter((e) => (e.type === 'skip' || e.type === 'complete') && e.context === 'radio').slice(-5);
  const recentSkipRate = ends.length ? ends.filter((e) => e.type === 'skip').length / ends.length : 0;
  const playedIds: string[] = [];
  for (const e of events) {
    if ((e.type === 'play' || e.type === 'complete' || e.type === 'skip') && playedIds[playedIds.length - 1] !== e.trackId) {
      playedIds.push(e.trackId);
    }
  }
  return { events, skippedIds, completedIds, recentSkipRate, playedIds };
}
