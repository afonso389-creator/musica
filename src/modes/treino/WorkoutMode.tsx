// Ecrã do modo de treino: escolher treino, ritmo, curva de energia, temporizador de intervalos.
// Toca através do host da app (playQueue/appendQueue). Botões grandes para usar a meio do exercício.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ModeProps } from '../modeTypes';
import type { Track } from '../../recommender/types';
import { PRESET_LIST, PRESETS } from './presets';
import { fetchWorkoutCandidates } from './sources';
import { workoutQueue } from './workoutQueue';
import {
  createIntervals, formatRemaining, INTERVAL_LABEL, isPaused, pause, remainingMs, resume, skip, start, stop, tick, totalMs,
  type IntervalPhase, type IntervalSettings, type IntervalState,
} from './intervals';
import type { EnergyCurve, WorkoutOptions, WorkoutPresetId } from './types';
import './treino.css';

export const LISTEN_CONTEXT = 'workout';
const QUEUE_SIZE = 25;

interface Saved {
  preset: WorkoutPresetId;
  useCadence: boolean;
  cadence: number;
  curve: EnergyCurve;
  avoidExplicit: boolean;
  intervalsOn: boolean;
  /** Volume da música no descanso (0..1). */
  restVolume: number;
  intervals: IntervalSettings;
}

const KEY = 'modoTreino.v1';
function load(): Saved {
  const base: Saved = {
    preset: 'misto', useCadence: false, cadence: 165, curve: 'piramide', avoidExplicit: false,
    intervalsOn: false, restVolume: 0.5, intervals: createIntervals().settings,
  };
  try { return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return base; }
}

const CURVES: { id: EnergyCurve; label: string }[] = [
  { id: 'piramide', label: 'Aquecer → pico → arrefecer' },
  { id: 'subida', label: 'Sempre a subir' },
  { id: 'constante', label: 'Sempre no máximo' },
];

const CADENCE_PRESETS: WorkoutPresetId[] = ['corrida', 'caminhada', 'ciclismo'];

function beep(high: boolean) {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = high ? 990 : 550; o.connect(g); g.connect(ctx.destination);
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.start(t); o.stop(t + 0.5);
    setTimeout(() => ctx.close(), 1000);
  } catch { /* sem áudio: ignora */ }
}

