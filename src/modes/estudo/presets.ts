import type { StudyPreset, StudyPresetId } from './types';

export const PRESETS: Record<StudyPresetId, StudyPreset> = {
  misto: {
    id: 'misto', label: 'Misto', emoji: '📚',
    tags: [],
    jamendoTags: ['lofi', 'ambient', 'classical', 'piano', 'chillout', 'instrumental'],
    playlistQueries: ['study music instrumental', 'deep focus', 'musica para estudar'],
  },
  lofi: {
    id: 'lofi', label: 'Lo-fi', emoji: '🎧',
    tags: ['lofi', 'chillhop', 'jazzhop', 'downtempo', 'chillout', 'beats'],
    jamendoTags: ['lofi', 'chillhop', 'downtempo', 'chillout'],
    playlistQueries: ['lofi study', 'lofi beats to study', 'chillhop study'],
  },
  classica: {
    id: 'classica', label: 'Clássica', emoji: '🎻',
    tags: ['classical', 'baroque', 'orchestral', 'strings', 'neoclassical', 'chamber', 'symphonic'],
    jamendoTags: ['classical', 'baroque', 'orchestral', 'neoclassical'],
    playlistQueries: ['classical study', 'classical focus', 'baroque study'],
  },
  ambiente: {
    id: 'ambiente', label: 'Ambiente', emoji: '🌫️',
    tags: ['ambient', 'drone', 'newage', 'atmospheric', 'meditation', 'soundscape', 'nature', 'cinematic'],
    jamendoTags: ['ambient', 'atmospheric', 'newage', 'meditation'],
    playlistQueries: ['ambient focus', 'ambient study', 'brain food ambient'],
  },
  piano: {
    id: 'piano', label: 'Piano', emoji: '🎹',
    tags: ['piano', 'solo piano', 'neoclassical', 'minimal'],
    jamendoTags: ['piano'],
    playlistQueries: ['peaceful piano', 'piano study', 'calm piano'],
  },
  jazz: {
    id: 'jazz', label: 'Jazz suave', emoji: '🎷',
    tags: ['jazz', 'smooth jazz', 'bossanova', 'cool jazz', 'jazzhop'],
    jamendoTags: ['jazz', 'smoothjazz', 'bossanova'],
    playlistQueries: ['jazz for studying', 'coffee jazz', 'instrumental jazz study'],
  },
};

export const PRESET_LIST: StudyPreset[] = Object.values(PRESETS);
