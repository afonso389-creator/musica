import type { SleepPreset, SleepPresetId } from './types';

export const PRESETS: Record<SleepPresetId, SleepPreset> = {
  misto: {
    id: 'misto', label: 'Misto', emoji: '🌙',
    tags: [],
    jamendoTags: ['ambient', 'relaxation', 'piano', 'newage', 'meditation', 'sleep'],
    playlistQueries: ['sleep music', 'deep sleep', 'musica para dormir'],
  },
  ambiente: {
    id: 'ambiente', label: 'Ambiente', emoji: '🌌',
    tags: ['ambient', 'drone', 'soundscape', 'atmospheric', 'newage', 'meditation', 'space'],
    jamendoTags: ['ambient', 'drone', 'atmospheric', 'newage'],
    playlistQueries: ['ambient sleep', 'sleep ambient drone', 'ambiente relaxante dormir'],
  },
  piano: {
    id: 'piano', label: 'Piano', emoji: '🎹',
    tags: ['piano', 'solo piano'],
    jamendoTags: ['piano'],
    playlistQueries: ['sleep piano', 'peaceful piano sleep', 'piano para dormir'],
  },
  natureza: {
    id: 'natureza', label: 'Natureza', emoji: '🌧️',
    tags: ['nature', 'rain', 'ocean', 'waves', 'forest', 'birds', 'water', 'field recording'],
    jamendoTags: ['nature', 'rain', 'ocean', 'fieldrecording'],
    playlistQueries: ['rain sounds sleep', 'nature sounds sleep', 'sons da natureza dormir'],
  },
  classica: {
    id: 'classica', label: 'Clássica', emoji: '🎻',
    tags: ['classical', 'neoclassical', 'chamber', 'strings', 'lullaby'],
    jamendoTags: ['classical', 'neoclassical', 'lullaby'],
    playlistQueries: ['classical sleep', 'lullaby classical', 'musica classica para dormir'],
  },
};

export const PRESET_LIST: SleepPreset[] = Object.values(PRESETS);
