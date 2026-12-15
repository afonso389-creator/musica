import type { MusicMode } from '../modeTypes';
import { StudyMode, LISTEN_CONTEXT } from './StudyMode';

export const mode: MusicMode = {
  id: 'estudo',
  label: 'Estudo',
  description: 'Música calma e sem voz para te concentrares, com temporizador Pomodoro.',
  listenContext: LISTEN_CONTEXT,
  accent: '#6c8cff',
  Component: StudyMode,
};

export { studyScore, filterForStudy } from './studyFilter';
export { studyQueue } from './studyQueue';
export { loadStudyCandidates, jamendoStudyParams } from './loader';
