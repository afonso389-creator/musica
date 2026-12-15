// Modo de treino: músicas enérgicas e com ritmo rápido, que acompanham o exercício.
import type { MusicMode } from '../modeTypes';
import { WorkoutMode, LISTEN_CONTEXT } from './WorkoutMode';

export const mode: MusicMode = {
  id: 'treino',
  label: 'Treino',
  emoji: '🏃',
  description: 'Música enérgica no ritmo do teu exercício: corrida, ginásio, HIIT e mais.',
  listenContext: LISTEN_CONTEXT,
  accent: '#ff5a36',
  Component: WorkoutMode,
};

export * from './types';
export * from './presets';
export * from './workoutFilter';
export * from './workoutQueue';
export * from './sources';
export * as intervals from './intervals';
