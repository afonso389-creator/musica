// Ecrã do modo festa: escolher estilo e energia, começar, pedidos dos convidados.
// A fila é infinita: quando faltam menos de 3 faixas, acrescenta mais 6 (com os pedidos à frente).
import { useEffect, useRef, useState } from 'react';
import type { ModeProps } from '../modeTypes';
import type { Track } from '../../recommender/types';
import { gatherPartyCandidates } from './gather';
import { estimateEnergy } from './partyFilter';
import { partyQueue, recentlyPlayedIds } from './partyQueue';
import { PRESET_LIST } from './presets';
import type { EnergyCurve, PartyOptions, PartyPresetId } from './types';
import './festa.css';

const KEY = 'modoFesta.v1';
const FIRST_BATCH = 10;
const NEXT_BATCH = 6;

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
  const [saved, setSaved] = useState<Saved>(load);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [requests, setRequests] = useState<Track[]>([]);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Track[]>([]);
  // Estado da festa que não precisa de redesenhar o ecrã.
  const party = useRef({ pool: [] as Track[], used: new Set<string>(), artists: [] as string[], position: 0, lastEnergy: undefined as number | undefined, lastBpm: undefined as number | undefined, appending: false });

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(saved)); }, [saved]);

  const options = (): PartyOptions => ({
    preset: saved.preset,
    energyCurve: saved.energyCurve,
    cleanOnly: saved.cleanOnly,
    allowPreviews: host.fullLengthDeezer || saved.allowPreviews,
  });

  function nextBatch(limit: number, seed?: string): { track: Track; reason?: string }[] {
    const p = party.current;
    const picks = partyQueue({
      candidates: p.pool,
      history: host.history,
      recommender: host.recommender,
      seedTrackIds: seed ? [seed] : undefined,
      limit,
      options: options(),
      position: p.position,
      excludeIds: p.used,
      recentArtists: p.artists,
      lastEnergy: p.lastEnergy,
      lastBpm: p.lastBpm,
    });
    const byId = new Map(p.pool.map((t) => [t.id, t]));
    const items = picks.map((k) => ({ track: byId.get(k.trackId)!, reason: k.reason }));
    for (const { track } of items) {
      p.used.add(track.id); p.artists.push(track.artist); p.position++;
      p.lastEnergy = estimateEnergy(track); p.lastBpm = track.bpm ?? p.lastBpm;
    }
    return items;
  }

  async function start() {
    setBusy(true); setMsg(null);
    try {
      const pool = await gatherPartyCandidates(host, saved.preset);
      party.current = { pool, used: recentlyPlayedIds(host.history), artists: [], position: 0, lastEnergy: undefined, lastBpm: undefined, appending: false };
      const items = nextBatch(FIRST_BATCH);
      if (!items.length) { setMsg('Não encontrei música de festa. Verifica a ligação ou experimenta outro estilo.'); return; }
      host.playQueue(items, 'party');
      setActive(true);
    } catch {
      setMsg('Não consegui carregar música. Tenta outra vez.');
    } finally { setBusy(false); }
  }

  function stop() { host.pause(); setActive(false); setRequests([]); }

  // Fila sem fim: pedidos primeiro, depois mais faixas a seguir o ambiente da que está a tocar.
  useEffect(() => {
    const p = party.current;
    if (!active || host.remaining >= 3 || p.appending) return;
    p.appending = true;
    (async () => {
      try {
        const reqItems = requests.map((t) => ({ track: t, reason: 'Pedido' }));
        for (const r of requests) { p.used.add(r.id); p.artists.push(r.artist); p.position++; }
        setRequests([]);
        let items = nextBatch(Math.max(0, NEXT_BATCH - reqItems.length), host.nowPlaying?.id);
        if (items.length < 3) {
          // Esgotou: vai buscar mais candidatos (as tabelas e playlists mudam pouco, a Jamendo tem muito).
          const more = await gatherPartyCandidates(host, saved.preset);
          const known = new Set(p.pool.map((t) => t.id));
          p.pool.push(...more.filter((t) => !known.has(t.id)));
          if (p.pool.every((t) => p.used.has(t.id))) p.used = new Set(); // recomeça em vez de parar a festa
          items = [...items, ...nextBatch(NEXT_BATCH - items.length, host.nowPlaying?.id)];
        }
        const all = [...reqItems, ...items];
        if (all.length) host.appendQueue(all, 'party');
      } finally { p.appending = false; }
    })();
  }, [active, host.remaining, host.nowPlaying?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    try { setResults(await host.deezerSearch(query.trim(), 6)); } catch { setResults([]); }
  }

  function request(t: Track) {
    setRequests((r) => (r.some((x) => x.id === t.id) ? r : [...r, t]));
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
