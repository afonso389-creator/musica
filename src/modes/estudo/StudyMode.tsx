// Ecrã do modo de estudo: estilo, opções, Pomodoro. Toca através do host.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Track } from '../../recommender/types';
import type { ModeProps } from '../modeTypes';
import { loadStudyCandidates } from './loader';
import { PRESET_LIST } from './presets';
import {
  createPomodoro, formatRemaining, isPaused, pause, PHASE_LABEL, remainingMs, resume, skip, start, stop, tick,
  type Phase, type PomodoroSettings, type PomodoroState,
} from './pomodoro';
import { studyQueue } from './studyQueue';
import type { StudyOptions, StudyPresetId } from './types';
import './estudo.css';

export const LISTEN_CONTEXT = 'study';

interface Saved {
  preset: StudyPresetId;
  allowVocals: boolean;
  pomodoroOn: boolean;
  musicInBreaks: boolean;
  pomodoro: PomodoroSettings;
}

const KEY = 'modoEstudo.v1';
function load(): Saved {
  const base: Saved = { preset: 'misto', allowVocals: false, pomodoroOn: true, musicInBreaks: false, pomodoro: createPomodoro().settings };
  try { return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return base; }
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
  new Notification(phase === 'focus' ? 'De volta ao foco' : 'Hora da pausa', { body: PHASE_LABEL[phase], silent: true });
}

