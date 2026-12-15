// Ecrã do modo Descoberta: só artistas que nunca ouviste, escolhidos pelo teu gosto.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ModeProps } from '../modeTypes';
import { buildArtistMemory, keptDiscoveries } from './artists';
import { DEFAULT_OPTIONS, type DiscoveryOptions, type Distance } from './discoveryQueue';
import { discoverySession, LISTEN_CONTEXT } from './session';
import './descoberta.css';

export { LISTEN_CONTEXT };
const KEY = 'modoDescoberta.v1';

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
  // A sessão vive fora do componente: a fila continua a encher com o ecrã fechado (o host chama o refill).
  const snap = useSyncExternalStore(discoverySession.subscribe, discoverySession.getSnapshot);

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(opts)); }, [opts]);
  // Dá à sessão o host mais recente (histórico atualizado) para os próximos reabastecimentos.
  useEffect(() => { discoverySession.attach(host); }, [host]);
  // Se outro modo ou outra reprodução tomou conta, a sessão termina.
  useEffect(() => { if (!active) discoverySession.deactivate(); }, [active]);

  const memory = useMemo(() => buildArtistMemory(host.history, host.catalog), [host.history, host.catalog]);
  const kept = useMemo(() => keptDiscoveries(memory, LISTEN_CONTEXT).slice(0, 12), [memory]);

  const begin = async () => {
    setLoading(true); setError(null);
    try {
      const ok = await discoverySession.start(host, opts);
      if (!ok) {
        setError('Não encontrei artistas novos com estas opções. Experimenta "Aventureiro" ou desliga "Só pouco conhecidos".');
        return;
      }
      setActive(true);
    } catch {
      setError('Não foi possível ir buscar música agora. Verifica a ligação e tenta outra vez.');
    } finally {
      setLoading(false);
    }
  };

  const end = () => { discoverySession.stop(); host.pause(); setActive(false); };

  // Regista os artistas que foram tocando nesta sessão.
  const np = host.nowPlaying;
  useEffect(() => { if (active) discoverySession.noteNowPlaying(np); }, [active, np]);

  const isNew = active && snap.active && discoverySession.isSessionArtist(np);
  const session = snap.artists;

  const set = <K extends keyof DiscoveryOptions>(k: K, v: DiscoveryOptions[K]) => setOpts((o) => ({ ...o, [k]: v }));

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
