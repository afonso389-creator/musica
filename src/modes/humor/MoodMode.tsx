// Ecrã do modo humor: escolhes como te sentes e, se quiseres, para onde queres ir.
// Toca através do host (playQueue / appendQueue); nunca faz fetch direto.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ModeProps } from '../modeTypes';
import { MOOD_LIST, MOODS, SUGGESTED_TARGETS } from './moods';
import { getMoodSession, startMoodSession, stopMoodSession, subscribeMoodSession, TRANSITION, updateMoodHost } from './session';
import type { MoodId, MoodOptions } from './types';
import './humor.css';

export { LISTEN_CONTEXT } from './session';
const KEY = 'modoHumor.v1';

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
  const session = useSyncExternalStore(subscribeMoodSession, getMoodSession);
  updateMoodHost(host); // o refill usa sempre o host mais recente (histórico atualizado)

  // Outro modo tomou conta da reprodução: larga a sessão sem mexer no refill dele.
  useEffect(() => { if (!active && getMoodSession()) stopMoodSession(null); }, [active]);

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* sem storage */ } }, [cfg]);

  const options = (): MoodOptions => ({
    mood: cfg.mood, target: cfg.target ?? undefined, noExplicit: cfg.noExplicit, allowPreviews: true,
  });

  async function startMode() {
    setLoading(true); setError(null);
    try {
      const n = await startMoodSession(host, options());
      if (!n) {
        setError('empty');
        return;
      }
      setActive(true);
    } catch {
      setError('Algo correu mal a procurar música. Tenta outra vez.');
    } finally {
      setLoading(false);
    }
  }

  function stopMode() {
    host.pause();
    stopMoodSession(host);
    setActive(false);
  }

  // Progresso da mudança de humor da faixa a tocar.
  useEffect(() => {
    const p = host.nowPlaying && getMoodSession()?.picks.get(host.nowPlaying.id);
    if (p) setProgress(p.progress);
  }, [host.nowPlaying, session]);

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

      {error && (
        <p className="humor-error" role="alert">
          {error === 'empty'
            ? <>Não encontrei música para este humor agora. Experimenta outro humor ou liga o Spotify nas <a href="#definicoes">Definições</a>.</>
            : error}
        </p>
      )}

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
          {session?.opts.target && session.opts.target !== session.opts.mood && (
            <div className="humor-path">
              <span>{MOODS[session.opts.mood].emoji}</span>
              <div className="humor-bar"><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>
              <span>{MOODS[session.opts.target].emoji}</span>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
