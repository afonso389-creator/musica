// Temporizador Pomodoro puro (sem setInterval): a UI chama tick(now) quando quiser.

export type Phase = 'idle' | 'focus' | 'shortBreak' | 'longBreak';

export interface PomodoroSettings {
  focusMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  /** Ao fim de quantos blocos de foco vem a pausa longa. */
  cyclesBeforeLong: number;
}

export const DEFAULT_POMODORO: PomodoroSettings = { focusMin: 25, shortBreakMin: 5, longBreakMin: 15, cyclesBeforeLong: 4 };

export interface PomodoroState {
  phase: Phase;
  /** epoch ms em que a fase acaba (null se parado ou em pausa). */
  endsAt: number | null;
  /** ms que faltavam quando se carregou em pausa. */
  pausedRemainingMs: number | null;
  /** Blocos de foco concluídos nesta sessão. */
  completedFocus: number;
  settings: PomodoroSettings;
}

const minutes = (m: number) => Math.round(m * 60_000);

export function createPomodoro(settings: Partial<PomodoroSettings> = {}): PomodoroState {
  return { phase: 'idle', endsAt: null, pausedRemainingMs: null, completedFocus: 0, settings: { ...DEFAULT_POMODORO, ...settings } };
}

function durationOf(s: PomodoroState, phase: Phase): number {
  if (phase === 'focus') return minutes(s.settings.focusMin);
  if (phase === 'shortBreak') return minutes(s.settings.shortBreakMin);
  if (phase === 'longBreak') return minutes(s.settings.longBreakMin);
  return 0;
}

export function start(s: PomodoroState, now: number): PomodoroState {
  return { ...s, phase: 'focus', endsAt: now + durationOf(s, 'focus'), pausedRemainingMs: null };
}

export function stop(s: PomodoroState): PomodoroState {
  return { ...s, phase: 'idle', endsAt: null, pausedRemainingMs: null, completedFocus: 0 };
}

export function pause(s: PomodoroState, now: number): PomodoroState {
  if (s.endsAt === null) return s;
  return { ...s, endsAt: null, pausedRemainingMs: Math.max(0, s.endsAt - now) };
}

export function resume(s: PomodoroState, now: number): PomodoroState {
  if (s.pausedRemainingMs === null) return s;
  return { ...s, endsAt: now + s.pausedRemainingMs, pausedRemainingMs: null };
}

export const isPaused = (s: PomodoroState) => s.phase !== 'idle' && s.pausedRemainingMs !== null;

export function remainingMs(s: PomodoroState, now: number): number {
  if (s.pausedRemainingMs !== null) return s.pausedRemainingMs;
  return s.endsAt === null ? 0 : Math.max(0, s.endsAt - now);
}

function nextPhase(s: PomodoroState): { phase: Phase; completedFocus: number } {
  if (s.phase === 'focus') {
    const done = s.completedFocus + 1;
    return { phase: done % s.settings.cyclesBeforeLong === 0 ? 'longBreak' : 'shortBreak', completedFocus: done };
  }
  return { phase: 'focus', completedFocus: s.completedFocus };
}

/** Passa à fase seguinte já (botão "Saltar"). */
export function skip(s: PomodoroState, now: number): PomodoroState {
  if (s.phase === 'idle') return s;
  const n = nextPhase(s);
  return { ...s, ...n, endsAt: now + durationOf(s, n.phase), pausedRemainingMs: null };
}

/**
 * Avança o relógio. Devolve o novo estado e a lista de fases em que se entrou
 * (normalmente vazia; mais de uma se o separador esteve suspenso muito tempo).
 */
export function tick(s: PomodoroState, now: number): { state: PomodoroState; entered: Phase[] } {
  const entered: Phase[] = [];
  let cur = s;
  while (cur.endsAt !== null && now >= cur.endsAt && entered.length < 16) {
    const n = nextPhase(cur);
    cur = { ...cur, ...n, endsAt: cur.endsAt + durationOf(cur, n.phase) };
    entered.push(n.phase);
  }
  return { state: cur, entered };
}

export function formatRemaining(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export const PHASE_LABEL: Record<Phase, string> = {
  idle: 'Pronto para estudar', focus: 'Foco', shortBreak: 'Pausa curta', longBreak: 'Pausa longa',
};
