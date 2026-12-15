import type { MusicMode } from '../modeTypes';
import { DrivingMode, LISTEN_CONTEXT } from './DrivingMode';

export const mode: MusicMode = {
  id: 'conducao',
  label: 'Condução',
  emoji: '🚗',
  description: 'Músicas animadas e conhecidas, com botões grandes e o ecrã sempre ligado.',
  listenContext: LISTEN_CONTEXT,
  accent: '#ff8a00',
  Component: DrivingMode,
};

export * from './types';
export * from './presets';
export * from './driveFilter';
export * from './driveQueue';
export * from './sources';
export * from './driveSession';
