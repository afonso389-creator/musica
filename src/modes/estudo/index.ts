import type { MusicMode } from '../modeTypes';
import { StudyMode } from './StudyMode';
import { LISTEN_CONTEXT, studySession } from './studySession';

export const mode: MusicMode = {
  id: 'estudo',
  label: 'Estudo',
  description: 'Música calma e sem voz para te concentrares, com temporizador Pomodoro.',
  listenContext: LISTEN_CONTEXT,
  accent: '#6c8cff',
  Component: StudyMode,
  // A app chama isto quando outra reprodução/modo toma conta: pára o Pomodoro sem pausar a música nova.
  onDeactivate: () => studySession.end(false),
};

export { studyScore, filterForStudy } from './studyFilter';
export { studyQueue } from './studyQueue';
export { loadStudyCandidates, jamendoStudyParams } from './loader';
export { studySession, StudySession } from './studySession';
