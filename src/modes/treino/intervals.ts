// Temporizador de intervalos (HIIT/Tabata) puro, sem setInterval: a UI chama tick(now).

export type IntervalPhase = 'idle' | 'warmup' | 'work' | 'rest' | 'cooldown' | 'done';

export interface IntervalSettings {
  warmupSec: number;
  workSec: number;
  restSec: number;
  rounds: number;
  cooldownSec: number;
}

export const DEFAULT_INTERVALS: IntervalSettings = { warmupSec: 180, workSec: 40, restSec: 20, rounds: 8, cooldownSec: 120 };

export const INTERVAL_LABEL: Record<IntervalPhase, string> = {
  idle: 'Pronto', warmup: 'Aquecimento', work: 'Força!', rest: 'Descanso', cooldown: 'Arrefecimento', done: 'Treino feito',
};

export interface IntervalState {
  phase: IntervalPhase;
  /** Ronda atual (1..rounds) durante work/rest; 0 antes. */
  round: number;
  endsAt: number | null;
  pausedRemainingMs: number | null;
  settings: IntervalSettings;
}

export function createIntervals(settings: Partial<IntervalSettings> = {}): IntervalState {
  return { phase: 'idle', round: 0, endsAt: null, pausedRemainingMs: null, settings: { ...DEFAULT_INTERVALS, ...settings } };
}

function durationMs(s: IntervalSettings, phase: IntervalPhase): number {
  const sec = phase === 'warmup' ? s.warmupSec : phase === 'work' ? s.workSec : phase === 'rest' ? s.restSec : phase === 'cooldown' ? s.cooldownSec : 0;
  return Math.max(0, sec) * 1000;
}

/** Fase seguinte (fases com duração 0 são saltadas). */
function next(s: IntervalState): { phase: IntervalPhase; round: number } {
  const { rounds } = s.settings;
  let phase = s.phase;
  let round = s.round;
  for (;;) {
    if (phase === 'idle') phase = 'warmup';
    else if (phase === 'warmup') { phase = 'work'; round = 1; }
    else if (phase === 'work') phase = round >= rounds ? 'cooldown' : 'rest';
    else if (phase === 'rest') { phase = 'work'; round += 1; }
    else if (phase === 'cooldown') phase = 'done';
    else return { phase: 'done', round };
    if (phase === 'done' || durationMs(s.settings, phase) > 0) return { phase, round };
  }
}

function enter(s: IntervalState, n: { phase: IntervalPhase; round: number }, at: number): IntervalState {
  return { ...s, ...n, endsAt: n.phase === 'done' ? null : at + durationMs(s.settings, n.phase), pausedRemainingMs: null };
}

export function start(s: IntervalState, now: number): IntervalState {
  return enter({ ...s, phase: 'idle', round: 0 }, next({ ...s, phase: 'idle', round: 0 }), now);
}

export function stop(s: IntervalState): IntervalState {
  return { ...s, phase: 'idle', round: 0, endsAt: null, pausedRemainingMs: null };
}

export function pause(s: IntervalState, now: number): IntervalState {
  if (s.endsAt === null) return s;
  return { ...s, endsAt: null, pausedRemainingMs: Math.max(0, s.endsAt - now) };
}

export function resume(s: IntervalState, now: number): IntervalState {
  if (s.pausedRemainingMs === null) return s;
  return { ...s, endsAt: now + s.pausedRemainingMs, pausedRemainingMs: null };
}

export const isPaused = (s: IntervalState) => s.pausedRemainingMs !== null;

export function remainingMs(s: IntervalState, now: number): number {
  if (s.pausedRemainingMs !== null) return s.pausedRemainingMs;
  if (s.endsAt === null) return 0;
  return Math.max(0, s.endsAt - now);
}

/** Avança as fases que já acabaram (recupera se o separador esteve suspenso). */
export function tick(s: IntervalState, now: number): { state: IntervalState; entered: IntervalPhase[] } {
  const entered: IntervalPhase[] = [];
  let st = s;
  while (st.endsAt !== null && now >= st.endsAt) {
    st = enter(st, next(st), st.endsAt);
    entered.push(st.phase);
  }
  return { state: st, entered };
}

/** Salta para a fase seguinte já. */
export function skip(s: IntervalState, now: number): IntervalState {
  if (s.phase === 'idle' || s.phase === 'done') return s;
  return enter(s, next(s), now);
}

/** Duração total do treino em ms. */
export function totalMs(st: IntervalSettings): number {
  return (st.warmupSec + st.rounds * st.workSec + Math.max(0, st.rounds - 1) * st.restSec + st.cooldownSec) * 1000;
}

export function formatRemaining(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
