import type { DrivePreset, DrivePresetId } from './types';

export const PRESETS: Record<DrivePresetId, DrivePreset> = {
  misto: { id: 'misto', label: 'Misto', emoji: '🚗', tags: [], jamendoTags: ['pop', 'rock', 'electronic', 'funk', 'dance'], playlistQueries: ["road trip", "driving songs", "sing along hits"] },
  pop: { id: 'pop', label: 'Pop', emoji: '🎤', tags: ['pop', 'dance pop', 'electropop', 'synthpop', 'indie pop', 'kpop'], jamendoTags: ['pop', 'dance', 'electropop'], deezerChartGenre: 'Pop', playlistQueries: ["pop hits", "pop road trip"] },
  rock: { id: 'rock', label: 'Rock', emoji: '🎸', tags: ['rock', 'indie rock', 'alternative', 'punk', 'pop rock', 'classic rock', 'metal'], jamendoTags: ['rock', 'indie', 'punk'], deezerChartGenre: 'Rock', playlistQueries: ["rock driving", "classic rock road trip"] },
  retro: { id: 'retro', label: 'Clássicos', emoji: '📻', tags: ['80s', '90s', '70s', 'disco', 'classic rock', 'oldies', 'retro', 'funk', 'soul'], jamendoTags: ['80s', 'disco', 'retro', 'funk'], playlistQueries: ["80s hits", "90s hits", "classic road trip"], yearRange: [1965, 2005] },
  eletronica: { id: 'eletronica', label: 'Eletrónica', emoji: '⚡', tags: ['electronic', 'house', 'edm', 'dance', 'synthwave', 'techno', 'electropop', 'dnb'], jamendoTags: ['electronic', 'house', 'synthwave', 'dance'], deezerChartGenre: 'Electro', playlistQueries: ["dance hits", "electronic driving"] },
  portuguesa: { id: 'portuguesa', label: 'Portuguesa', emoji: '🇵🇹', tags: ['portuguese', 'musica portuguesa', 'pop portugues', 'kizomba', 'pimba', 'portugal', 'mpb', 'brazilian'], jamendoTags: ['portuguese', 'brazilian'], playlistQueries: ["musica portuguesa", "portugal hits", "kizomba"] },
};

export const PRESET_LIST: DrivePreset[] = Object.values(PRESETS);
