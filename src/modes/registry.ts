import type { MusicMode } from './modeTypes';

// Cada pasta src/modes/<id>/index.ts que exporte `mode` aparece automaticamente.
const found = import.meta.glob<{ mode?: MusicMode }>('./*/index.ts', { eager: true });
const ORDER = ['estudo', 'treino', 'conducao', 'festa', 'descoberta', 'humor', 'dormir'];
export const MODES: MusicMode[] = Object.values(found)
  .map((m) => m.mode)
  .filter((m): m is MusicMode => !!m)
  .sort((a, b) => (ORDER.indexOf(a.id) + 99) % 99 - (ORDER.indexOf(b.id) + 99) % 99);
