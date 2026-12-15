import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { Icon } from './icons';
import { Cover, SourceBadge, fmt } from './TrackRow';

function Seek() {
  const s = useStore();
  const dur = s.duration || s.current?.durationSec || 0;
  return (
    <div className="seek">
      <span>{fmt(s.position)}</span>
      <input type="range" min={0} max={dur || 1} step={0.5} value={Math.min(s.position, dur || 1)} onChange={(e) => s.seek(Number(e.target.value))} aria-label="Posição" />
      <span>{fmt(dur)}</span>
    </div>
  );
}

function Controls({ big }: { big?: boolean }) {
  const s = useStore();
  const sz = big ? 34 : 26;
  return (
    <div className={'controls' + (big ? ' big' : '')}>
      <button className="ib" onClick={s.prev} aria-label="Anterior"><Icon n="prev" size={sz} /></button>
      <button className={'playbtn' + (s.loading ? ' busy' : '')} onClick={s.toggle} aria-label={s.playing ? 'Pausa' : 'Tocar'}>
        <Icon n={s.playing ? 'pause' : 'play'} size={sz} />
      </button>
      <button className="ib" onClick={s.next} aria-label="Seguinte"><Icon n="next" size={sz} /></button>
    </div>
  );
}

export function PlayerBar({ onExpand, onQueue }: { onExpand: () => void; onQueue: () => void }) {
  const s = useStore();
  const t = s.current;
  if (!t) return null;
  const liked = s.liked.has(t.id);
  const dur = s.duration || t.durationSec || 1;
  return (
    <div className="bar">
      <div className="barprog" style={{ width: `${(s.position / dur) * 100}%` }} />
      <button className="barinfo" onClick={onExpand} aria-label="Abrir ecrã A tocar">
        <Cover t={t} size={52} />
        <span className="meta">
          <span className="ttl">{t.title}</span>
          <span className="sub"><SourceBadge t={t} />{t.artist}</span>
        </span>
      </button>
      <button className={'ib' + (liked ? ' on' : '')} onClick={() => s.toggleLike(t.id)} aria-label="Gosto" aria-pressed={liked}><Icon n={liked ? 'heart' : 'heartO'} /></button>
      <Controls />
      <div className="barright">
        <Seek />
        <label className="vol"><Icon n="vol" size={18} /><input type="range" min={0} max={1} step={0.01} value={s.volume} onChange={(e) => s.setVolume(Number(e.target.value))} aria-label="Volume" /></label>
        <button className="ib" onClick={onQueue} aria-label="Fila"><Icon n="queue" /></button>
      </div>
    </div>
  );
}

export function NowPlaying({ close, onQueue }: { close: () => void; onQueue: () => void }) {
  const s = useStore();
  const t = s.current;
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [close]);
  if (!t) return null;
  const item = s.queue[s.index];
  const liked = s.liked.has(t.id);
  return (
    <div className="np" role="dialog" aria-label="A tocar">
      <div className="npbg" style={t.artworkUrl ? { backgroundImage: `url("${t.artworkUrl}")` } : undefined} />
      <div className="npin">
        <div className="nptop">
          <button className="ib" onClick={close} aria-label="Fechar"><Icon n="down" size={30} /></button>
          <span>{s.engineKind === 'spotify' ? 'A tocar via Spotify' : t.source === 'jamendo' ? 'Jamendo · Creative Commons' : 'Pré-visualização · Deezer'}</span>
          <button className="ib" onClick={onQueue} aria-label="Fila"><Icon n="queue" /></button>
        </div>
        <Cover t={t} size={320} />
        <div className="npmeta">
          <div>
            <h1>{t.title}</h1>
            <p>{t.artist}{t.album ? ` · ${t.album}` : ''}</p>
            {item?.reason && <p className="why">{item.reason}</p>}
          </div>
          <button className={'ib' + (liked ? ' on' : '')} onClick={() => s.toggleLike(t.id)} aria-label="Gosto" aria-pressed={liked}><Icon n={liked ? 'heart' : 'heartO'} size={30} /></button>
        </div>
        <Seek />
        <Controls big />
        <div className="npacts">
          <button className="ghost" onClick={() => s.startRadio(t.id)}><Icon n="radio" size={18} /> Rádio</button>
          <button className="ghost" onClick={() => s.dislike(t.id)}><Icon n="ban" size={18} /> Não gosto</button>
          {t.shareUrl && <a className="ghost" href={t.shareUrl} target="_blank" rel="noreferrer">Abrir na {t.source === 'jamendo' ? 'Jamendo' : 'Deezer'}</a>}
        </div>
        {t.source === 'deezer' && s.engineKind === 'audio' && (
          <p className="hint">Estás a ouvir 30 s. Liga o Spotify Premium nas Definições para ouvir as músicas completas.</p>
        )}
      </div>
    </div>
  );
}

export function QueuePanel({ close }: { close: () => void }) {
  const s = useStore();
  const [showPast, setShowPast] = useState(false);
  const start = showPast ? 0 : Math.max(0, s.index);
  return (
    <aside className="queue" aria-label="Fila">
      <div className="qhead">
        <h2>Fila</h2>
        <button className="ib" onClick={close} aria-label="Fechar fila"><Icon n="close" /></button>
      </div>
      <label className="switch small"><input type="checkbox" checked={s.autoplay} onChange={(e) => s.setAutoplay(e.target.checked)} /> Autoplay com recomendações</label>
      {s.index > 0 && <button className="link" onClick={() => setShowPast((x) => !x)}>{showPast ? 'Esconder anteriores' : 'Mostrar anteriores'}</button>}
      <ol>
        {s.queue.slice(start).map((q, k) => {
          const i = start + k;
          const t = s.tracks.get(q.trackId);
          if (!t) return null;
          return (
            <li key={i} className={i === s.index ? 'cur' : i < s.index ? 'past' : ''}>
              <button className="rowmain" onClick={() => s.jump(i)}>
                <Cover t={t} size={40} />
                <span className="meta"><span className="ttl">{t.title}</span><span className="sub">{t.artist}{q.reason ? <em> · {q.reason}</em> : null}</span></span>
              </button>
              {i !== s.index && <button className="ib" onClick={() => s.removeFromQueue(i)} aria-label="Remover da fila"><Icon n="close" size={18} /></button>}
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
