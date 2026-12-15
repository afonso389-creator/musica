// Modo dormir: música calma + temporizador que baixa o volume e para a música.
import type { MusicMode } from '../modeTypes';
import { SleepMode } from './SleepMode';

export const mode: MusicMode = {
  id: 'dormir',
  label: 'Dormir',
  emoji: '🌙',
  description: 'Música calma para adormecer, com temporizador que baixa o volume e desliga sozinho.',
  listenContext: 'sleep',
  accent: '#5b5fc7',
  Component: SleepMode,
};

export * from './types';
export * from './presets';
export * from './sleepFilter';
export * from './sleepQueue';
export * from './sleepTimer';
export * from './sources';
export { SleepSession } from './sleepSession';
