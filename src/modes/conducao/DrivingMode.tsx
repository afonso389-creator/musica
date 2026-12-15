// Ecrã do modo condução: botões enormes, alto contraste, ecrã sempre ligado.
// Gestos: deslizar para a esquerda = seguinte, para a direita = anterior. Sair exige manter premido (evita toques acidentais).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ListenEvent, Track } from '../../recommender/types';
import type { ModeProps } from '../modeTypes';
import { driveQueue } from './driveQueue';
import { PRESET_LIST } from './presets';
import { gatherDriveCandidates } from './sources';
import type { DriveOptions, DrivePresetId, DriveTrack } from './types';
import './conducao.css';

export const LISTEN_CONTEXT = 'driving';
const KEY = 'modoConducao.v1';
const BATCH = 25;

interface Saved { preset: DrivePresetId; familyFriendly: boolean; onlyFamiliar: boolean }
function load(): Saved {
  const base: Saved = { preset: 'misto', familyFriendly: false, onlyFamiliar: false };
  try { return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return base; }
}

type DTrack = Track & DriveTrack;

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

export function DrivingMode({ host, active, setActive }: ModeProps) {
  const [cfg, setCfg] = useState<Saved>(load);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [holding, setHolding] = useState(false);
  const pool = useRef<DTrack[]>([]);
  const played = useRef<Set<string>>(new Set());
  const appending = useRef(false);
  const hostRef = useRef(host); hostRef.current = host;
  const opts: DriveOptions = { preset: cfg.preset, familyFriendly: cfg.familyFriendly, onlyFamiliar: cfg.onlyFamiliar };
  const optsRef = useRef(opts); optsRef.current = opts;

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(cfg)); }, [cfg]);
  useWakeLock(active);

  const buildBatch = useCallback((seed?: string): { track: Track; reason: string }[] => {
    const h = hostRef.current;
    const byId = new Map(pool.current.map((t) => [t.id, t]));
    const catalogArtist = new Map(h.catalog.map((t) => [t.id, t.artist]));
    const picks = driveQueue<DTrack, ListenEvent>({
      candidates: pool.current,
      history: h.history,
      recommender: h.recommender,
      seedTrackIds: seed ? [seed] : undefined,
      limit: BATCH,
      options: optsRef.current,
      exclude: played.current,
      artistOf: (id) => byId.get(id)?.artist ?? catalogArtist.get(id),
    });
    picks.forEach((p) => played.current.add(p.trackId));
    return picks.map((p) => ({ track: byId.get(p.trackId)!, reason: p.reason }));
  }, []);

  const begin = async () => {
    setLoading(true); setError(null);
    try {
      pool.current = (await gatherDriveCandidates<Track>(host, opts)) as DTrack[];
      played.current = new Set();
      const batch = buildBatch();
      if (!batch.length) {
        setError(host.fullLengthDeezer
          ? 'Não encontrei músicas para este estilo. Experimenta "Misto" ou desliga "Só músicas que conheço".'
          : 'Não encontrei músicas completas. Liga o Spotify Premium para ouvir os êxitos completos, ou experimenta "Misto".');
        return;
      }
      host.playQueue(batch, LISTEN_CONTEXT);
      setActive(true);
    } catch {
      setError('Sem ligação às fontes de música. Tenta outra vez.');
    } finally {
      setLoading(false);
    }
  };

  // Viagem sem fim: quando faltam menos de 3 faixas, junta mais (seguindo o ambiente da atual).
  useEffect(() => {
    if (!active || host.remaining >= 3 || appending.current) return;
    appending.current = true;
    let more = buildBatch(host.nowPlaying?.id);
    if (!more.length) { played.current = new Set(host.nowPlaying ? [host.nowPlaying.id] : []); more = buildBatch(host.nowPlaying?.id); }
    if (more.length) host.appendQueue(more, LISTEN_CONTEXT);
    appending.current = false;
  }, [active, host.remaining, host.nowPlaying?.id, buildBatch]); // eslint-disable-line react-hooks/exhaustive-deps

  const end = () => { host.pause(); setActive(false); };

  // Sair: manter premido 0,8 s.
  const holdTimer = useRef<number | null>(null);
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
        {!host.fullLengthDeezer && <p className="conducao-note">Sem Spotify Premium, os êxitos só têm 30 s, por isso tocam só faixas completas da Jamendo.</p>}
        {error && <p className="conducao-error" role="alert">{error}</p>}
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
      <div className="conducao-now" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} aria-live="polite">
        <strong className="conducao-track">{t?.title ?? '—'}</strong>
        <span className="conducao-artist">{t?.artist ?? ''}</span>
        <small className="conducao-hint">Desliza para mudar de música</small>
      </div>
      <div className="conducao-controls">
        <button type="button" className="conducao-btn" onClick={() => host.previous()} aria-label="Anterior">⏮</button>
        <button type="button" className="conducao-btn conducao-btn--main" onClick={() => (host.isPlaying ? host.pause() : host.resume())}
          aria-label={host.isPlaying ? 'Pausa' : 'Tocar'}>{host.isPlaying ? '⏸' : '▶'}</button>
        <button type="button" className="conducao-btn" onClick={() => host.next()} aria-label="Seguinte">⏭</button>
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
