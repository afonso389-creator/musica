import type { WorkoutPreset, WorkoutPresetId } from './types';

export const PRESETS: Record<WorkoutPresetId, WorkoutPreset> = {
  misto: {
    id: 'misto', label: 'Misto', emoji: '🔥', bpm: [120, 175],
    tags: [],
    jamendoTags: ['workout', 'electronic', 'rock', 'dance', 'hiphop', 'energetic'],
    playlistQueries: ['workout', 'gym motivation', 'musica para treinar'],
  },
  corrida: {
    id: 'corrida', label: 'Corrida', emoji: '🏃', bpm: [150, 180],
    tags: ['running', 'edm', 'electronic', 'dnb', 'house', 'pop', 'rock', 'dance', 'trance'],
    jamendoTags: ['running', 'electronic', 'dance', 'drumnbass', 'trance'],
    playlistQueries: ['running 170 bpm', 'running motivation', 'musica para correr'],
  },
  ginasio: {
    id: 'ginasio', label: 'Ginásio', emoji: '🏋️', bpm: [115, 150],
    tags: ['hiphop', 'trap', 'rock', 'metal', 'gym', 'workout', 'phonk', 'edm', 'dubstep'],
    jamendoTags: ['hiphop', 'rock', 'metal', 'trap', 'dubstep'],
    playlistQueries: ['beast mode gym', 'gym hip hop', 'workout rock'],
  },
  hiit: {
    id: 'hiit', label: 'HIIT', emoji: '⚡', bpm: [135, 180],
    tags: ['edm', 'dnb', 'dubstep', 'hardstyle', 'electronic', 'techno', 'metal', 'phonk', 'workout'],
    jamendoTags: ['electronic', 'drumnbass', 'dubstep', 'techno', 'hardstyle'],
    playlistQueries: ['hiit workout', 'cardio edm', 'tabata music'],
  },
  ciclismo: {
    id: 'ciclismo', label: 'Ciclismo', emoji: '🚴', bpm: [120, 145],
    tags: ['house', 'techno', 'edm', 'electronic', 'trance', 'dance', 'rock'],
    jamendoTags: ['house', 'techno', 'trance', 'electronic'],
    playlistQueries: ['spinning', 'cycling workout', 'indoor cycling'],
  },
  caminhada: {
    id: 'caminhada', label: 'Caminhada', emoji: '🚶', bpm: [105, 130],
    tags: ['pop', 'funk', 'indie', 'rock', 'dance', 'disco', 'reggaeton', 'afrobeat'],
    jamendoTags: ['pop', 'funk', 'indie', 'disco'],
    playlistQueries: ['walking music', 'power walk', 'upbeat pop'],
  },
};

export const PRESET_LIST: WorkoutPreset[] = Object.values(PRESETS);
