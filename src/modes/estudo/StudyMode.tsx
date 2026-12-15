// Ecrã do modo de estudo. O estado (Pomodoro, fila) vive em studySession, fora do componente,
// por isso sair da página não perde o temporizador nem pára a fila.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ModeProps } from '../modeTypes';
import { PRESET_LIST } from './presets';
import { createPomodoro, formatRemaining, isPaused, PHASE_LABEL, remainingMs, type PomodoroSettings } from './pomodoro';
import { studySession } from './studySession';
import type { StudyPresetId } from './types';
import './estudo.css';

export { LISTEN_CONTEXT } from './studySession';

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

export function StudyMode({ host, active, setActive }: ModeProps) {
  const [cfg, setCfg] = useState<Saved>(load);
  const snap = useSyncExternalStore(studySession.subscribe, studySession.getSnapshot);
  const [now, setNow] = useState(() => Date.now());

  studySession.setHost(host);
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(cfg)); }, [cfg]);

  // Só para redesenhar o relógio; o tempo conta na sessão mesmo sem a página aberta.
  const running = snap.pomodoro.phase !== 'idle' && !isPaused(snap.pomodoro);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  // Outro modo ficou ativo: a sessão termina sem pausar a música dele.
  useEffect(() => { if (!active && snap.status === 'playing') studySession.end(false); }, [active, snap.status]);
  // A sessão terminou sozinha (outra reprodução começou): avisa a app.
  useEffect(() => { if (active && snap.status === 'idle') setActive(false); }, [active, snap.status, setActive]);

  const begin = async () => {
    if (cfg.pomodoroOn && typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission();
    const ok = await studySession.start(host, {
      options: { preset: cfg.preset, allowVocals: cfg.allowVocals },
      pomodoroOn: cfg.pomodoroOn, pomodoro: cfg.pomodoro, musicInBreaks: cfg.musicInBreaks,
    });
    if (ok) setActive(true);
  };
  const end = () => { studySession.end(true); setActive(false); };

  const pomo = snap.pomodoro;
  const left = remainingMs(pomo, now);
  const totalMin = pomo.phase === 'focus' ? pomo.settings.focusMin : pomo.phase === 'shortBreak' ? pomo.settings.shortBreakMin : pomo.settings.longBreakMin;
  const progress = pomo.phase === 'idle' ? 0 : Math.min(1, Math.max(0, 1 - left / (totalMin * 60_000)));
  const playing = active && snap.status === 'playing';
  const np = host.nowPlaying;

  return (
    <section className={`estudo estudo--${pomo.phase}`} aria-label="Modo de estudo">
      <header className="estudo-head">
        <h2>Estudo</h2>
        <p className="estudo-sub">Só música calma e sem voz, para te concentrares.</p>
      </header>

      <div className="estudo-presets" role="radiogroup" aria-label="Estilo">
        {PRESET_LIST.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={cfg.preset === p.id} disabled={playing}
            className={`estudo-chip${cfg.preset === p.id ? ' is-on' : ''}`}
            onClick={() => setCfg({ ...cfg, preset: p.id })}>
            {p.label}
          </button>
        ))}
      </div>

      {playing && pomo.phase !== 'idle' && (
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

      {playing && np && <p className="estudo-now">A tocar: <b>{np.title}</b> · {np.artist}</p>}

      {playing && snap.source === 'previews' && (
        <p className="estudo-hint">
          A tocar excertos de 30 s, porque falta a Jamendo ou o Spotify Premium. Para músicas completas, configura-os nas <a href="#definicoes">Definições</a>.
        </p>
      )}
      {snap.status === 'empty' && (
        <p className="estudo-error" role="alert">
          Não encontrei músicas de estudo. Experimenta outro estilo, ou junta o Client ID da Jamendo ou o Spotify Premium nas <a href="#definicoes">Definições</a>.
        </p>
      )}
      {snap.status === 'error' && <p className="estudo-error" role="alert">Não foi possível carregar músicas. Verifica a ligação e tenta outra vez.</p>}

      <div className="estudo-actions">
        {!playing ? (
          <button type="button" className="estudo-primary" onClick={begin} disabled={snap.status === 'loading'}>
            {snap.status === 'loading' ? 'A preparar…' : 'Começar a estudar'}
          </button>
        ) : (
          <>
            {pomo.phase !== 'idle' && <button type="button" onClick={() => studySession.togglePause()}>{isPaused(pomo) ? 'Retomar' : 'Pausa'}</button>}
            {pomo.phase !== 'idle' && <button type="button" onClick={() => studySession.skipPhase()}>Saltar fase</button>}
            <button type="button" onClick={end}>Terminar</button>
          </>
        )}
      </div>

      <details className="estudo-opts">
        <summary>Opções</summary>
        <label><input type="checkbox" checked={cfg.allowVocals} disabled={playing} onChange={(e) => setCfg({ ...cfg, allowVocals: e.target.checked })} /> Permitir músicas com voz suave</label>
        <label><input type="checkbox" checked={cfg.pomodoroOn} disabled={playing} onChange={(e) => setCfg({ ...cfg, pomodoroOn: e.target.checked })} /> Temporizador Pomodoro</label>
        <label><input type="checkbox" checked={cfg.musicInBreaks}
          onChange={(e) => { setCfg({ ...cfg, musicInBreaks: e.target.checked }); studySession.setMusicInBreaks(e.target.checked); }} /> Continuar a música nas pausas</label>
        <div className="estudo-nums">
          {([['focusMin', 'Foco'], ['shortBreakMin', 'Pausa curta'], ['longBreakMin', 'Pausa longa']] as const).map(([k, label]) => (
            <label key={k}>{label} (min)
              <input type="number" min={1} max={120} value={cfg.pomodoro[k]} disabled={playing}
                onChange={(e) => setCfg({ ...cfg, pomodoro: { ...cfg.pomodoro, [k]: Math.max(1, Math.min(120, Number(e.target.value) || 1)) } })} />
            </label>
          ))}
        </div>
      </details>
    </section>
  );
}
