// Ecrã do modo humor: escolhes como te sentes e, se quiseres, para onde queres ir.
// Toca através do host (playQueue / appendQueue); nunca faz fetch direto.
import { useEffect, useRef, useState } from 'react';
import type { ModeProps } from '../modeTypes';
import type { Track } from '../../recommender/types';
import { MOOD_LIST, MOODS, SUGGESTED_TARGETS } from './moods';
import { buildMoodQueue, type MoodPick } from './moodQueue';
import { gatherMoodCandidates } from './sources';
import type { MoodId, MoodOptions, MoodTrack } from './types';
import './humor.css';

export const LISTEN_CONTEXT = 'mood';
const KEY = 'modoHumor.v1';
const BATCH = 20;
const TRANSITION = 8;

interface Saved { mood: MoodId; target: MoodId | null; noExplicit: boolean }
function load(): Saved {
  const base: Saved = { mood: 'feliz', target: null, noExplicit: false };
  try { return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return base; }
}

export function MoodMode({ host, active, setActive }: ModeProps) {
  const [cfg, setCfg] = useState<Saved>(load);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const session = useRef<{ opts: MoodOptions; pool: MoodTrack[]; played: Set<string>; index: number; picks: Map<string, MoodPick<MoodTrack>> } | null>(null);
  const appending = useRef(false);

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* sem storage */ } }, [cfg]);

  const options = (): MoodOptions => ({
    mood: cfg.mood, target: cfg.target ?? undefined, noExplicit: cfg.noExplicit, allowPreviews: true,
  });

  const nextBatch = (exclude: Set<string>) => {
    const s = session.current!;
    const picks = buildMoodQueue({
      candidates: s.pool, history: host.history, recommender: host.recommender,
      seedTrackIds: host.nowPlaying ? [host.nowPlaying.id] : undefined,
      limit: BATCH, options: s.opts, exclude, startIndex: s.index, transitionLength: TRANSITION,
    });
    s.index += picks.length;
    picks.forEach((p) => { s.played.add(p.trackId); s.picks.set(p.trackId, p); });
    return picks.map((p) => ({ track: p.track as Track, reason: p.reason }));
  };

  async function startMode() {
    setLoading(true); setError(null);
    try {
      const opts = options();
      const pool = await gatherMoodCandidates(host, opts);
      session.current = { opts, pool, played: new Set(), index: 0, picks: new Map() };
      const items = nextBatch(new Set());
      if (!items.length) {
        setError('Não encontrei música para este humor agora. Experimenta outro humor ou liga o Spotify nas Definições.');
        session.current = null;
        return;
      }
      host.playQueue(items, LISTEN_CONTEXT);
      setActive(true);
    } catch {
      setError('Algo correu mal a procurar música. Tenta outra vez.');
    } finally {
      setLoading(false);
    }
  }

  function stopMode() {
    host.pause();
    session.current = null;
    setActive(false);
  }

  // Fila "infinita": quando faltam poucas faixas, acrescenta mais (já no humor-alvo, se houver).
  useEffect(() => {
    const s = session.current;
    if (!active || !s || appending.current || host.remaining >= 3) return;
    appending.current = true;
    const run = async () => {
      let items = nextBatch(s.played);
      if (items.length < 5) {
        // Pouca coisa nova: vai buscar mais candidatos.
        const more = await gatherMoodCandidates(host, { ...s.opts, mood: s.opts.target ?? s.opts.mood, target: undefined });
        s.pool = [...s.pool, ...more];
        items = [...items, ...nextBatch(s.played)];
      }
      if (items.length) host.appendQueue(items, LISTEN_CONTEXT);
    };
    run().catch(() => {}).finally(() => { appending.current = false; });
  }, [active, host.remaining]); // eslint-disable-line react-hooks/exhaustive-deps

  // Progresso da mudança de humor da faixa a tocar.
  useEffect(() => {
    const p = host.nowPlaying && session.current?.picks.get(host.nowPlaying.id);
    if (p) setProgress(p.progress);
  }, [host.nowPlaying]);

  const mood = MOODS[cfg.mood];
  const target = cfg.target ? MOODS[cfg.target] : null;
  const accent = (target && active ? target : mood).color;
  const suggested = SUGGESTED_TARGETS[cfg.mood];
  const otherTargets = MOOD_LIST.filter((m) => m.id !== cfg.mood && !suggested.includes(m.id));

  return (
    <div className="humor" style={{ ['--humor-accent' as string]: accent }}>
      <header className="humor-head">
        <h2>Como te sentes?</h2>
        <p>Escolhe o teu humor e a música acompanha-te. Também a podes deixar levar-te para outro.</p>
      </header>

      <div className="humor-grid" role="radiogroup" aria-label="Humor">
        {MOOD_LIST.map((m) => (
          <button
            key={m.id} role="radio" aria-checked={cfg.mood === m.id}
            className={`humor-mood${cfg.mood === m.id ? ' is-on' : ''}`}
            style={{ ['--mood-color' as string]: m.color }}
            onClick={() => setCfg((c) => ({ ...c, mood: m.id, target: c.target === m.id ? null : c.target }))}
          >
            <span className="humor-emoji" aria-hidden>{m.emoji}</span>
            <span className="humor-label">{m.label}</span>
            <span className="humor-hint">{m.hint}</span>
          </button>
        ))}
      </div>

      <section className="humor-section">
        <h3>E a música…</h3>
        <div className="humor-pills">
          <button className={`humor-pill${!cfg.target ? ' is-on' : ''}`} onClick={() => setCfg((c) => ({ ...c, target: null }))}>
            Acompanha-me ({mood.label.toLowerCase()})
          </button>
          {suggested.map((id) => (
            <button key={id} className={`humor-pill${cfg.target === id ? ' is-on' : ''}`} onClick={() => setCfg((c) => ({ ...c, target: id }))}>
              Leva-me para {MOODS[id].emoji} {MOODS[id].label}
            </button>
          ))}
          <select
            className="humor-select" aria-label="Outro humor-alvo"
            value={cfg.target && !suggested.includes(cfg.target) ? cfg.target : ''}
            onChange={(e) => setCfg((c) => ({ ...c, target: (e.target.value || null) as MoodId | null }))}
          >
            <option value="">Outro…</option>
            {otherTargets.map((m) => <option key={m.id} value={m.id}>{m.emoji} {m.label}</option>)}
          </select>
        </div>
        {target && (
          <p className="humor-note">Começa {mood.label.toLowerCase()} e muda aos poucos, ao longo de {TRANSITION} músicas, até {target.label.toLowerCase()}.</p>
        )}
        <label className="humor-check">
          <input type="checkbox" checked={cfg.noExplicit} onChange={(e) => setCfg((c) => ({ ...c, noExplicit: e.target.checked }))} />
          Sem letras explícitas
        </label>
        {!host.fullLengthDeezer && (
          <p className="humor-note">Sem Spotify Premium, algumas músicas tocam só 30 s. As da Jamendo tocam completas.</p>
        )}
      </section>

      {error && <p className="humor-error" role="alert">{error}</p>}

      <div className="humor-actions">
        <button className="humor-start" disabled={loading} onClick={startMode}>
          {loading ? 'A procurar música…' : active ? 'Mudar humor' : `Tocar ${mood.emoji}`}
        </button>
        {active && <button className="humor-stop" onClick={stopMode}>Parar</button>}
      </div>

      {active && (
        <section className="humor-now" aria-live="polite">
          {host.nowPlaying && (
            <p className="humor-track"><strong>{host.nowPlaying.title}</strong> · {host.nowPlaying.artist}</p>
          )}
          {session.current?.opts.target && session.current.opts.target !== session.current.opts.mood && (
            <div className="humor-path">
              <span>{MOODS[session.current.opts.mood].emoji}</span>
              <div className="humor-bar"><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>
              <span>{MOODS[session.current.opts.target].emoji}</span>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
