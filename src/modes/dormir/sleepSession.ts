// Sessão de dormir: vive fora do React para o temporizador continuar mesmo que o utilizador
// mude de ecrã (o componente pode desmontar). Um setInterval de 1 s chama step(Date.now()).
import { gatherSleepCandidates, type SleepHostLike } from './sources';
import { LISTEN_CONTEXT, sleepQueue, type RecommenderLike } from './sleepQueue';
import {
  cancelTimer, createTimer, extendTimer, startTimer, tick, trackChanged, volumeAt,
  type SleepTimerSettings, type SleepTimerState,
} from './sleepTimer';
import type { SleepOptions, SleepTrack } from './types';

/** O mínimo do ModeHost de que a sessão precisa (estrutural). */
export interface SleepSessionHost<T extends SleepTrack, E> extends SleepHostLike<T> {
  recommender: RecommenderLike<T, E>;
  history: E[];
  playQueue(items: { track: T; reason?: string }[], listenContext: string): void;
  appendQueue(items: { track: T; reason?: string }[], listenContext: string): void;
  pause(): void;
  setVolumeMultiplier(m: number): void;
  nowPlaying: T | null;
  remaining: number;
}

export type SessionStatus = 'idle' | 'loading' | 'playing' | 'empty' | 'error';

export interface SessionSnapshot {
  status: SessionStatus;
  timer: SleepTimerState;
  volume: number;
  error?: string;
}

const QUEUE_SIZE = 20;

export class SleepSession<T extends SleepTrack, E> {
  private host: SleepSessionHost<T, E> | null = null;
  private snap: SessionSnapshot = { status: 'idle', timer: createTimer(), volume: 1 };
  private listeners = new Set<() => void>();
  private interval: ReturnType<typeof setInterval> | null = null;
  private candidates: T[] = [];
  private queued = new Set<string>();
  private options: SleepOptions = {};
  private lastTrackId: string | null = null;
  private appending = false;
  private onEnd: (() => void) | null = null;

  constructor(private readonly clock: () => number = Date.now, private readonly useInterval = true) {}

  /** Chamar em cada render: a app pode dar um objeto host novo de cada vez. */
  setHost(h: SleepSessionHost<T, E>) { this.host = h; }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = () => this.snap;
  private set(p: Partial<SessionSnapshot>) { this.snap = { ...this.snap, ...p }; this.listeners.forEach((l) => l()); }

  async start(options: SleepOptions, timer: SleepTimerSettings, onEnd?: () => void): Promise<boolean> {
    const host = this.host;
    if (!host) return false;
    this.stopInterval();
    this.options = options;
    this.onEnd = onEnd ?? null;
    this.set({ status: 'loading', error: undefined, timer: createTimer(timer) });
    try {
      this.candidates = await gatherSleepCandidates(host, options);
    } catch (e) {
      this.set({ status: 'error', error: 'Não consegui ir buscar música. Verifica a ligação.' });
      return false;
    }
    const picks = sleepQueue({ candidates: this.candidates, history: host.history, recommender: host.recommender, limit: QUEUE_SIZE, options });
    if (!picks.length) { this.set({ status: 'empty' }); return false; }
    this.queued = new Set(picks.map((p) => p.trackId));
    const h = this.host ?? host;
    h.setVolumeMultiplier(1);
    h.playQueue(picks.map((p) => ({ track: p.track, reason: p.reason })), LISTEN_CONTEXT);
    this.lastTrackId = picks[0].trackId;
    this.set({ status: 'playing', volume: 1, timer: startTimer(createTimer(timer), this.clock(), picks[0].track) });
    if (this.useInterval) this.interval = setInterval(() => this.step(), 1000);
    return true;
  }

  /** Um passo do relógio: fade, fim do temporizador, mudança de faixa, fila infinita. */
  step(now = this.clock()) {
    const host = this.host;
    if (!host || this.snap.status !== 'playing') return;
    let timer = this.snap.timer;

    const cur = host.nowPlaying;
    if ((cur?.id ?? null) !== this.lastTrackId) {
      this.lastTrackId = cur?.id ?? null;
      timer = trackChanged(timer, now, cur);
    }
    const t = tick(timer, now);
    timer = t.state;

    if (timer.ended) { this.finish(); return; }

    const v = volumeAt(timer, now);
    if (Math.abs(v - this.snap.volume) > 0.004 || (v === 0) !== (this.snap.volume === 0)) host.setVolumeMultiplier(v);
    this.set({ timer, volume: v });

    if (host.remaining < 3 && !this.appending) this.topUp();
  }

  private topUp() {
    const host = this.host;
    if (!host) return;
    this.appending = true;
    const seed = host.nowPlaying ? [host.nowPlaying.id] : undefined;
    const more = sleepQueue({
      candidates: this.candidates, history: host.history, recommender: host.recommender,
      limit: 10, options: this.options, excludeIds: this.queued, seedTrackIds: seed,
    });
    // Esgotou-se: volta a usar tudo (é música para dormir, repetir de madrugada não faz mal).
    const list = more.length ? more : sleepQueue({ candidates: this.candidates, history: host.history, recommender: host.recommender, limit: 10, options: this.options, excludeIds: seed });
    list.forEach((p) => this.queued.add(p.trackId));
    if (list.length) host.appendQueue(list.map((p) => ({ track: p.track, reason: p.reason })), LISTEN_CONTEXT);
    this.appending = false;
  }

  extend(minutes = 10) {
    if (this.snap.status !== 'playing') return;
    const timer = extendTimer(this.snap.timer, this.clock(), minutes);
    const v = volumeAt(timer, this.clock());
    this.host?.setVolumeMultiplier(v);
    this.set({ timer, volume: v });
  }

  /** Fim natural: pausa e repõe o volume (a pausa já está a 0, por isso não se ouve o salto). */
  private finish() {
    this.stopInterval();
    this.host?.pause();
    this.host?.setVolumeMultiplier(1);
    this.set({ status: 'idle', volume: 1, timer: cancelTimer(this.snap.timer) });
    this.onEnd?.();
  }

  /** O utilizador carregou em "Parar". */
  stop() {
    if (this.snap.status === 'idle') return;
    this.finish();
  }

  /** Desliga só o temporizador; a música continua com o volume normal. */
  cancelTimerOnly() {
    this.host?.setVolumeMultiplier(1);
    this.set({ volume: 1, timer: cancelTimer(this.snap.timer) });
  }

  private stopInterval() { if (this.interval) { clearInterval(this.interval); this.interval = null; } }
}
