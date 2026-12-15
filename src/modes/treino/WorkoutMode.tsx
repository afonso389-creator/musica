// Ecrã do modo de treino: escolher treino, ritmo, curva de energia, temporizador de intervalos.
// Toca através do host da app (playQueue/appendQueue). Botões grandes para usar a meio do exercício.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ModeProps } from '../modeTypes';
import { PRESET_LIST, PRESETS } from './presets';
import { workoutSession, LISTEN_CONTEXT } from './workoutSession';
import { createIntervals, formatRemaining, INTERVAL_LABEL, isPaused, remainingMs, totalMs, type IntervalSettings } from './intervals';
import type { EnergyCurve, WorkoutOptions, WorkoutPresetId } from './types';
import './treino.css';

export { LISTEN_CONTEXT };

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

function optionsFrom(c: Saved): WorkoutOptions {
  return {
    preset: c.preset,
    cadence: c.useCadence && CADENCE_PRESETS.includes(c.preset) ? c.cadence : undefined,
    curve: c.curve,
    avoidExplicit: c.avoidExplicit,
    // Sem Spotify Premium a Deezer só dá 30 s: a sessão aceita-as se a Jamendo não chegar.
    allowPreviews: false,
  };
}

export function WorkoutMode({ host, active, setActive }: ModeProps) {
  const session = workoutSession;
  session.setHost(host);
  const snap = useSyncExternalStore((cb) => session.subscribe(cb), () => session.snapshot);
  const [cfg, setCfg] = useState<Saved>(load);
  const [now, setNow] = useState(() => Date.now());
  const iv = snap.iv;
  const running = snap.status === 'playing';

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(cfg)); }, [cfg]);

  // A app saiu do modo (o utilizador tocou outra coisa): pára o temporizador e repõe o volume, sem pausar.
  useEffect(() => { if (!active && session.active) session.deactivate(); }, [active, session]);

  // Só o relógio do ecrã; o temporizador e a fila vivem na sessão (continuam com o ecrã fechado).
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [running]);

  const begin = async () => {
    const ok = await session.start({
      options: optionsFrom(cfg),
      intervals: cfg.intervalsOn && cfg.preset === 'hiit' ? cfg.intervals : null,
      restVolume: cfg.restVolume,
    });
    if (ok) setActive(true);
  };
  const end = () => { session.stop(); setActive(false); };

  const preset = PRESETS[cfg.preset];
  const showCadence = CADENCE_PRESETS.includes(cfg.preset);
  const ivLeft = remainingMs(iv, Math.max(now, Date.now()));
  const ivTotal = iv.phase === 'work' ? iv.settings.workSec : iv.phase === 'rest' ? iv.settings.restSec
    : iv.phase === 'warmup' ? iv.settings.warmupSec : iv.phase === 'cooldown' ? iv.settings.cooldownSec : 1;
  const ivProgress = iv.phase === 'idle' || iv.phase === 'done' ? 0 : 1 - ivLeft / (ivTotal * 1000);
  const set = (patch: Partial<Saved>) => setCfg({ ...cfg, ...patch });
  const setIvNum = (k: keyof IntervalSettings, v: number, min: number, max: number) =>
    set({ intervals: { ...cfg.intervals, [k]: Math.max(min, Math.min(max, Math.round(v) || min)) } });

  return (
    <section className={`treino treino--${iv.phase}${running ? ' is-active' : ''}`} aria-label="Modo de treino">
      <header className="treino-head">
        <h2>Treino</h2>
        <p className="treino-sub">Música enérgica, no ritmo do teu exercício.</p>
      </header>

      {!running && (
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

          <button type="button" className="treino-go" onClick={begin} disabled={snap.status === 'loading'}>
            {snap.status === 'loading' ? 'A preparar…' : `Começar ${preset.label.toLowerCase()}`}
          </button>
        </>
      )}

      {running && (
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
          {iv.phase === 'idle' && snap.startedAt && (
            <p className="treino-elapsed" aria-live="off"><strong>{formatRemaining(Math.max(0, now - snap.startedAt))}</strong><span>{preset.emoji} {preset.label}</span></p>
          )}
          {host.nowPlaying && (
            <p className="treino-now">A tocar: <b>{host.nowPlaying.title}</b> · {host.nowPlaying.artist}
              {host.nowPlaying.bpm ? <small> · {Math.round(host.nowPlaying.bpm)} BPM</small> : null}</p>
          )}
          <div className="treino-actions">
            <button type="button" className="treino-big" onClick={() => session.togglePause()}>{host.isPlaying ? 'Pausa' : 'Retomar'}</button>
            <button type="button" className="treino-big treino-boost" onClick={() => session.moreEnergy()}>Mais energia ⚡</button>
            {iv.phase !== 'idle' && iv.phase !== 'done' && <button type="button" className="treino-big" onClick={() => session.skipPhase()}>Saltar fase</button>}
            <button type="button" className="treino-big treino-stop" onClick={end}>Terminar</button>
          </div>
        </>
      )}

      {snap.msg && <p className="treino-msg" role="status">{snap.msg}</p>}
    </section>
  );
}
