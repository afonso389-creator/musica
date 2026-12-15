// Estado do modo de estudo que vive FORA do componente: Pomodoro, fila e reabastecimento
// continuam a funcionar quando o utilizador sai da página do modo.
import type { ModeHost, ModeTrack } from '../modeTypes';
import { loadStudyCandidates, type StudySource } from './loader';
import {
  createPomodoro, pause, resume, skip, start, stop, tick, isPaused,
  type Phase, type PomodoroSettings, type PomodoroState,
} from './pomodoro';
import { studyQueue } from './studyQueue';
import type { StudyOptions } from './types';

export const LISTEN_CONTEXT = 'study';

export type SessionStatus = 'idle' | 'loading' | 'playing' | 'empty' | 'error';

export interface SessionSnapshot {
  status: SessionStatus;
  pomodoro: PomodoroState;
  /** De onde vem a música: 'previews' = só excertos Deezer de 30 s (falta Jamendo e Spotify). */
  source: StudySource | null;
  musicInBreaks: boolean;
}

export interface StartConfig {
  options: StudyOptions;
  pomodoroOn: boolean;
  pomodoro: PomodoroSettings;
  musicInBreaks: boolean;
}

type Item = { track: ModeTrack; reason?: string };

export interface SessionEffects {
  chime?(): void;
  notify?(phase: Phase): void;
  now?(): number;
}

export class StudySession {
  private snap: SessionSnapshot = { status: 'idle', pomodoro: createPomodoro(), source: null, musicInBreaks: false };
  private listeners = new Set<() => void>();
  private host: ModeHost | null = null;
  private options: StudyOptions = {};
  private pool: ModeTrack[] = [];
  private queued = new Set<string>();
  private page = 0;
  private refilling: Promise<Item[]> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Última faixa a tocar que conhecemos (undefined = não sabemos). Vem do render, do refill ou de um host "vivo". */
  private lastNp: string | null | undefined;
  private npAtSetHost: string | null | undefined;

  constructor(private fx: SessionEffects = {}) {}

  // ---- para o React (useSyncExternalStore) ----
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = () => this.snap;
  private set(p: Partial<SessionSnapshot>) { this.snap = { ...this.snap, ...p }; this.listeners.forEach((l) => l()); }
  private now() { return this.fx.now ? this.fx.now() : Date.now(); }

  /** O host muda a cada render; guardamos sempre o mais recente. */
  setHost(host: ModeHost) {
    this.host = host;
    this.npAtSetHost = this.lastNp = host.nowPlaying?.id ?? null;
  }

  /** Atualiza lastNp se o host for um objeto "vivo" (nowPlaying mudou desde o último render). */
  private observe() {
    const cur = this.host?.nowPlaying?.id ?? null;
    if (this.host && cur !== this.npAtSetHost) { this.lastNp = cur; this.npAtSetHost = cur; }
  }

  /** A música que está a tocar é nossa? Na dúvida (nada a tocar / sem informação) assume que sim. */
  private ownsPlayback(): boolean {
    this.observe();
    return this.lastNp == null || this.queued.has(this.lastNp);
  }

  async start(host: ModeHost, cfg: StartConfig): Promise<boolean> {
    this.end(false);
    this.host = host;
    this.options = cfg.options;
    this.pool = []; this.queued = new Set(); this.page = 0;
    this.set({ status: 'loading', source: null, musicInBreaks: cfg.musicInBreaks });
    try {
      const items = await this.nextBatch(15);
      if (!items.length) { this.set({ status: 'empty' }); return false; }
      host.playQueue(items, LISTEN_CONTEXT);
      this.lastNp = items[0].track.id;
      this.npAtSetHost = host.nowPlaying?.id ?? null;
      // O host pede mais quando faltam < 3 faixas, mesmo com a página do modo fechada.
      host.setRefill((np) => { this.lastNp = np?.id ?? null; return this.refill(); });
      const p = createPomodoro(cfg.pomodoro);
      this.set({ status: 'playing', pomodoro: cfg.pomodoroOn ? start(p, this.now()) : p });
      this.ensureTimer();
      return true;
    } catch {
      this.set({ status: 'error' });
      return false;
    }
  }

