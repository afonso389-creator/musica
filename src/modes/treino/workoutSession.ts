// Sessão de treino fora do componente: sobrevive a sair da página do modo.
// Guarda a fila, o temporizador de intervalos, o "Mais energia" e reabastece a fila.
// O componente só a mostra e lhe passa o host em cada render (setHost).
import type { ModeHost, ModeTrack } from '../modeTypes';
import { fetchWorkoutCandidates } from './sources';
import { workoutQueue } from './workoutQueue';
import * as IV from './intervals';
import type { WorkoutOptions } from './types';

export const LISTEN_CONTEXT = 'workout';
const QUEUE_SIZE = 25;
const REFILL_SIZE = 15;

export type WorkoutSessionHost = Pick<ModeHost,
  'recommender' | 'history' | 'catalog' | 'fullLengthDeezer' | 'jamendo' | 'deezerSearch' | 'deezerPlaylists' | 'deezerChart' |
  'playQueue' | 'appendQueue' | 'pause' | 'resume' | 'setVolumeMultiplier' | 'nowPlaying' | 'isPlaying' | 'remaining'>
  & Partial<Pick<ModeHost, 'setRefill'>>;

export interface WorkoutStartConfig {
  options: WorkoutOptions;
  /** Liga o temporizador de intervalos (HIIT). */
  intervals?: Partial<IV.IntervalSettings> | null;
  /** Volume da música no descanso (0..1). */
  restVolume?: number;
}

export interface WorkoutSnapshot {
  status: 'idle' | 'loading' | 'playing';
  startedAt: number | null;
  iv: IV.IntervalState;
  boost: number;
  msg: string | null;
}

type Beep = (phase: IV.IntervalPhase) => void;

export class WorkoutSession {
  private host: WorkoutSessionHost | null = null;
  private listeners = new Set<() => void>();
  private pool: ModeTrack[] = [];
  private queued = new Set<string>();
  private round = 0;
  private options: WorkoutOptions = {};
  private restVolume = 0.5;
  private volumeLowered = false;
  private refilling = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private snap: WorkoutSnapshot = { status: 'idle', startedAt: null, iv: IV.createIntervals(), boost: 0, msg: null };

  constructor(private onPhase: Beep = () => {}, private clock: () => number = Date.now) {}

  /** Chamar em cada render (e o host da app pode chamar também): o objeto host pode ser novo de cada vez. */
  setHost(h: WorkoutSessionHost) { this.host = h; }
  get snapshot(): WorkoutSnapshot { return this.snap; }
  get active() { return this.snap.status === 'playing'; }
  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private set(patch: Partial<WorkoutSnapshot>) { this.snap = { ...this.snap, ...patch }; this.listeners.forEach((l) => l()); }

  private build(opts: WorkoutOptions, limit: number) {
    const h = this.host!;
    return workoutQueue({
      candidates: this.pool, history: h.history, recommender: h.recommender,
      seedTrackIds: h.nowPlaying ? [h.nowPlaying.id] : undefined,
      excludeIds: this.queued, limit, options: opts,
    });
  }

  private optsWithBoost(boost = this.snap.boost): WorkoutOptions {
    return { ...this.options, minScore: Math.min(0.85, (this.options.minScore ?? 0.55) + boost * 0.1) };
  }

  /** Vai buscar música, toca a fila e arranca o temporizador. Devolve false se não houver música. */
  async start(cfg: WorkoutStartConfig): Promise<boolean> {
    const host = this.host;
    if (!host) return false;
    this.set({ status: 'loading', msg: null, boost: 0 });
    this.options = { ...cfg.options };
    this.restVolume = cfg.restVolume ?? 0.5;
    this.queued = new Set(); this.round = 0;
    try {
      this.pool = await fetchWorkoutCandidates(host, this.options);
      let picks = this.build(this.options, QUEUE_SIZE);
      let msg: string | null = null;
      if (picks.length < 8 && !host.fullLengthDeezer && !this.options.allowPreviews) {
        // Pouca música completa: completa com previews de 30 s em vez de não tocar nada.
        this.options = { ...this.options, allowPreviews: true };
        this.pool = await fetchWorkoutCandidates(host, this.options);
        picks = this.build(this.options, QUEUE_SIZE);
        if (picks.length) msg = 'Algumas faixas são excertos de 30 s. Liga o Spotify Premium para as ouvir completas.';
      }
      if (!picks.length) {
        this.set({ status: 'idle', msg: 'Não encontrei música para este treino. Tenta outro tipo ou desliga a cadência.' });
        return false;
      }
      picks.forEach((p) => this.queued.add(p.trackId));
      const h = this.host ?? host;
      h.setVolumeMultiplier(1); this.volumeLowered = false;
      h.playQueue(picks.map((p) => ({ track: p.track, reason: p.reason })), LISTEN_CONTEXT);
      // O host chama isto quando faltam < 3 faixas, mesmo com o ecrã do modo fechado.
      h.setRefill?.(this.refillFn);
      const now = this.clock();
      const iv = cfg.intervals ? IV.start(IV.createIntervals(cfg.intervals), now) : IV.createIntervals();
      this.set({ status: 'playing', startedAt: now, iv, msg });
      this.startTimer();
      return true;
    } catch {
      this.set({ status: 'idle', msg: 'Não foi possível ir buscar música. Verifica a ligação.' });
      return false;
    }
  }