export function StudyMode({ host, active, setActive }: ModeProps) {
  const [cfg, setCfg] = useState<Saved>(load);
  const [pomo, setPomo] = useState<PomodoroState>(() => createPomodoro(cfg.pomodoro));
  const [now, setNow] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hostRef = useRef(host); hostRef.current = host;
  const cfgRef = useRef(cfg); cfgRef.current = cfg;
  const queued = useRef(new Set<string>());
  const page = useRef(0);
  const pool = useRef<Track[]>([]);
  const appending = useRef(false);

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(cfg)); }, [cfg]);

  const musicFor = (phase: Phase) => phase === 'focus' || cfgRef.current.musicInBreaks;

  /** Próximas faixas: usa o que já foi carregado; se faltar, pede outra página às fontes. */
  const nextBatch = useCallback(async (opts: StudyOptions, n: number) => {
    const h = hostRef.current;
    const pick = () => studyQueue({
      candidates: pool.current, history: h.history, recommender: h.recommender, limit: n, options: opts,
      excludeIds: queued.current, seedTrackIds: h.nowPlaying ? [h.nowPlaying.id] : undefined,
    });
    let picks = pick();
    for (let tries = 0; picks.length < n && tries < 2; tries++) {
      const more = await loadStudyCandidates(h, opts.preset ?? 'misto', page.current++);
      if (!more.length) break;
      const known = new Set(pool.current.map((t) => t.id));
      pool.current.push(...more.filter((t) => !known.has(t.id)));
      picks = pick();
    }
    const byId = new Map(pool.current.map((t) => [t.id, t]));
    const items = picks.flatMap((p) => { const track = byId.get(p.trackId); return track ? [{ track, reason: p.reason }] : []; });
    items.forEach((i) => queued.current.add(i.track.id));
    return items;
  }, []);

  // Pomodoro: 1 s chega; tick() recupera se o separador esteve suspenso.
  useEffect(() => {
    if (pomo.phase === 'idle') return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      setPomo((s) => {
        const { state, entered } = tick(s, t);
        const last = entered[entered.length - 1];
        if (last) {
          chime(); notify(last);
          if (musicFor(last)) hostRef.current.resume(); else hostRef.current.pause();
        }
        return state;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [pomo.phase]);

  // Fila infinita: quando faltam menos de 3, acrescenta mais.
  useEffect(() => {
    if (!active || host.remaining >= 3 || appending.current) return;
    appending.current = true;
    const c = cfgRef.current;
    nextBatch({ preset: c.preset, allowVocals: c.allowVocals }, 10)
      .then((items) => { if (items.length) hostRef.current.appendQueue(items, LISTEN_CONTEXT); })
      .catch(() => { /* tenta outra vez na próxima mudança */ })
      .finally(() => { appending.current = false; });
  }, [active, host.remaining, nextBatch]);

  const begin = async () => {
    setLoading(true); setError(null);
    queued.current = new Set(); page.current = 0; pool.current = [];
    try {
      const items = await nextBatch({ preset: cfg.preset, allowVocals: cfg.allowVocals }, 15);
      if (!items.length) {
        setError('Não encontrei músicas de estudo agora. Verifica a ligação ou experimenta outro estilo.');
        return;
      }
      host.playQueue(items, LISTEN_CONTEXT);
      setActive(true);
      if (cfg.pomodoroOn) {
        if (typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission();
        setPomo(start(createPomodoro(cfg.pomodoro), Date.now()));
      }
    } catch {
      setError('Não foi possível carregar músicas. Tenta outra vez.');
    } finally {
      setLoading(false);
    }
  };

  const end = () => { host.pause(); setActive(false); setPomo(stop); };

  // Se outro modo tomar conta da reprodução, pára o temporizador.
  useEffect(() => { if (!active) setPomo((s) => (s.phase === 'idle' ? s : stop(s))); }, [active]);

  const togglePause = () => {
    const t = Date.now();
    if (isPaused(pomo)) { setPomo(resume(pomo, t)); if (musicFor(pomo.phase)) host.resume(); }
    else { setPomo(pause(pomo, t)); host.pause(); }
  };
  const doSkip = () => {
    const s = skip(pomo, Date.now());
    setPomo(s);
    if (musicFor(s.phase)) host.resume(); else host.pause();
  };

  const left = remainingMs(pomo, now);
  const totalMin = pomo.phase === 'focus' ? pomo.settings.focusMin : pomo.phase === 'shortBreak' ? pomo.settings.shortBreakMin : pomo.settings.longBreakMin;
  const progress = pomo.phase === 'idle' ? 0 : Math.min(1, Math.max(0, 1 - left / (totalMin * 60_000)));
  const np = host.nowPlaying;

  return (
    <section className={`estudo estudo--${pomo.phase}`} aria-label="Modo de estudo">
      <header className="estudo-head">
        <h2>Estudo</h2>
        <p className="estudo-sub">Só música calma e sem voz, para te concentrares.</p>
      </header>

      <div className="estudo-presets" role="radiogroup" aria-label="Estilo">
        {PRESET_LIST.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={cfg.preset === p.id} disabled={active}
            className={`estudo-chip${cfg.preset === p.id ? ' is-on' : ''}`}
            onClick={() => setCfg({ ...cfg, preset: p.id })}>
            {p.label}
          </button>
        ))}
      </div>

      {pomo.phase !== 'idle' && (
        <div className="estudo-timer" role="timer" aria-live="polite">
          <svg viewBox="0 0 100 100" className="estudo-ring" aria-hidden>
            <circle cx="50" cy="50" r="45" className="estudo-ring-bg" />
            <circle cx="50" cy="50" r="45" className="estudo-ring-fg" pathLength={1} strokeDasharray={`${progress} 1`} />
          </svg>
          <div className="estudo-time">
            <strong>{formatRemaining(left)}</strong>
            <span>{PHASE_LABEL[pomo.phase]}{isPaused(pomo) ? ' · em pausa' : ''}</span>
            <small>Blocos feitos: {pomo.completedFocus}</small>
          </div>
        </div>
      )}

      {active && np && <p className="estudo-now">A tocar: <b>{np.title}</b> · {np.artist}</p>}
      {!host.fullLengthDeezer && !active && (
        <p className="estudo-hint">Sem Spotify Premium ligado, o modo de estudo usa só a Jamendo (faixas completas).</p>
      )}
      {error && <p className="estudo-error" role="alert">{error}</p>}

      <div className="estudo-actions">
        {!active ? (
          <button type="button" className="estudo-primary" onClick={begin} disabled={loading}>
            {loading ? 'A preparar…' : 'Começar a estudar'}
          </button>
        ) : (
          <>
            {pomo.phase !== 'idle' && <button type="button" onClick={togglePause}>{isPaused(pomo) ? 'Retomar' : 'Pausa'}</button>}
            {pomo.phase !== 'idle' && <button type="button" onClick={doSkip}>Saltar fase</button>}
            <button type="button" onClick={end}>Terminar</button>
          </>
        )}
      </div>

      <details className="estudo-opts">
        <summary>Opções</summary>
        <label><input type="checkbox" checked={cfg.allowVocals} disabled={active} onChange={(e) => setCfg({ ...cfg, allowVocals: e.target.checked })} /> Permitir músicas com voz suave</label>
        <label><input type="checkbox" checked={cfg.pomodoroOn} disabled={active} onChange={(e) => setCfg({ ...cfg, pomodoroOn: e.target.checked })} /> Temporizador Pomodoro</label>
        <label><input type="checkbox" checked={cfg.musicInBreaks} onChange={(e) => setCfg({ ...cfg, musicInBreaks: e.target.checked })} /> Continuar a música nas pausas</label>
        <div className="estudo-nums">
          {([['focusMin', 'Foco'], ['shortBreakMin', 'Pausa curta'], ['longBreakMin', 'Pausa longa']] as const).map(([k, label]) => (
            <label key={k}>{label} (min)
              <input type="number" min={1} max={120} value={cfg.pomodoro[k]} disabled={active}
                onChange={(e) => setCfg({ ...cfg, pomodoro: { ...cfg.pomodoro, [k]: Math.max(1, Math.min(120, Number(e.target.value) || 1)) } })} />
            </label>
          ))}
        </div>
      </details>
    </section>
  );
}