export function WorkoutMode({ host, active, setActive }: ModeProps) {
  const [cfg, setCfg] = useState<Saved>(load);
  const [iv, setIv] = useState<IntervalState>(() => createIntervals(cfg.intervals));
  const [now, setNow] = useState(() => Date.now());
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [boost, setBoost] = useState(0);
  const pool = useRef<Track[]>([]);
  const queued = useRef<Set<string>>(new Set());
  const round = useRef(0);
  const hostRef = useRef(host); hostRef.current = host;
  const cfgRef = useRef(cfg); cfgRef.current = cfg;

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(cfg)); }, [cfg]);

  const options = useCallback((c: Saved, extraBoost = 0): WorkoutOptions => ({
    preset: c.preset,
    cadence: c.useCadence && CADENCE_PRESETS.includes(c.preset) ? c.cadence : undefined,
    curve: c.curve,
    avoidExplicit: c.avoidExplicit,
    // Sem Spotify Premium a Deezer só dá 30 s: aceita-se se a Jamendo não chegar (ver begin()).
    allowPreviews: false,
    minScore: Math.min(0.85, 0.55 + extraBoost * 0.1),
  }), []);

  const build = useCallback((opts: WorkoutOptions, limit: number) => {
    const h = hostRef.current;
    return workoutQueue({
      candidates: pool.current, history: h.history, recommender: h.recommender,
      seedTrackIds: h.nowPlaying ? [h.nowPlaying.id] : undefined,
      excludeIds: queued.current, limit, options: opts,
    });
  }, []);

  const begin = async () => {
    setBusy(true); setMsg(null);
    try {
      const opts = options(cfg);
      pool.current = await fetchWorkoutCandidates(host, opts);
      queued.current = new Set(); round.current = 0; setBoost(0);
      let picks = build(opts, QUEUE_SIZE);
      if (picks.length < 8 && !host.fullLengthDeezer) {
        // Pouca música completa: completa com previews de 30 s em vez de não tocar nada.
        const withPrev = { ...opts, allowPreviews: true };
        pool.current = await fetchWorkoutCandidates(host, withPrev);
        picks = build(withPrev, QUEUE_SIZE);
        if (picks.length) setMsg('Algumas faixas são excertos de 30 s. Liga o Spotify Premium para as ouvir completas.');
      }
      if (!picks.length) { setMsg('Não encontrei música para este treino. Tenta outro tipo ou desliga a cadência.'); return; }
      picks.forEach((p) => queued.current.add(p.trackId));
      host.playQueue(picks.map((p) => ({ track: p.track as Track, reason: p.reason })), LISTEN_CONTEXT);
      setActive(true);
      setStartedAt(Date.now());
      if (cfg.intervalsOn && cfg.preset === 'hiit') setIv(start(createIntervals(cfg.intervals), Date.now()));
    } catch {
      setMsg('Não foi possível ir buscar música. Verifica a ligação.');
    } finally { setBusy(false); }
  };

  const end = () => {
    host.pause(); host.setVolumeMultiplier(1);
    setIv(stop); setStartedAt(null); setActive(false);
  };

  // "Mais energia": nova fila só com faixas mais fortes, sem aquecimento.
  const moreEnergy = () => {
    const b = Math.min(3, boost + 1);
    setBoost(b);
    const picks = build({ ...options(cfg, b), curve: 'constante' }, QUEUE_SIZE);
    if (!picks.length) { setMsg('Já estás no máximo de energia disponível.'); return; }
    picks.forEach((p) => queued.current.add(p.trackId));
    host.playQueue(picks.map((p) => ({ track: p.track as Track, reason: p.reason })), LISTEN_CONTEXT);
  };

  // Modo contínuo: quando faltam poucas faixas, acrescenta mais (no pico de energia).
  const refilling = useRef(false);
  useEffect(() => {
    if (!active || host.remaining >= 3 || refilling.current) return;
    refilling.current = true;
    (async () => {
      const opts = { ...options(cfgRef.current, boost), curve: 'constante' as const };
      let picks = build(opts, 15);
      if (picks.length < 5) {
        round.current += 1;
        const more = await fetchWorkoutCandidates(hostRef.current, opts, round.current);
        const ids = new Set(pool.current.map((t) => t.id));
        pool.current.push(...more.filter((t) => !ids.has(t.id)));
        picks = build(opts, 15);
      }
      picks.forEach((p) => queued.current.add(p.trackId));
      if (picks.length) hostRef.current.appendQueue(picks.map((p) => ({ track: p.track as Track, reason: p.reason })), LISTEN_CONTEXT);
    })().finally(() => { refilling.current = false; });
  }, [active, host.remaining, boost, build, options]);

  // Relógio (sessão + intervalos).
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      setIv((s) => {
        if (s.phase === 'idle' || s.phase === 'done') return s;
        const { state, entered } = tick(s, t);
        const last: IntervalPhase | undefined = entered[entered.length - 1];
        if (last) {
          beep(last === 'work');
          hostRef.current.setVolumeMultiplier(last === 'rest' ? cfgRef.current.restVolume : 1);
          if (last === 'done') { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); }
          else if (navigator.vibrate) navigator.vibrate(150);
        }
        return state;
      });
    }, 500);
    return () => clearInterval(id);
  }, [active]);

  const togglePause = () => {
    const t = Date.now();
    if (host.isPlaying) { host.pause(); setIv((s) => pause(s, t)); }
    else { host.resume(); setIv((s) => resume(s, t)); }
  };
  const skipPhase = () => {
    const s = skip(iv, Date.now());
    setIv(s);
    host.setVolumeMultiplier(s.phase === 'rest' ? cfg.restVolume : 1);
  };

  const preset = PRESETS[cfg.preset];
  const showCadence = CADENCE_PRESETS.includes(cfg.preset);
  const ivLeft = remainingMs(iv, now);
  const ivTotal = iv.phase === 'work' ? iv.settings.workSec : iv.phase === 'rest' ? iv.settings.restSec
    : iv.phase === 'warmup' ? iv.settings.warmupSec : iv.phase === 'cooldown' ? iv.settings.cooldownSec : 1;
  const ivProgress = iv.phase === 'idle' || iv.phase === 'done' ? 0 : 1 - ivLeft / (ivTotal * 1000);
  const set = (patch: Partial<Saved>) => setCfg({ ...cfg, ...patch });
  const setIvNum = (k: keyof IntervalSettings, v: number, min: number, max: number) =>
    set({ intervals: { ...cfg.intervals, [k]: Math.max(min, Math.min(max, Math.round(v) || min)) } });

  return (
    <section className={`treino treino--${iv.phase}${active ? ' is-active' : ''}`} aria-label="Modo de treino">
      <header className="treino-head">
        <h2>Treino</h2>
        <p className="treino-sub">Música enérgica, no ritmo do teu exercício.</p>
      </header>

      {!active && (
        <>
          <div className="treino-presets" role="radiogroup" aria-label="Tipo de treino">
            {PRESET_LIST.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={cfg.preset === p.id}
                className={`treino-card${cfg.preset === p.id ? ' is-on' : ''}`} onClick={() => set({ preset: p.id })}>
                <span className="treino-card-emoji" aria-hidden>{p.emoji}</span>
                <span className="treino-card-label">{p.label}</span>
                <small>{p.bpm[0]}–{p.bpm[1]} BPM</small>
              </button>
            ))}
          </div>

          {showCadence && (
            <div className="treino-cadence">
              <label className="treino-check">
                <input type="checkbox" checked={cfg.useCadence} onChange={(e) => set({ useCadence: e.target.checked })} />
                {cfg.preset === 'ciclismo' ? 'Acertar com a minha pedalada' : 'Acertar com os meus passos'}
              </label>
              {cfg.useCadence && (
                <label className="treino-range">
                  <span><b>{cfg.cadence}</b> {cfg.preset === 'ciclismo' ? 'rpm' : 'passos/min'}</span>
                  <input type="range" min={cfg.preset === 'ciclismo' ? 60 : 90} max={cfg.preset === 'ciclismo' ? 130 : 200}
                    value={cfg.cadence} onChange={(e) => set({ cadence: Number(e.target.value) })} />
                </label>
              )}
            </div>
          )}

          <div className="treino-curves" role="radiogroup" aria-label="Energia ao longo do treino">
            {CURVES.map((c) => (
              <button key={c.id} type="button" role="radio" aria-checked={cfg.curve === c.id}
                className={`treino-chip${cfg.curve === c.id ? ' is-on' : ''}`} onClick={() => set({ curve: c.id })}>{c.label}</button>
            ))}
          </div>

          {cfg.preset === 'hiit' && (
            <details className="treino-opts" open={cfg.intervalsOn}>
              <summary>
                <label className="treino-check" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" checked={cfg.intervalsOn} onChange={(e) => set({ intervalsOn: e.target.checked })} /> Temporizador de intervalos
                </label>
              </summary>
              <div className="treino-nums">
                <label>Esforço (s)<input type="number" min={5} max={600} value={cfg.intervals.workSec} onChange={(e) => setIvNum('workSec', Number(e.target.value), 5, 600)} /></label>
                <label>Descanso (s)<input type="number" min={0} max={600} value={cfg.intervals.restSec} onChange={(e) => setIvNum('restSec', Number(e.target.value), 0, 600)} /></label>
                <label>Rondas<input type="number" min={1} max={50} value={cfg.intervals.rounds} onChange={(e) => setIvNum('rounds', Number(e.target.value), 1, 50)} /></label>
                <label>Aquecer (min)<input type="number" min={0} max={30} value={cfg.intervals.warmupSec / 60} onChange={(e) => setIvNum('warmupSec', Number(e.target.value) * 60, 0, 1800)} /></label>
                <label>Arrefecer (min)<input type="number" min={0} max={30} value={cfg.intervals.cooldownSec / 60} onChange={(e) => setIvNum('cooldownSec', Number(e.target.value) * 60, 0, 1800)} /></label>
              </div>
              <label className="treino-range">
                <span>Volume da música no descanso: <b>{Math.round(cfg.restVolume * 100)}%</b></span>
                <input type="range" min={0} max={100} value={Math.round(cfg.restVolume * 100)} onChange={(e) => set({ restVolume: Number(e.target.value) / 100 })} />
              </label>
              <small>Total: {Math.round(totalMs(cfg.intervals) / 60000)} min</small>
            </details>
          )}

          <label className="treino-check">
            <input type="checkbox" checked={cfg.avoidExplicit} onChange={(e) => set({ avoidExplicit: e.target.checked })} /> Evitar letras explícitas
          </label>

          <button type="button" className="treino-go" onClick={begin} disabled={busy}>
            {busy ? 'A preparar…' : `Começar ${preset.label.toLowerCase()}`}
          </button>
        </>
      )}

      {active && (
        <>
          {iv.phase !== 'idle' && (
            <div className="treino-timer" role="timer" aria-live="polite">
              <svg viewBox="0 0 100 100" className="treino-ring" aria-hidden>
                <circle cx="50" cy="50" r="45" className="treino-ring-bg" />
                <circle cx="50" cy="50" r="45" className="treino-ring-fg" pathLength={1} strokeDasharray={`${ivProgress} 1`} />
              </svg>
              <div className="treino-time">
                <strong>{iv.phase === 'done' ? '✓' : formatRemaining(ivLeft)}</strong>
                <span>{INTERVAL_LABEL[iv.phase]}{isPaused(iv) ? ' · em pausa' : ''}</span>
                {(iv.phase === 'work' || iv.phase === 'rest') && <small>Ronda {iv.round} de {iv.settings.rounds}</small>}
              </div>
            </div>
          )}
          {iv.phase === 'idle' && startedAt && (
            <p className="treino-elapsed" aria-live="off"><strong>{formatRemaining(now - startedAt)}</strong><span>{preset.emoji} {preset.label}</span></p>
          )}
          {host.nowPlaying && (
            <p className="treino-now">A tocar: <b>{host.nowPlaying.title}</b> · {host.nowPlaying.artist}
              {host.nowPlaying.bpm ? <small> · {Math.round(host.nowPlaying.bpm)} BPM</small> : null}</p>
          )}
          <div className="treino-actions">
            <button type="button" className="treino-big" onClick={togglePause}>{host.isPlaying ? 'Pausa' : 'Retomar'}</button>
            <button type="button" className="treino-big treino-boost" onClick={moreEnergy}>Mais energia ⚡</button>
            {iv.phase !== 'idle' && iv.phase !== 'done' && <button type="button" className="treino-big" onClick={skipPhase}>Saltar fase</button>}
            <button type="button" className="treino-big treino-stop" onClick={end}>Terminar</button>
          </div>
        </>
      )}

      {msg && <p className="treino-msg" role="status">{msg}</p>}
    </section>
  );
}
