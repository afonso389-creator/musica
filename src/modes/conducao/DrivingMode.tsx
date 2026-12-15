// Ecrã do modo condução: botões enormes, alto contraste, ecrã sempre ligado.
// Gestos: deslizar para a esquerda = seguinte, para a direita = anterior. Sair exige manter premido (evita toques acidentais).
import { useEffect, useRef, useState } from 'react';
import type { ListenEvent } from '../../recommender/types';
import type { ModeProps, ModeTrack } from '../modeTypes';
import { startTrip, type TripStatus } from './driveSession';
import { PRESET_LIST } from './presets';
import type { DrivePresetId } from './types';
import './conducao.css';

export const LISTEN_CONTEXT = 'driving';
const KEY = 'modoConducao.v1';
const SETTINGS_HREF = '#definicoes';

interface Saved { preset: DrivePresetId; familyFriendly: boolean; onlyFamiliar: boolean }
function load(): Saved {
  const base: Saved = { preset: 'misto', familyFriendly: false, onlyFamiliar: false };
  try { return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return base; }
}

/** Estado da última viagem (fora do componente: sobrevive a sair e voltar à página). */
let lastStatus: TripStatus = 'full';

/** Mantém o ecrã ligado enquanto `on` (Screen Wake Lock API; volta a pedir quando a página volta a estar visível). */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = async () => {
      try { lock = await navigator.wakeLock.request('screen'); if (cancelled) void lock.release(); } catch { /* recusado (bateria fraca, etc.) */ }
    };
    const onVis = () => { if (document.visibilityState === 'visible' && !cancelled) void request(); };
    void request();
    document.addEventListener('visibilitychange', onVis);
    return () => { cancelled = true; document.removeEventListener('visibilitychange', onVis); void lock?.release().catch(() => {}); };
  }, [on]);
}

const Icon = ({ d }: { d: string }) => (
  <svg className="conducao-icon" viewBox="0 0 24 24" aria-hidden focusable="false"><path d={d} fill="currentColor" /></svg>
);
const ICONS = {
  prev: 'M6 5h2.5v14H6zM20 5v14L9.5 12z',
  next: 'M15.5 5H18v14h-2.5zM4 5l10.5 7L4 19z',
  play: 'M7 4.5v15L19.5 12z',
  pause: 'M6 4.5h4.5v15H6zM13.5 4.5H18v15h-4.5z',
};

const settingsLink = <a className="conducao-link" href={SETTINGS_HREF}>Definições</a>;

