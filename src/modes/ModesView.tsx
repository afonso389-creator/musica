import { useEffect, useRef } from 'react';
import { MODES } from './registry';
import { useModeHost } from './host';
import { useStore } from '../lib/store';
import './modes.css';

export function ModesView({ go }: { go: (v: string) => void }) {
  const s = useStore();
  return (
    <div className="view">
      <h1>Modos</h1>
      <p className="empty">Música escolhida para o que estás a fazer, afinada pelo teu gosto.</p>
      <div className="modegrid">
        {MODES.map((m) => (
          <button key={m.id} className={'modecard' + (s.activeMode === m.id ? ' on' : '')} style={{ ['--mc' as string]: m.accent }} onClick={() => go('modo-' + m.id)}>
            <span className="mname">{m.label}</span>
            <span className="mdesc">{m.description}</span>
            {s.activeMode === m.id && <span className="mlive">A tocar</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ModePage({ id, back }: { id: string; back: () => void }) {
  const s = useStore();
  const host = useModeHost();
  const m = MODES.find((x) => x.id === id);
  if (!m) return <div className="view"><p className="empty">Modo não encontrado.</p><button className="ghost" onClick={back}>Voltar</button></div>;
  const C = m.Component;
  return (
    <div className="modepage" style={{ ['--mc' as string]: m.accent, ['--mode-accent' as string]: m.accent }}>
      <div className="view modeback"><button className="ghost" onClick={back}>← Modos</button></div>
      <C host={host} active={s.activeMode === m.id} setActive={(a) => { s.setActiveMode(a ? m.id : s.activeMode === m.id ? null : s.activeMode); if (!a) s.setVolumeMultiplier(1); }} />
    </div>
  );
}

/** Avisa o modo quando deixa de estar ativo (ex.: o utilizador tocou outra coisa). */
export function ModeWatcher() {
  const { activeMode } = useStore();
  const prev = useRef<string | null>(null);
  useEffect(() => {
    const was = prev.current;
    prev.current = activeMode;
    if (was && was !== activeMode) MODES.find((m) => m.id === was)?.onDeactivate?.();
  }, [activeMode]);
  return null;
}
