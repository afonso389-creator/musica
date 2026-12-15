// Modo Descoberta: só artistas que nunca ouviste, ordenados pelo teu gosto.
import type { MusicMode } from '../modeTypes';
import { DiscoveryMode, LISTEN_CONTEXT } from './DiscoveryMode';

export const mode: MusicMode = {
  id: 'descoberta',
  label: 'Descoberta',
  emoji: '🧭',
  description: 'Só artistas que nunca ouviste, escolhidos a pensar no teu gosto.',
  listenContext: LISTEN_CONTEXT,
  accent: '#22c55e',
  Component: DiscoveryMode,
};

export * from './artists';
export * from './discoveryQueue';
export * from './sources';
