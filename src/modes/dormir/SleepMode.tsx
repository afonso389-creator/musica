// Ecrã do modo dormir: escolher estilo e temporizador; durante a sessão, ecrã escuro com contagem.
// A sessão (temporizador + fade) vive em sleepSession.ts, por isso continua se o ecrã desmontar.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ModeProps } from '../modeTypes';
import type { ListenEvent, Track } from '../../recommender/types';
import { PRESET_LIST } from './presets';
import { SleepSession } from './sleepSession';
import { FADE_CHOICES, MINUTE_CHOICES, TRACK_CHOICES, DEFAULT_TIMER, formatRemaining, remainingMs, type SleepTimerSettings } from './sleepTimer';
import type { SleepPresetId } from './types';
import './dormir.css';

// Uma sessão por app (singleton): sobrevive a mudanças de ecrã.
export const session = new SleepSession<Track, ListenEvent>();

interface Saved { preset: SleepPresetId; allowVocals: boolean; timer: SleepTimerSettings }
const KEY = 'modoDormir.v1';
function load(): Saved {
  const base: Saved = { preset: 'misto', allowVocals: false, timer: DEFAULT_TIMER };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { ...base, ...s, timer: { ...DEFAULT_TIMER, ...(s.timer ?? {}) } };
  } catch { return base; }
}

const fadeLabel = (s: number) => (s < 60 ? `${s} s` : `${s / 60} min`);

export function SleepMode({ host, active, setActive }: ModeProps) {
  session.setHost(host);
  const snap = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [cfg, setCfg] = useState<Saved>(load);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* sem espaço */ } }, [cfg]);
  // Relógio só para desenhar (a sessão tem o seu próprio).
  useEffect(() => {
    if (snap.status !== 'playing') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [snap.status]);
  // Se outro modo tomou conta da reprodução, a sessão de dormir termina sem pausar nada.
  // (A sessão também deteta isto sozinha, mesmo com o ecrã fechado: vê uma faixa que não é dela a tocar.)
  useEffect(() => { if (!active && snap.status === 'playing') session.abandon(); }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  const setTimer = (p: Partial<SleepTimerSettings>) => setCfg((c) => ({ ...c, timer: { ...c.timer, ...p } }));

  const begin = async () => {
    const ok = await session.start({ preset: cfg.preset, allowVocals: cfg.allowVocals }, cfg.timer, () => setActive(false));
    if (ok) setActive(true);
  };

  const playing = snap.status === 'playing';
  const t = snap.timer;
  const left = remainingMs(t, now);
  const fading = playing && t.running && snap.volume < 1;

  if (playing) {
    return (
      <section className="dormir dormir--night" aria-label="Modo dormir">
        <div className="dormir-moon" aria-hidden="true" style={{ opacity: 0.35 + 0.65 * snap.volume }} />
        <div className="dormir-clock" aria-live="polite">
          {!t.running ? <strong>Sem temporizador</strong>
            : left !== null ? <strong>{formatRemaining(left)}</strong>
            : <strong>{t.tracksLeft === 1 ? 'Última faixa' : `Mais ${t.tracksLeft} faixas`}</strong>}
          <small>{fading ? 'A baixar o volume…' : t.running ? 'até a música parar' : 'a música continua'}</small>
        </div>
        {snap.notice && <p className="dormir-msg dormir-msg--night">{snap.notice} <a href="#definicoes">Abrir Definições</a></p>}
        {host.nowPlaying && <p className="dormir-now">{host.nowPlaying.title} · {host.nowPlaying.artist}</p>}
        <div className="dormir-actions">
          {t.running && <button onClick={() => session.extend(10)}>{t.settings.kind === 'tracks' ? '+1 faixa' : '+10 min'}</button>}
          {t.running && <button onClick={() => session.cancelTimerOnly()}>Desligar temporizador</button>}
          <button className="dormir-stop" onClick={() => session.stop()}>Parar</button>
        </div>
      </section>
    );
  }

  return (
    <section className="dormir" aria-label="Modo dormir">
      <header className="dormir-head">
        <h2>Dormir</h2>
        <p className="dormir-sub">Música calma e lenta. O volume desce devagar e a música para sozinha.</p>
      </header>

      <div className="dormir-group" role="group" aria-label="Estilo">
        {PRESET_LIST.map((p) => (
          <button key={p.id} className={`dormir-chip ${cfg.preset === p.id ? 'is-on' : ''}`} aria-pressed={cfg.preset === p.id}
            onClick={() => setCfg((c) => ({ ...c, preset: p.id }))}>{p.label}</button>
        ))}
      </div>

      <div className="dormir-block">
        <h3>Parar a música</h3>
        <div className="dormir-group" role="group" aria-label="Tipo de temporizador">
          <button className={`dormir-chip ${cfg.timer.kind === 'minutes' ? 'is-on' : ''}`} aria-pressed={cfg.timer.kind === 'minutes'} onClick={() => setTimer({ kind: 'minutes' })}>Depois de um tempo</button>
          <button className={`dormir-chip ${cfg.timer.kind === 'tracks' ? 'is-on' : ''}`} aria-pressed={cfg.timer.kind === 'tracks'} onClick={() => setTimer({ kind: 'tracks' })}>Depois de umas faixas</button>
        </div>
        <div className="dormir-group" role="group" aria-label="Duração">
          {cfg.timer.kind === 'minutes'
            ? MINUTE_CHOICES.map((m) => (
              <button key={m} className={`dormir-chip ${cfg.timer.minutes === m ? 'is-on' : ''}`} aria-pressed={cfg.timer.minutes === m} onClick={() => setTimer({ minutes: m })}>{m} min</button>))
            : TRACK_CHOICES.map((n) => (
              <button key={n} className={`dormir-chip ${cfg.timer.tracks === n ? 'is-on' : ''}`} aria-pressed={cfg.timer.tracks === n} onClick={() => setTimer({ tracks: n })}>{n === 1 ? 'Só esta' : `${n} faixas`}</button>))}
        </div>
      </div>

      <div className="dormir-block">
        <h3>Baixar o volume durante</h3>
        <div className="dormir-group" role="group" aria-label="Duração do fade">
          {FADE_CHOICES.map((s) => (
            <button key={s} className={`dormir-chip ${cfg.timer.fadeSec === s ? 'is-on' : ''}`} aria-pressed={cfg.timer.fadeSec === s} onClick={() => setTimer({ fadeSec: s })}>{fadeLabel(s)}</button>
          ))}
        </div>
      </div>

      <label className="dormir-opt">
        <input type="checkbox" checked={cfg.allowVocals} onChange={(e) => setCfg((c) => ({ ...c, allowVocals: e.target.checked }))} />
        Permitir voz suave (canções de embalar)
      </label>

      {snap.status === 'empty' && (snap.needsSetup
        ? <p className="dormir-msg">Para o modo dormir falta uma fonte de música calma. Adiciona o Client ID da Jamendo ou liga o Spotify Premium. <a href="#definicoes">Abrir Definições</a></p>
        : <p className="dormir-msg">Não encontrei música calma suficiente neste estilo. Experimenta "Misto"{host.fullLengthDeezer ? '' : <> ou liga o Spotify Premium nas <a href="#definicoes">Definições</a></>}.</p>)}
      {snap.status === 'error' && <p className="dormir-msg">{snap.error}</p>}

      <button className="dormir-start" onClick={begin} disabled={snap.status === 'loading'}>
        {snap.status === 'loading' ? 'A preparar…' : 'Começar'}
      </button>
    </section>
  );
}
