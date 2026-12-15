import type { MusicMode } from '../modeTypes';
import { MoodMode } from './MoodMode';
import { LISTEN_CONTEXT } from './session';

export const mode: MusicMode = {
  id: 'humor',
  label: 'Humor',
  emoji: '🎭',
  description: 'Escolhe como te sentes e a música adapta-se, ou leva-te para outro humor.',
  listenContext: LISTEN_CONTEXT,
  accent: '#e0457b',
  Component: MoodMode,
};

export * from './types';
export * from './moods';
export * from './moodFilter';
export * from './moodQueue';
export * from './sources';
export * from './session';
