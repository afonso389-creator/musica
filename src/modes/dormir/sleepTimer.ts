// Temporizador de dormir puro (sem setInterval): a UI chama tick(now) e volumeAt(now).
// Dois tipos: por minutos (15/30/45/60/90) ou "ao fim de N faixas".
// Nos últimos fadeSec segundos o volume desce suavemente até 0; depois a música para.

export type TimerKind = 'minutes' | 'tracks';

export interface SleepTimerSettings {
  kind: TimerKind;
  /** Para kind 'minutes'. */
  minutes: number;
  /** Para kind 'tracks': parar ao fim de quantas faixas (1 = no fim desta). */
  tracks: number;
  /** Duração do fade final, em segundos. */
  fadeSec: number;
}

export const DEFAULT_TIMER: SleepTimerSettings = { kind: 'minutes', minutes: 30, tracks: 3, fadeSec: 90 };
export const MINUTE_CHOICES = [15, 30, 45, 60, 90];
export const TRACK_CHOICES = [1, 3, 5];
export const FADE_CHOICES = [30, 90, 180];

export interface SleepTimerState {
  running: boolean;
  settings: SleepTimerSettings;
  /** kind 'minutes': epoch ms em que acaba. */
  endsAt: number | null;
  /** kind 'tracks': faixas que ainda faltam acabar (inclui a atual). */
  tracksLeft: number;
  /** kind 'tracks': quando começou a faixa atual e quanto dura (para o fade da última). */
  trackStartedAt: number | null;
  trackDurationSec: number | null;
  ended: boolean;
}

const MIN = 60_000;

export function createTimer(settings: Partial<SleepTimerSettings> = {}): SleepTimerState {
  return {
    running: false, settings: { ...DEFAULT_TIMER, ...settings }, endsAt: null,
    tracksLeft: 0, trackStartedAt: null, trackDurationSec: null, ended: false,
  };
}

export function startTimer(s: SleepTimerState, now: number, track?: { durationSec: number }): SleepTimerState {
  const st = s.settings;
  return {
    ...s, running: true, ended: false,
    endsAt: st.kind === 'minutes' ? now + Math.round(st.minutes * MIN) : null,
    tracksLeft: st.kind === 'tracks' ? Math.max(1, Math.round(st.tracks)) : 0,
    trackStartedAt: track ? now : null,
    trackDurationSec: track?.durationSec ?? null,
  };
}

export function cancelTimer(s: SleepTimerState): SleepTimerState {
  return { ...s, running: false, ended: false, endsAt: null, tracksLeft: 0, trackStartedAt: null, trackDurationSec: null };
}

/** "+10 min" (ou +1 faixa no modo por faixas). Se o fade já começou, volta ao volume normal. */
export function extendTimer(s: SleepTimerState, now: number, minutes = 10): SleepTimerState {
  if (!s.running) return s;
  if (s.settings.kind === 'tracks') return { ...s, tracksLeft: s.tracksLeft + 1 };
  return { ...s, endsAt: Math.max(s.endsAt ?? now, now) + Math.round(minutes * MIN) };
}

/** A app avisa que começou outra faixa (a anterior acabou ou foi saltada). */
export function trackChanged(s: SleepTimerState, now: number, track: { durationSec: number } | null): SleepTimerState {
  if (!s.running || s.settings.kind !== 'tracks') {
    return { ...s, trackStartedAt: track ? now : null, trackDurationSec: track?.durationSec ?? null };
  }
  // A primeira faixa conhecida depois de começar não conta como "acabou uma".
  if (s.trackStartedAt === null) return { ...s, trackStartedAt: track ? now : null, trackDurationSec: track?.durationSec ?? null };
  const left = s.tracksLeft - 1;
  if (left <= 0 || !track) return { ...s, tracksLeft: 0, running: false, ended: true };
  return { ...s, tracksLeft: left, trackStartedAt: now, trackDurationSec: track.durationSec };
}

/** ms até parar (null se não dá para saber, ex.: modo por faixas sem duração). */
export function remainingMs(s: SleepTimerState, now: number): number | null {
  if (!s.running) return 0;
  if (s.settings.kind === 'minutes') return Math.max(0, (s.endsAt ?? now) - now);
  if (s.tracksLeft === 1 && s.trackStartedAt !== null && s.trackDurationSec) {
    return Math.max(0, s.trackStartedAt + s.trackDurationSec * 1000 - now);
  }
  return null;
}

/**
 * Multiplicador de volume 0..1. 1 até ao início do fade; depois desce com uma curva
 * em cosseno (soa mais natural que uma reta: desce devagar no início e no fim).
 */
export function volumeAt(s: SleepTimerState, now: number): number {
  if (s.ended) return 0;
  if (!s.running) return 1;
  const left = remainingMs(s, now);
  if (left === null) return 1;
  const fadeMs = Math.max(1, s.settings.fadeSec * 1000);
  if (left >= fadeMs) return 1;
  const x = left / fadeMs; // 1 -> 0
  return Math.max(0, Math.min(1, 0.5 - 0.5 * Math.cos(Math.PI * x)));
}

/** Avança o relógio. ended = true na chamada em que o temporizador acaba (modo minutos). */
export function tick(s: SleepTimerState, now: number): { state: SleepTimerState; ended: boolean } {
  if (!s.running || s.settings.kind !== 'minutes') return { state: s, ended: false };
  if (s.endsAt !== null && now >= s.endsAt) return { state: { ...s, running: false, ended: true }, ended: true };
  return { state: s, ended: false };
}

export function fadeProgress(s: SleepTimerState, now: number): number {
  return 1 - volumeAt(s, now);
}

export function formatRemaining(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