export function DrivingMode({ host, active, setActive }: ModeProps) {
  const [cfg, setCfg] = useState<Saved>(load);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [holding, setHolding] = useState(false);
  const [status, setStatus] = useState<TripStatus>(lastStatus);

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(cfg)); }, [cfg]);
  useWakeLock(active);

  const begin = async () => {
    setLoading(true); setError(null);
    try {
      const trip = await startTrip<ModeTrack, ListenEvent>(host, { preset: cfg.preset, familyFriendly: cfg.familyFriendly, onlyFamiliar: cfg.onlyFamiliar });
      lastStatus = trip.status; setStatus(trip.status);
      if (trip.status === 'empty') {
        setError('Não consegui obter músicas. Verifica a ligação à internet, experimenta o estilo "Misto" ou liga a Jamendo ou o Spotify em');
        return;
      }
      host.playQueue(trip.first, LISTEN_CONTEXT);
      // O host pede mais quando faltam < 3 faixas, mesmo com esta página fechada.
      host.setRefill((now) => trip.more(now?.id));
      setActive(true);
    } catch {
      setError('Sem ligação às fontes de música. Tenta outra vez.');
    } finally {
      setLoading(false);
    }
  };

  const end = () => { host.setRefill(null); host.pause(); setActive(false); };

  // Sair: manter premido 0,8 s.
  const holdTimer = useRef<number | null>(null);
  useEffect(() => () => { if (holdTimer.current) clearTimeout(holdTimer.current); }, []);
  const startHold = () => { setHolding(true); holdTimer.current = window.setTimeout(() => { setHolding(false); end(); }, 800); };
  const cancelHold = () => { setHolding(false); if (holdTimer.current) clearTimeout(holdTimer.current); };

  // Deslizar sobre a faixa atual.
  const touchX = useRef<number | null>(null);
  const onTouchStart = (e: React.TouchEvent) => { touchX.current = e.touches[0].clientX; };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchX.current == null) return;
    const dx = e.changedTouches[0].clientX - touchX.current;
    touchX.current = null;
    if (Math.abs(dx) < 60) return;
    if (dx < 0) host.next(); else host.previous();
  };

  if (!active) {
    return (
      <section className="conducao conducao--setup" aria-label="Modo condução">
        <header>
          <h2 className="conducao-title">Modo condução</h2>
          <p className="conducao-sub">Músicas animadas e conhecidas, com botões grandes. Escolhe antes de arrancar.</p>
        </header>
        <div className="conducao-presets" role="radiogroup" aria-label="Estilo">
          {PRESET_LIST.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={cfg.preset === p.id}
              className={`conducao-preset${cfg.preset === p.id ? ' is-on' : ''}`} onClick={() => setCfg({ ...cfg, preset: p.id })}>
              <span aria-hidden>{p.emoji}</span>{p.label}
            </button>
          ))}
        </div>
        <div className="conducao-toggles">
          <button type="button" role="switch" aria-checked={cfg.familyFriendly} className={`conducao-toggle${cfg.familyFriendly ? ' is-on' : ''}`}
            onClick={() => setCfg({ ...cfg, familyFriendly: !cfg.familyFriendly })}>
            Sem palavrões <b>{cfg.familyFriendly ? 'Sim' : 'Não'}</b>
          </button>
          <button type="button" role="switch" aria-checked={cfg.onlyFamiliar} className={`conducao-toggle${cfg.onlyFamiliar ? ' is-on' : ''}`}
            onClick={() => setCfg({ ...cfg, onlyFamiliar: !cfg.onlyFamiliar })}>
            Só músicas que conheço <b>{cfg.onlyFamiliar ? 'Sim' : 'Não'}</b>
          </button>
        </div>
        {!host.fullLengthDeezer && <p className="conducao-note">Sem Spotify Premium, os êxitos da Deezer só têm 30 s. Damos prioridade a músicas completas da Jamendo.</p>}
        {error && <p className="conducao-error" role="alert">{error} {settingsLink}.</p>}
        <button type="button" className="conducao-go" onClick={begin} disabled={loading}>
          {loading ? 'A preparar a viagem…' : 'Começar viagem'}
        </button>
      </section>
    );
  }

  const t = host.nowPlaying;
  const liked = t ? host.isLiked(t.id) : false;
  return (
    <section className="conducao conducao--drive" aria-label="Modo condução">
      {status === 'previews' && (
        <p className="conducao-note conducao-note--drive">A tocar excertos de 30 s. Para músicas completas, liga a Jamendo ou o Spotify em {settingsLink}.</p>
      )}
      <div className="conducao-now" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} aria-live="polite">
        <strong className="conducao-track">{t?.title ?? '—'}</strong>
        <span className="conducao-artist">{t?.artist ?? ''}</span>
        <small className="conducao-hint">Desliza para mudar de música</small>
      </div>
      <div className="conducao-controls">
        <button type="button" className="conducao-btn" onClick={() => host.previous()} aria-label="Anterior"><Icon d={ICONS.prev} /></button>
        <button type="button" className="conducao-btn conducao-btn--main" onClick={() => (host.isPlaying ? host.pause() : host.resume())}
          aria-label={host.isPlaying ? 'Pausa' : 'Tocar'}><Icon d={host.isPlaying ? ICONS.pause : ICONS.play} /></button>
        <button type="button" className="conducao-btn" onClick={() => host.next()} aria-label="Seguinte"><Icon d={ICONS.next} /></button>
      </div>
      <div className="conducao-bottom">
        <button type="button" className={`conducao-like${liked ? ' is-on' : ''}`} disabled={!t} aria-pressed={liked}
          onClick={() => t && host.setLiked(t.id, !liked)}>{liked ? '♥ Gosto' : '♡ Gosto'}</button>
        <button type="button" className={`conducao-exit${holding ? ' is-holding' : ''}`}
          onPointerDown={startHold} onPointerUp={cancelHold} onPointerLeave={cancelHold} onPointerCancel={cancelHold}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') end(); }}
          aria-label="Sair do modo condução (manter premido)">Manter para sair</button>
      </div>
    </section>
  );
}
