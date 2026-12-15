import { useEffect, useState } from 'react';
import { StoreProvider, useStore } from './lib/store';
import { Icon, type IconName } from './ui/icons';
import { NowPlaying, PlayerBar, QueuePanel } from './ui/Player';
import { Home, Library, PlaylistView, Search, Settings } from './ui/Views';
import { ModePage, ModesView, ModeWatcher } from './modes/ModesView';
import './App.css';

const NAV: { id: string; label: string; icon: IconName }[] = [
  { id: 'inicio', label: 'Início', icon: 'home' },
  { id: 'pesquisar', label: 'Pesquisar', icon: 'search' },
  { id: 'modos', label: 'Modos', icon: 'modes' },
  { id: 'biblioteca', label: 'Biblioteca', icon: 'lib' },
  { id: 'definicoes', label: 'Definições', icon: 'cog' },
];

function useHash() {
  const read = () => location.hash.slice(1) || 'inicio';
  const [h, setH] = useState(read);
  useEffect(() => {
    const f = () => setH(read());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return [h, (v: string) => { location.hash = v; }] as const;
}

function Shell() {
  const s = useStore();
  const [view, go] = useHash();
  const [np, setNp] = useState(false);
  const [q, setQ] = useState(false);
  useEffect(() => { setNp(false); if (window.innerWidth < 900) setQ(false); }, [view]);

  useEffect(() => {
    if (!s.notice) return;
    const t = setTimeout(s.dismiss, 2600);
    return () => clearTimeout(t);
  }, [s.notice]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') { e.preventDefault(); s.toggle(); }
      if (e.key === 'ArrowRight' && e.shiftKey) s.next();
      if (e.key === 'ArrowLeft' && e.shiftKey) s.prev();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [s]);

  const base = view.split('-')[0];
  let page;
  if (view.startsWith('playlist-')) page = <PlaylistView id={view.slice(9)} back={() => go('biblioteca')} />;
  else if (view.startsWith('modo-')) page = <ModePage id={view.slice(5)} back={() => go('modos')} />;
  else if (base === 'modos') page = <ModesView go={go} />;
  else if (base === 'pesquisar') page = <Search />;
  else if (base === 'biblioteca') page = <Library openPl={(id) => go('playlist-' + id)} />;
  else if (base === 'definicoes') page = <Settings />;
  else page = <Home go={go} />;

  return (
    <div className={'app' + (s.current ? ' hasbar' : '') + (q ? ' hasq' : '')}>
      <nav className="side" aria-label="Navegação">
        <div className="brand"><span className="logo" aria-hidden="true" />Música</div>
        {NAV.map((n) => (
          <a key={n.id} href={'#' + n.id} className={base === n.id || (n.id === 'biblioteca' && base === 'playlist') || (n.id === 'modos' && base === 'modo') ? 'on' : ''}>
            <Icon n={n.icon} /> <span>{n.label}</span>
          </a>
        ))}
        <p className="noads">Sem anúncios. Nunca.</p>
      </nav>
      <main>{s.ready ? page : <div className="view"><p className="empty">A carregar…</p></div>}</main>
      {q && <QueuePanel close={() => setQ(false)} />}
      <PlayerBar onExpand={() => setNp(true)} onQueue={() => setQ((x) => !x)} />
      {np && <NowPlaying close={() => setNp(false)} onQueue={() => { setNp(false); setQ(true); }} />}
      {(s.error || s.notice) && (
        <div className={'toast' + (s.error ? ' err' : '')} role="status">
          {s.error ?? s.notice}
          <button className="ib" onClick={s.dismiss} aria-label="Fechar"><Icon n="close" size={16} /></button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <ModeWatcher />
      <Shell />
    </StoreProvider>
  );
}
