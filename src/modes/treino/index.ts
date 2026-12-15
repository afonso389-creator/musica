// Modo de treino: músicas enérgicas e com ritmo rápido, que acompanham o exercício.
import type { MusicMode } from '../modeTypes';
import { WorkoutMode } from './WorkoutMode';
import { workoutSession, LISTEN_CONTEXT } from './workoutSession';

export const mode: MusicMode & {
  /** Extra opcional: a app chama-o quando sai do modo sem passar pelo ecrã (pára intervalos, repõe volume, não pausa). */
  onDeactivate(): void;
} = {
  id: 'treino',
  label: 'Treino',
  emoji: '🏃',
  description: 'Música enérgica no ritmo do teu exercício: corrida, ginásio, HIIT e mais.',
  listenContext: LISTEN_CONTEXT,
  accent: '#ff5a36',
  Component: WorkoutMode,
  onDeactivate: () => workoutSession.deactivate(),
};

export * from './types';
export * from './presets';
export * from './workoutFilter';
export * from './workoutQueue';
export * from './sources';
export * from './workoutSession';
export * as intervals from './intervals';
