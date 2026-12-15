// Ecrã do modo Descoberta: só artistas que nunca ouviste, escolhidos pelo teu gosto.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ModeProps } from '../modeTypes';
import { buildArtistMemory, keptDiscoveries, mainArtistKey } from './artists';
import { DEFAULT_OPTIONS, discoveryQueue, type DiscoveryOptions, type Distance } from './discoveryQueue';
import { discoveryFetchPlan, gatherDiscoveryCandidates } from './sources';
import './descoberta.css';

export const LISTEN_CONTEXT = 'discovery';
const KEY = 'modoDescoberta.v1';
const FIRST_BATCH = 20;
const REFILL_BATCH = 10;

function load(): DiscoveryOptions {
  try { return { ...DEFAULT_OPTIONS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULT_OPTIONS; }
}

const DISTANCES: { id: Distance; label: string; hint: string }[] = [
  { id: 'perto', label: 'Perto', hint: 'Parecido com o que já ouves' },
  { id: 'equilibrado', label: 'Equilibrado', hint: 'Teu gosto com algumas surpresas' },
  { id: 'aventureiro', label: 'Aventureiro', hint: 'Fora da tua zona de conforto' },
];

export function DiscoveryMode({ host, active, setActive }: ModeProps) {
  const [opts, setOpts] = useState<DiscoveryOptions>(load);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<{ key: string; name: string; title: string }[]>([]);
  const queuedIds = useRef(new Set<string>());
  const queuedArtists = useRef(new Set<string>());
  const refilling = useRef(false);

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(opts)); }, [opts]);

  const memory = useMemo(() => buildArtistMemory(host.history, host.catalog), [host.history, host.catalog]);
  const kept = useMemo(() => keptDiscoveries(memory, LISTEN_CONTEXT).slice(0, 12), [memory]);

  const fetchBatch = useCallback(async (limit: number) => {
    const plan = discoveryFetchPlan(host.history, host.catalog, memory, opts, { fullLengthDeezer: host.fullLengthDeezer });
    const candidates = await gatherDiscoveryCandidates(host, plan);
    const picks = discoveryQueue({
      candidates, history: host.history, catalog: host.catalog, recommender: host.recommender, limit,
      options: opts, fullLengthDeezer: host.fullLengthDeezer, memory,
      excludeTrackIds: queuedIds.current, excludeArtistKeys: queuedArtists.current,
    });
    for (const p of picks) { queuedIds.current.add(p.track.id); queuedArtists.current.add(p.artistKey); }
    return picks.map((p) => ({ track: p.track, reason: p.reason }));
  }, [host, memory, opts]);

  const begin = async () => {
    setLoading(true); setError(null);
    queuedIds.current.clear(); queuedArtists.current.clear(); setSession([]);
    try {
      const items = await fetchBatch(FIRST_BATCH);
      if (!items.length) {
        setError('Não encontrei artistas novos com estas opções. Experimenta "Aventureiro" ou desliga "Só pouco conhecidos".');
        return;
      }
      host.playQueue(items, LISTEN_CONTEXT);
      setActive(true);
    } catch {
      setError('Não foi possível ir buscar música agora. Verifica a ligação e tenta outra vez.');
    } finally {
      setLoading(false);
    }
  };

  const end = () => { host.pause(); setActive(false); };

  // Modo contínuo: quando a fila está a acabar, junta mais artistas novos.
  useEffect(() => {
    if (!active || host.remaining >= 3 || refilling.current) return;
    refilling.current = true;
    fetchBatch(REFILL_BATCH)
      .then((items) => { if (items.length) host.appendQueue(items, LISTEN_CONTEXT); })
      .catch(() => { /* tenta na próxima mudança */ })
      .finally(() => { refilling.current = false; });
  }, [active, host.remaining, fetchBatch, host]);

  // Regista os artistas que foram tocando nesta sessão.
  const np = host.nowPlaying;
  useEffect(() => {
    if (!active || !np) return;
    const key = mainArtistKey(np);
    if (!queuedArtists.current.has(key)) return;
    setSession((s) => (s.some((x) => x.key === key) ? s : [{ key, name: np.artist, title: np.title }, ...s]));
  }, [active, np?.id]);

  const set = <K extends keyof DiscoveryOptions>(k: K, v: DiscoveryOptions[K]) => setOpts((o) => ({ ...o, [k]: v }));
  const isNew = np ? queuedArtists.current.has(mainArtistKey(np)) : false;

  return (
    <div className="descoberta">
      <header className="descoberta-head">
        <h2>Descoberta</h2>
        <p>Só artistas que nunca ouviste, escolhidos a pensar no teu gosto.</p>
      </header>

      {!active && (
        <section className="descoberta-options" aria-label="Opções">
          <div className="descoberta-label">Quão longe do teu gosto?</div>
          <div className="descoberta-seg" role="radiogroup">
            {DISTANCES.map((d) => (
              <button key={d.id} role="radio" aria-checked={opts.distance === d.id}
                className={opts.distance === d.id ? 'on' : ''} onClick={() => set('distance', d.id)}>
                <strong>{d.label}</strong><span>{d.hint}</span>
              </button>
            ))}
          </div>

          <label className="descoberta-check">
            <input type="checkbox" checked={opts.hiddenGems} onChange={(e) => set('hiddenGems', e.target.checked)} />
            Só artistas pouco conhecidos
          </label>
          <label className="descoberta-check">
            <input type="checkbox" checked={opts.novelty === 'segunda'} onChange={(e) => set('novelty', e.target.checked ? 'segunda' : 'nunca')} />
            Dar segunda oportunidade a artistas que ouviste só 1 ou 2 vezes
          </label>
          <label className="descoberta-check">
            <input type="checkbox" checked={opts.perArtist === 2} onChange={(e) => set('perArtist', e.target.checked ? 2 : 1)} />
            Duas músicas de cada artista
          </label>
          <label className="descoberta-check">
            <input type="checkbox" checked={opts.fullOnly} onChange={(e) => set('fullOnly', e.target.checked)} />
            Só músicas completas {host.fullLengthDeezer ? '' : '(sem excertos de 30 s)'}
          </label>

          <button className="descoberta-start" onClick={begin} disabled={loading}>
            {loading ? 'À procura de artistas novos…' : 'Começar a descobrir'}
          </button>
          {error && <p className="descoberta-error" role="alert">{error}</p>}
        </section>
      )}

      {active && (
        <section className="descoberta-now">
          {np ? (
            <div className="descoberta-card">
              {isNew && <span className="descoberta-badge">Artista novo</span>}
              <div className="descoberta-title">{np.title}</div>
              <div className="descoberta-artist">{np.artist}</div>
              <p className="descoberta-tip">Gostaste? Carrega em "Gosto" para o algoritmo aprender. Se não, salta.</p>
            </div>
          ) : (
            <p className="descoberta-tip">A preparar a próxima música…</p>
          )}
          <button className="descoberta-stop" onClick={end}>Terminar</button>

          {session.length > 0 && (
            <>
              <div className="descoberta-label">Nesta sessão ({session.length} {session.length === 1 ? 'artista' : 'artistas'})</div>
              <ul className="descoberta-list">
                {session.map((s) => <li key={s.key}><strong>{s.name}</strong> · {s.title}</li>)}
              </ul>
            </>
          )}
        </section>
      )}

      {kept.length > 0 && (
        <section>
          <div className="descoberta-label">Descobertas que ficaram</div>
          <div className="descoberta-chips">
            {kept.map((k) => <span key={k.key} className="descoberta-chip">{k.name}</span>)}
          </div>
        </section>
      )}
    </div>
  );
}
