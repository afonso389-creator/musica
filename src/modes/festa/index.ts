// Modo festa: export `mode` segue a interface comum (../modeTypes.ts).
import type { MusicMode } from '../modeTypes';
import { PartyMode } from './PartyMode';

export const mode: MusicMode = {
  id: 'festa',
  label: 'Festa',
  emoji: '🎉',
  description: 'Êxitos para dançar, música sem parar e pedidos dos convidados.',
  listenContext: 'party',
  accent: '#ff3d8b',
  Component: PartyMode,
};

export * from './types';
export * from './presets';
export * from './partyFilter';
export * from './partyQueue';
export * from './gather';
export * from './partySession';