  /** Termina. pauseMusic=false quando outro modo/reprodução já tomou conta (não lhe mexer). */
  end(pauseMusic = true) {
    if (pauseMusic && this.ownsPlayback()) this.host?.pause();
    // Só limpa o refill quando é o utilizador a terminar; se outro modo tomou conta, o refill já é dele.
    if (pauseMusic && this.snap.status !== 'idle') this.host?.setRefill(null);
    this.clearTimer();
    if (this.snap.status !== 'idle' || this.snap.pomodoro.phase !== 'idle') {
      this.set({ status: 'idle', pomodoro: stop(this.snap.pomodoro) });
    }
  }

  setMusicInBreaks(v: boolean) { this.set({ musicInBreaks: v }); }

  togglePause() {
    const p = this.snap.pomodoro;
    if (p.phase === 'idle') return;
    if (isPaused(p)) { this.set({ pomodoro: resume(p, this.now()) }); this.applyMusic(p.phase); }
    else { this.set({ pomodoro: pause(p, this.now()) }); if (this.ownsPlayback()) this.host?.pause(); }
  }

  skipPhase() {
    const s = skip(this.snap.pomodoro, this.now());
    this.set({ pomodoro: s });
    this.applyMusic(s.phase);
  }

  /** Próximas faixas para a fila infinita (registado no host com setRefill). Pedidos em paralelo partilham o resultado. */
  refill(): Promise<Item[]> {
    if (this.snap.status !== 'playing') return Promise.resolve([]);
    if (!this.refilling) {
      this.refilling = this.nextBatch(10).catch(() => [] as Item[]).finally(() => { this.refilling = null; });
    }
    return this.refilling;
  }

  /** Avança o relógio (chamado pelo intervalo; público para testes). */
  tick() {
    if (this.snap.status === 'playing' && !this.ownsPlayback()) {
      // Outra reprodução começou fora do modo: termina sem pausar a música dos outros.
      this.end(false);
      return;
    }
    const { state, entered } = tick(this.snap.pomodoro, this.now());
    if (state === this.snap.pomodoro) return;
    this.set({ pomodoro: state });
    const last = entered[entered.length - 1];
    if (last) { this.fx.chime?.(); this.fx.notify?.(last); this.applyMusic(last); }
  }

  private applyMusic(phase: Phase) {
    if (!this.host || !this.ownsPlayback()) return;
    if (phase === 'focus' || this.snap.musicInBreaks) this.host.resume(); else this.host.pause();
  }

  private ensureTimer() {
    if (this.timer || typeof setInterval === 'undefined') return;
    this.timer = setInterval(() => this.tick(), 1000);
    // Em Node (testes) não segura o processo; no browser não faz nada.
    (this.timer as unknown as { unref?: () => void }).unref?.();
  }

  private clearTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async nextBatch(n: number): Promise<Item[]> {
    const host = this.host;
    if (!host) return [];
    const opts = (): StudyOptions => ({ ...this.options, allowPreviews: this.snap.source === 'previews' });
    const pick = () => studyQueue({
      candidates: this.pool, history: host.history, recommender: host.recommender, limit: n, options: opts(),
      excludeIds: this.queued, seedTrackIds: this.lastNp ? [this.lastNp] : undefined,
    });
    let picks = pick();
    for (let tries = 0; picks.length < n && tries < 2; tries++) {
      const { tracks, source } = await loadStudyCandidates(host, this.options.preset ?? 'misto', this.page++);
      if (source && this.snap.source !== 'full') this.set({ source });
      if (!tracks.length) break;
      const known = new Set(this.pool.map((t) => t.id));
      this.pool.push(...tracks.filter((t) => !known.has(t.id)));
      picks = pick();
    }
    const byId = new Map(this.pool.map((t) => [t.id, t]));
    const items = picks.flatMap((p) => { const track = byId.get(p.trackId); return track ? [{ track, reason: p.reason }] : []; });
    items.forEach((i) => this.queued.add(i.track.id));
    return items;
  }
}

function chime() {
  try {
    const ctx = new AudioContext();
    [660, 880].forEach((f, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.25;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.15, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      o.start(t); o.stop(t + 0.65);
    });
    setTimeout(() => ctx.close(), 1500);
  } catch { /* sem áudio: ignora */ }
}

function notify(phase: Phase) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !document.hidden) return;
  new Notification(phase === 'focus' ? 'De volta ao foco' : 'Hora da pausa', { body: phase === 'focus' ? 'Foco' : 'Pausa', silent: true });
}

/** Sessão única da app (sobrevive à desmontagem do componente). */
export const studySession = new StudySession({ chime, notify });
