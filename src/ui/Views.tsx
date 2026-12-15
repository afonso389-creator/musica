import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppTrack } from '../lib/db';
import { useStore } from '../lib/store';
import { redirectUri } from '../lib/spotify';
import { deezer, type DGenre } from '../lib/deezer';
import { Icon } from './icons';
import { Cover, TrackList } from './TrackRow';

const by = (s: ReturnType<typeof useStore>, ids: string[]) => ids.map((id) => s.tracks.get(id)).filter(Boolean) as AppTrack[];

// ---------------- Início ----------------
export function Home({ go }: { go: (v: string) => void }) {
  const s = useStore();
  const [chart, setChart] = useState<AppTrack[]>([]);
  const [indie, setIndie] = useState<AppTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [genre, setGenre] = useState<DGenre | null>(null);
  const [gList, setGList] = useState<AppTrack[]>([]);

  useEffect(() => {
    if (!s.ready || !s.onboarded) return;
    let off = false;
    setLoading(true);
    Promise.allSettled([
      s.explore(),
      deezer.chart(undefined, 30).then((t) => { if (!off) { setChart(t); s.remember(t); } }),
      s.clientId ? s.jamendo({ order: 'popularity_week', limit: 20 }).then((t) => !off && setIndie(t)) : Promise.resolve(),
    ]).finally(() => { if (!off) { setLoading(false); setTick((x) => x + 1); } });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.ready, s.onboarded, s.clientId]);

  useEffect(() => {
    if (!genre) return;
    setGList([]);
    deezer.chart(genre, 40).then((t) => { s.remember(t); setGList(t); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [genre]);

  const recs = useMemo(() => (s.ready ? s.recommend(25) : []), [s.ready, tick, s.events.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const recTracks = by(s, recs.map((r) => r.trackId));
  const reasons = new Map(recs.map((r) => [r.trackId, r.reason ?? '']));

  if (s.ready && !s.onboarded) return <Onboarding />;

  const hour = new Date().getHours();
  const hello = hour < 6 ? 'Boa noite' : hour < 13 ? 'Bom dia' : hour < 20 ? 'Boa tarde' : 'Boa noite';

  return (
    <div className="view">
      <header className="hero">
        <div>
          <h1>{hello}</h1>
          <p>Música sem anúncios, escolhida a partir do que ouves, saltas e marcas como gosto.</p>
        </div>
        {recTracks.length > 0 && (
          <button className="cta" onClick={() => s.playList(recTracks.map((t) => t.id), 0, 'radio', reasons)}>
            <Icon n="play" /> Tocar a tua mistura
          </button>
        )}
      </header>

      <section>
        <h2>Para ti</h2>
        {loading && !recTracks.length ? <Skeleton /> : (
          <TrackList list={recTracks.slice(0, 12)} context="radio" reasons={reasons} empty="Ainda estamos a conhecer-te. Toca algumas músicas e marca as que gostas." />
        )}
      </section>

      <section>
        <h2>Explorar géneros</h2>
        {!s.dzGenres.length && <p className="empty">Não foi possível carregar os géneros. Verifica a ligação à internet.</p>}
        <div className="chips">
          {s.dzGenres.map((g) => (
            <button key={g.id} className={'chip' + (genre?.id === g.id ? ' on' : '')} onClick={() => setGenre(genre?.id === g.id ? null : g)}>{g.name}</button>
          ))}
        </div>
        {genre && <TrackList list={gList} context="library" empty="A carregar…" />}
      </section>

      <section>
        <h2>Mais ouvidas agora</h2>
        {chart.length ? <Shelf list={chart} /> : loading ? <Skeleton /> : <p className="empty">Não foi possível ligar à Deezer.</p>}
      </section>

      <section>
        <h2>Independentes, faixas completas</h2>
        {s.clientId ? (indie.length ? <Shelf list={indie} /> : loading ? <Skeleton /> : <p className="empty">Sem resultados da Jamendo.</p>) : (
          <p className="empty">Adiciona o Client ID gratuito da Jamendo nas <button className="link" onClick={() => go('definicoes')}>Definições</button> para ouvir milhares de artistas independentes completos.</p>
        )}
      </section>
    </div>
  );
}

function Skeleton() {
  return <ul className="list">{[0, 1, 2, 3].map((i) => <li key={i} className="row skel"><div className="cover" /><span className="meta"><span /><span /></span></li>)}</ul>;
}

function Shelf({ list }: { list: AppTrack[] }) {
  const s = useStore();
  const ids = list.map((t) => t.id);
  return (
    <div className="shelf">
      {list.map((t, i) => (
        <button key={t.id} className="card" onClick={() => s.playList(ids, i, 'library')}>
          <Cover t={t} size={148} />
          <span className="ttl">{t.title}</span>
          <span className="sub">{t.artist}</span>
        </button>
      ))}
    </div>
  );
}

// ---------------- Onboarding ----------------
function Onboarding() {
  const s = useStore();
  const [sel, setSel] = useState<string[]>([]);
  const [artists, setArtists] = useState('');
  const toggle = (g: string) => setSel((x) => (x.includes(g) ? x.filter((y) => y !== g) : [...x, g]));
  return (
    <div className="view onboard">
      <h1>O que gostas de ouvir?</h1>
      <p>Escolhe alguns géneros e artistas para a primeira mistura. Depois o algoritmo aprende com o que ouves.</p>
      <div className="chips big">
        {(s.dzGenres.length ? s.dzGenres.map((g) => g.name) : ['Pop', 'Rap/Hip Hop', 'Rock', 'Dance', 'R&B', 'Alternative', 'Electro', 'Jazz', 'Reggae', 'Metal', 'Classical']).map((g) => (
          <button key={g} className={'chip' + (sel.includes(g) ? ' on' : '')} onClick={() => toggle(g)} aria-pressed={sel.includes(g)}>{g}</button>
        ))}
      </div>
      <label className="field">
        Artistas favoritos (separados por vírgulas)
        <input value={artists} onChange={(e) => setArtists(e.target.value)} placeholder="ex: Dua Lipa, Kendrick Lamar, Coldplay" />
      </label>
      <div className="actions">
        <button className="cta" onClick={() => s.setPrefs({ genres: sel, artists: artists.split(',').map((a) => a.trim()).filter(Boolean) })}>Começar</button>
        <button className="ghost" onClick={() => s.setPrefs({ genres: [], artists: [] })}>Saltar</button>
      </div>
    </div>
  );
}

// ---------------- Pesquisar ----------------
export function Search() {
  const s = useStore();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<{ big: AppTrack[]; indie: AppTrack[]; errors: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setRes(null); return; }
    const my = ++seq.current;
    const t = setTimeout(async () => {
      setBusy(true);
      const r = await s.search(term);
      if (my === seq.current) { setRes(r); setBusy(false); }
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  return (
    <div className="view">
      <h1>Pesquisar</h1>
      <div className="searchbox">
        <Icon n="search" />
        <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Artistas, músicas ou álbuns" aria-label="Pesquisar" />
      </div>
      {busy && <p className="empty">A procurar…</p>}
      {res && (
        <>
          {res.errors.map((e) => <p key={e} className="warn">{e}</p>)}
          <section>
            <h2>Músicas</h2>
            <TrackList list={res.big} context="search" empty="Nada encontrado." />
          </section>
          {(res.indie.length > 0 || !s.clientId) && (
            <section>
              <h2>Independentes (Jamendo)</h2>
              {s.clientId ? <TrackList list={res.indie} context="search" /> : <p className="empty">Ativa a Jamendo nas Definições para incluir artistas independentes.</p>}
            </section>
          )}
        </>
      )}
    </div>
  );
}

// ---------------- Biblioteca ----------------
export function Library({ openPl }: { openPl: (id: string) => void }) {
  const s = useStore();
  const [name, setName] = useState('');
  const likedList = by(s, [...s.liked].reverse());
  const recent = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (let i = s.events.length - 1; i >= 0 && out.length < 30; i--) {
      const e = s.events[i];
      if (e.type === 'play' && !seen.has(e.trackId)) { seen.add(e.trackId); out.push(e.trackId); }
    }
    return out;
  }, [s.events]);
  return (
    <div className="view">
      <h1>Biblioteca</h1>
      <section>
        <h2>Playlists</h2>
        <form className="inline" onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; const p = await s.createPlaylist(name.trim()); setName(''); openPl(p.id); }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome da nova playlist" aria-label="Nome da nova playlist" />
          <button className="cta small" type="submit"><Icon n="plus" size={18} /> Criar</button>
        </form>
        <ul className="pls">
          {s.playlists.map((p) => {
            const first = s.tracks.get(p.trackIds[0]);
            return (
              <li key={p.id}>
                <button onClick={() => openPl(p.id)}>
                  <Cover t={first} size={56} />
                  <span className="meta"><span className="ttl">{p.name}</span><span className="sub">{p.trackIds.length} músicas</span></span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <section>
        <h2>Gostos <small>{likedList.length}</small></h2>
        <TrackList list={likedList} context="library" empty="Toca no coração de uma música para a guardares aqui." />
      </section>
      <section>
        <h2>Ouvidas recentemente</h2>
        <TrackList list={by(s, recent)} context="library" empty="Ainda não ouviste nada." />
      </section>
    </div>
  );
}

export function PlaylistView({ id, back }: { id: string; back: () => void }) {
  const s = useStore();
  const p = s.playlists.find((x) => x.id === id);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  if (!p) return <div className="view"><p className="empty">Playlist não encontrada.</p><button className="ghost" onClick={back}>Voltar</button></div>;
  const list = by(s, p.trackIds);
  const sim = list.length ? s.recommend(8, list.slice(-5).map((t) => t.id)) : [];
  return (
    <div className="view">
      <button className="ghost" onClick={back}>← Biblioteca</button>
      <header className="plhead">
        <Cover t={list[0]} size={120} />
        <div>
          {editing ? (
            <form onSubmit={(e) => { e.preventDefault(); const v = (e.currentTarget.elements.namedItem('n') as HTMLInputElement).value.trim(); if (v) s.renamePlaylist(p.id, v); setEditing(false); }}>
              <input name="n" defaultValue={p.name} autoFocus aria-label="Nome" />
            </form>
          ) : <h1 onDoubleClick={() => setEditing(true)}>{p.name}</h1>}
          <p>{list.length} músicas</p>
          <div className="actions">
            <button className="cta" disabled={!list.length} onClick={() => s.playList(p.trackIds, 0, 'playlist')}><Icon n="play" /> Tocar</button>
            <button className="ghost" disabled={!list.length} onClick={() => { const ids = [...p.trackIds].sort(() => Math.random() - 0.5); s.playList(ids, 0, 'playlist'); }}>Aleatório</button>
            <button className="ghost" onClick={() => setEditing(true)}>Mudar nome</button>
            {confirm ? (
              <>
                <button className="danger" onClick={() => { s.deletePlaylist(p.id); back(); }}>Apagar mesmo</button>
                <button className="ghost" onClick={() => setConfirm(false)}>Cancelar</button>
              </>
            ) : <button className="ghost" onClick={() => setConfirm(true)}>Apagar</button>}
          </div>
        </div>
      </header>
      <TrackList list={list} context="playlist" empty="Adiciona músicas pelo menu ⋮ de qualquer música." extraMenu={(_, i) => [{ label: 'Remover desta playlist', act: () => s.removeFromPlaylist(p.id, i) }]} />
      {sim.length > 0 && (
        <section>
          <h2>Sugestões para esta playlist</h2>
          <TrackList list={by(s, sim.map((r) => r.trackId))} context="radio" reasons={new Map(sim.map((r) => [r.trackId, r.reason ?? '']))}
            extraMenu={(t) => [{ label: `Adicionar a “${p.name}”`, act: () => s.addToPlaylist(p.id, t.id) }]} />
        </section>
      )}
    </div>
  );
}

// ---------------- Definições ----------------
export function Settings() {
  const s = useStore();
  const [jid, setJid] = useState(s.clientId);
  const [sid, setSid] = useState(s.spotifyId);
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const plays = s.events.filter((e) => e.type === 'play').length;
  const skips = s.events.filter((e) => e.type === 'skip').length;
  return (
    <div className="view settings">
      <h1>Definições</h1>

      <section className="panel">
        <h2>Spotify Premium: faixas completas</h2>
        <p>Sem Spotify, as músicas de artistas grandes tocam 30 segundos (pré-visualização da Deezer). Com uma conta Premium tocam completas, aqui na app, sem anúncios. Funciona só no browser do computador (Chrome, Edge, Firefox ou Safari): o Spotify não permite este leitor em telemóveis, por isso no telemóvel as músicas de artistas grandes tocam 30 s e a Jamendo toca completa.</p>
        <p className="status">Estado: <b>{{ off: 'não ligado', connecting: 'a ligar…', ready: 'ligado', error: 'erro (verifica a conta Premium)', unsupported: 'indisponível neste dispositivo (só no computador)' }[s.spotify]}</b></p>
        <details>
          <summary>Como obter o Client ID do Spotify (uma vez, 3 minutos)</summary>
          <ol>
            <li>Abre <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer">developer.spotify.com/dashboard</a> e entra com a tua conta Premium.</li>
            <li>Carrega em “Create app”. Nome: Música. Em “Redirect URIs” cola este endereço:
              <code className="copy">{redirectUri()}</code>
              <button className="ghost small" onClick={() => navigator.clipboard?.writeText(redirectUri()).then(() => setCopied(true)).catch(() => {})}>{copied ? 'Copiado' : 'Copiar'}</button>
            </li>
            <li>Marca “Web API” e “Web Playback SDK”, aceita os termos e guarda.</li>
            <li>Copia o “Client ID” e cola-o aqui em baixo.</li>
          </ol>
        </details>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); s.setSpotifyId(sid); }}>
          <input value={sid} onChange={(e) => setSid(e.target.value)} placeholder="Client ID do Spotify" aria-label="Client ID do Spotify" />
          <button className="ghost" type="submit">Guardar</button>
        </form>
        <div className="actions">
          {s.spotify === 'ready' || s.spotify === 'connecting' ? (
            <button className="ghost" onClick={s.disconnectSpotify}>Desligar Spotify</button>
          ) : (
            <button className="cta" disabled={!s.spotifyId} onClick={s.connectSpotify}>Ligar Spotify</button>
          )}
        </div>
      </section>

      <section className="panel">
        <h2>Jamendo: música independente completa</h2>
        <p>Milhares de artistas independentes com licença Creative Commons, sempre completos e grátis. Cria uma conta em <a href="https://devportal.jamendo.com" target="_blank" rel="noreferrer">devportal.jamendo.com</a>, cria uma app e cola o Client ID.</p>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); s.setClientId(jid); }}>
          <input value={jid} onChange={(e) => setJid(e.target.value)} placeholder="Client ID da Jamendo" aria-label="Client ID da Jamendo" />
          <button className="ghost" type="submit">Guardar</button>
        </form>
      </section>

      <section className="panel">
        <h2>Recomendações</h2>
        <label className="switch">
          <input type="checkbox" checked={s.autoplay} onChange={(e) => s.setAutoplay(e.target.checked)} />
          Continuar a tocar músicas recomendadas quando a fila acaba
        </label>
        <p>Já ouviste {plays} músicas e saltaste {skips}. Cada gosto, salto e música ouvida até ao fim afina as sugestões.</p>
        <p>Géneros escolhidos: {s.prefs.genres.join(', ') || 'nenhum'}. Artistas: {s.prefs.artists.join(', ') || 'nenhum'}.</p>
        <div className="actions">
          <button className="ghost" onClick={() => { s.setPrefs({ genres: [], artists: [] }); localStorage.setItem('musica:onboarded', 'false'); location.hash = 'inicio'; location.reload(); }}>Escolher gostos de novo</button>
          {confirm ? (
            <>
              <button className="danger" onClick={() => { s.clearHistory(); setConfirm(false); }}>Apagar histórico</button>
              <button className="ghost" onClick={() => setConfirm(false)}>Cancelar</button>
            </>
          ) : <button className="ghost" onClick={() => setConfirm(true)}>Apagar histórico de audição</button>}
        </div>
      </section>

      <section className="panel">
        <h2>Sobre</h2>
        <p>Sem anúncios e sem contas. O teu histórico fica só neste dispositivo. Catálogo e pré-visualizações: Deezer. Faixas completas: Spotify (com a tua conta) e Jamendo (Creative Commons).</p>
      </section>
    </div>
  );
}
