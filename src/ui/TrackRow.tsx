import { useState } from 'react';
import type { AppTrack } from '../lib/db';
import { useStore } from '../lib/store';
import { Icon } from './icons';

export const fmt = (s: number) => {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};

export function Cover({ t, size = 48 }: { t?: AppTrack | null; size?: number }) {
  const [bad, setBad] = useState(false);
  const hue = t ? [...t.artist].reduce((a, c) => a + c.charCodeAt(0), 0) % 360 : 0;
  return (
    <div className="cover" style={{ width: size, height: size, background: `hsl(${hue} 45% 32%)` }}>
      {t?.artworkUrl && !bad ? <img src={t.artworkUrl} alt="" loading="lazy" onError={() => setBad(true)} /> : <span>{t?.artist.slice(0, 1)}</span>}
    </div>
  );
}

export function SourceBadge({ t }: { t: AppTrack }) {
  const s = useStore();
  if (t.source === 'jamendo') return <span className="badge indie" title="Música independente Creative Commons, faixa completa">Indie</span>;
  if (s.spotify === 'ready') return null;
  return <span className="badge" title="Pré-visualização de 30 s. Liga o Spotify Premium nas Definições para ouvir completa.">30 s</span>;
}

export function TrackRow({ t, onPlay, reason, extraMenu }: {
  t: AppTrack;
  onPlay: () => void;
  reason?: string;
  extraMenu?: { label: string; act: () => void }[];
}) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const isCur = s.current?.id === t.id;
  const liked = s.liked.has(t.id);
  const menu = [
    { label: 'Tocar a seguir', act: () => s.playNext(t.id) },
    { label: 'Adicionar à fila', act: () => s.addToQueue(t.id) },
    { label: 'Rádio desta música', act: () => s.startRadio(t.id) },
    ...s.playlists.map((p) => ({ label: `Adicionar a “${p.name}”`, act: () => s.addToPlaylist(p.id, t.id) })),
    { label: 'Nova playlist com esta música', act: () => s.createPlaylist(t.title, [t.id]) },
    ...(extraMenu ?? []),
    { label: 'Não gosto (não recomendar)', act: () => s.dislike(t.id) },
  ];
  return (
    <li className={'row' + (isCur ? ' cur' : '')}>
      <button className="rowmain" onClick={onPlay} aria-label={`Tocar ${t.title} de ${t.artist}`}>
        <Cover t={t} />
        <span className="meta">
          <span className="ttl">{t.title}</span>
          <span className="sub">
            <SourceBadge t={t} />
            {t.artist}
            {reason ? <em> · {reason}</em> : null}
          </span>
        </span>
      </button>
      <span className="dur">{fmt(t.durationSec)}</span>
      <button className={'ib' + (liked ? ' on' : '')} onClick={() => s.toggleLike(t.id)} aria-label={liked ? 'Remover dos gostos' : 'Gosto'} aria-pressed={liked}>
        <Icon n={liked ? 'heart' : 'heartO'} size={20} />
      </button>
      <span className="menuwrap">
        <button className="ib" onClick={() => setOpen((o) => !o)} aria-label="Mais opções" aria-expanded={open}>
          <Icon n="more" size={20} />
        </button>
        {open && (
          <>
            <div className="scrim" onClick={() => setOpen(false)} />
            <ul className="menu" role="menu">
              {menu.map((m) => (
                <li key={m.label}>
                  <button role="menuitem" onClick={() => { setOpen(false); m.act(); }}>{m.label}</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </span>
    </li>
  );
}

export function TrackList({ list, context, reasons, empty, extraMenu }: {
  list: AppTrack[];
  context: 'library' | 'search' | 'radio' | 'playlist';
  reasons?: Map<string, string>;
  empty?: string;
  extraMenu?: (t: AppTrack, i: number) => { label: string; act: () => void }[];
}) {
  const s = useStore();
  if (!list.length) return empty ? <p className="empty">{empty}</p> : null;
  const ids = list.map((t) => t.id);
  return (
    <ul className="list">
      {list.map((t, i) => (
        <TrackRow key={t.id + i} t={t} reason={reasons?.get(t.id)} onPlay={() => s.playList(ids, i, context, reasons)} extraMenu={extraMenu?.(t, i)} />
      ))}
    </ul>
  );
}