  private startTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 500);
  }

  /** Avança o temporizador, ajusta o volume e reabastece a fila. Público para testes. */
  tick() {
    if (this.snap.status !== 'playing') return;
    const iv = this.snap.iv;
    if (iv.phase !== 'idle' && iv.phase !== 'done') {
      const { state, entered } = IV.tick(iv, this.clock());
      if (entered.length) {
        this.applyVolume(state.phase);
        this.onPhase(entered[entered.length - 1]);
        this.set({ iv: state });
      }
    }
    // Hosts antigos sem setRefill: reabastece a sessão (enquanto o temporizador corre).
    const h = this.host;
    if (h && !h.setRefill && h.remaining < 3) void this.refill().then((items) => { if (items.length) h.appendQueue(items, LISTEN_CONTEXT); });
  }

  private applyVolume(phase: IV.IntervalPhase) {
    const low = phase === 'rest';
    if (low === this.volumeLowered) return;
    this.volumeLowered = low;
    this.host?.setVolumeMultiplier(low ? this.restVolume : 1);
  }

  /** A função registada no host (host.setRefill). Não depende do componente React. */
  readonly refillFn = (_nowPlaying?: ModeTrack | null) => this.refill();

  /**
   * Devolve mais faixas no pico de energia (fila contínua); quem chama acrescenta-as à fila.
   * Só corre uma de cada vez e não repete faixas já enviadas.
   */
  async refill(): Promise<{ track: ModeTrack; reason?: string }[]> {
    const host = this.host;
    if (!host || this.snap.status !== 'playing' || this.refilling) return [];
    this.refilling = true;
    try {
      const opts: WorkoutOptions = { ...this.optsWithBoost(), curve: 'constante' };
      let picks = this.build(opts, REFILL_SIZE);
      if (picks.length < 5) {
        this.round += 1;
        const more = await fetchWorkoutCandidates(host, opts, this.round).catch(() => [] as ModeTrack[]);
        const ids = new Set(this.pool.map((t) => t.id));
        this.pool.push(...more.filter((t) => !ids.has(t.id)));
        picks = this.build(opts, REFILL_SIZE);
      }
      if (this.snap.status !== 'playing') return [];
      picks.forEach((p) => this.queued.add(p.trackId));
      return picks.map((p) => ({ track: p.track, reason: p.reason }));
    } finally { this.refilling = false; }
  }

  /** "Mais energia": nova fila só com faixas mais fortes, sem aquecimento. */
  moreEnergy() {
    if (!this.host || this.snap.status !== 'playing') return;
    const boost = Math.min(3, this.snap.boost + 1);
    const picks = this.build({ ...this.optsWithBoost(boost), curve: 'constante' }, QUEUE_SIZE);
    if (!picks.length) { this.set({ boost, msg: 'Já estás no máximo de energia disponível.' }); return; }
    picks.forEach((p) => this.queued.add(p.trackId));
    this.host.playQueue(picks.map((p) => ({ track: p.track, reason: p.reason })), LISTEN_CONTEXT);
    this.set({ boost, msg: null });
  }

  togglePause() {
    const h = this.host;
    if (!h || this.snap.status !== 'playing') return;
    const now = this.clock();
    if (h.isPlaying) { h.pause(); this.set({ iv: IV.pause(this.snap.iv, now) }); }
    else { h.resume(); this.set({ iv: IV.resume(this.snap.iv, now) }); }
  }

  skipPhase() {
    const iv = IV.skip(this.snap.iv, this.clock());
    this.applyVolume(iv.phase);
    this.set({ iv });
  }

  /** Terminar pelo botão: pausa a música e repõe o volume. */
  stop() { this.end(true); }

  /**
   * A app deixou de estar no modo de treino (o utilizador tocou outra coisa): pára o temporizador e
   * repõe o volume, sem pausar a música que o utilizador escolheu.
   */
  deactivate() { this.end(false); }

  private end(pause: boolean) {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    const wasActive = this.snap.status !== 'idle';
    if (this.host && wasActive) {
      if (pause) this.host.pause();
      this.host.setVolumeMultiplier(1);
      this.host.setRefill?.(null);
    }
    this.volumeLowered = false;
    this.set({ status: 'idle', startedAt: null, iv: IV.stop(this.snap.iv), boost: 0 });
  }

  clearMsg() { if (this.snap.msg) this.set({ msg: null }); }
}

function beep(phase: IV.IntervalPhase) {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = phase === 'work' ? 990 : 550; o.connect(g); g.connect(ctx.destination);
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.start(t); o.stop(t + 0.5);
    setTimeout(() => ctx.close(), 1000);
  } catch { /* sem áudio: ignora */ }
  try { navigator.vibrate?.(phase === 'done' ? [200, 100, 200] : 150); } catch { /* ignora */ }
}

/** A sessão única da app (o componente e o host usam esta). */
export const workoutSession = new WorkoutSession(beep);
