// Ecrã do modo festa: escolher estilo e energia, começar, pedidos dos convidados.
// A fila infinita vive em partySession (fora do componente): o host chama-a via setRefill
// quando faltam < 3 faixas, mesmo com esta página fechada.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ModeProps } from '../modeTypes';
import type { ListenEvent, Track } from '../../recommender/types';
import { PartySession } from './partySession';
import { PRESET_LIST } from './presets';
import type { EnergyCurve, PartyOptions, PartyPresetId } from './types';
import './festa.css';

export const session = new PartySession<Track, ListenEvent>();


const KEY = 'modoFesta.v1';

interface Saved { preset: PartyPresetId; energyCurve: EnergyCurve; cleanOnly: boolean; allowPreviews: boolean }
function load(): Saved {
  const base: Saved = { preset: 'misto', energyCurve: 'aquecer', cleanOnly: false, allowPreviews: true };
  try { return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return base; }
}

const CURVES: { id: EnergyCurve; label: string }[] = [
  { id: 'aquecer', label: 'Aquecer e subir' },
  { id: 'sempre-alto', label: 'Sempre no máximo' },
  { id: 'ondas', label: 'Em ondas' },
];

export function PartyMode({ host, active, setActive }: ModeProps) {
  session.setHost(host);
  const snap = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const requests = snap.requests;
  const [saved, setSaved] = useState<Saved>(load);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Track[]>([]);

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(saved)); }, [saved]);

  // Se a app desativou o modo (outra reprodução começou), a sessão para e deixa de encher a fila.
  useEffect(() => { if (!active && snap.running) { session.stop(); host.setRefill(null); } }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  const options = (): PartyOptions => ({
    preset: saved.preset,
    energyCurve: saved.energyCurve,
    cleanOnly: saved.cleanOnly,
    allowPreviews: host.fullLengthDeezer || saved.allowPreviews,
  });

  async function start() {
    setBusy(true); setMsg(null);
    try {
      const items = await session.start(saved.preset, options());
      if (!items.length) { setMsg('Não encontrei música de festa. Verifica a ligação ou experimenta outro estilo.'); return; }
      host.playQueue(items, 'party');
      host.setRefill((np) => session.refill(np));
      setActive(true);
    } catch {
      setMsg('Não consegui carregar música. Tenta outra vez.');
    } finally { setBusy(false); }
  }

  function stop() { session.stop(); host.setRefill(null); host.pause(); setActive(false); }

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    try { setResults(await host.deezerSearch(query.trim(), 6)); } catch { setResults([]); }
  }

  function request(t: Track) {
    session.request(t);
    setResults([]); setQuery('');
  }

  const set = <K extends keyof Saved>(k: K, v: Saved[K]) => setSaved((s) => ({ ...s, [k]: v }));

  return (
    <div className="festa">
      <header className="festa-head">
        <h2>Modo festa</h2>
        <p>Êxitos para dançar, uns atrás dos outros, sem a música parar.</p>
      </header>

      {!active && (
        <>
          <section className="festa-presets" aria-label="Estilo">
            {PRESET_LIST.map((p) => (
              <button key={p.id} className={`festa-chip${saved.preset === p.id ? ' on' : ''}`} onClick={() => set('preset', p.id)}>
                <span aria-hidden>{p.emoji}</span> {p.label}
              </button>
            ))}
          </section>

          <section className="festa-opts">
            <label>Energia
              <select value={saved.energyCurve} onChange={(e) => set('energyCurve', e.target.value as EnergyCurve)}>
                {CURVES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </label>
            <label className="festa-check">
              <input type="checkbox" checked={saved.cleanOnly} onChange={(e) => set('cleanOnly', e.target.checked)} />
              Sem letras explícitas
            </label>
            {!host.fullLengthDeezer && (
              <label className="festa-check">
                <input type="checkbox" checked={saved.allowPreviews} onChange={(e) => set('allowPreviews', e.target.checked)} />
                Incluir êxitos em excertos de 30 s
              </label>
            )}
          </section>
          {!host.fullLengthDeezer && (
            <p className="festa-tip">Liga o Spotify Premium nas Definições para os êxitos tocarem inteiros.</p>
          )}

          <button className="festa-go" disabled={busy} onClick={start}>{busy ? 'A preparar…' : 'Começar a festa'}</button>
          {msg && <p className="festa-msg" role="alert">{msg}</p>}
        </>
      )}

      {active && (
        <>
          <section className="festa-now">
            {host.nowPlaying ? (
              <>
                <div className="festa-eq" aria-hidden><i /><i /><i /><i /></div>
                <div>
                  <strong>{host.nowPlaying.title}</strong>
                  <span>{host.nowPlaying.artist}</span>
                </div>
              </>
            ) : <span>A começar…</span>}
          </section>

          <section className="festa-req">
            <h3>Pedidos</h3>
            <form onSubmit={search}>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Pede uma música…" aria-label="Pedir música" />
              <button type="submit">Procurar</button>
            </form>
            {results.length > 0 && (
              <ul className="festa-results">
                {results.map((t) => (
                  <li key={t.id}><button onClick={() => request(t)}>{t.title} <span>· {t.artist}</span></button></li>
                ))}
              </ul>
            )}
            {requests.length > 0 && (
              <p className="festa-pending">Na fila de pedidos: {requests.map((t) => t.title).join(', ')}</p>
            )}
          </section>

          <div className="festa-ctrls">
            <button onClick={() => (host.isPlaying ? host.pause() : host.resume())}>{host.isPlaying ? 'Pausa' : 'Continuar'}</button>
            <button className="festa-stop" onClick={stop}>Terminar festa</button>
          </div>
        </>
      )}
    </div>
  );
}
