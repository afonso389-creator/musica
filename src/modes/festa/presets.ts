import type { PartyPreset, PartyPresetId } from './types';

export const PRESETS: Record<PartyPresetId, PartyPreset> = {
  misto: {
    id: 'misto', label: 'Misto', emoji: '🎉',
    tags: ['pop', 'dance', 'electronic', 'house', 'latin', 'reggaeton', 'hiphop', 'rnb', 'funk', 'disco', 'party'],
    jamendoTags: ['pop', 'dance', 'electronic', 'party', 'funk'],
    playlistQueries: ['party hits', 'festa', 'top hits'],
    deezerChartGenres: [],
  },
  pop: {
    id: 'pop', label: 'Pop', emoji: '🎤',
    tags: ['pop', 'dancepop', 'electropop', 'kpop', 'synthpop'],
    jamendoTags: ['pop', 'dancepop', 'electropop'],
    playlistQueries: ['pop party', 'pop hits'],
    deezerChartGenres: ['Pop'],
  },
  danca: {
    id: 'danca', label: 'Dança', emoji: '🪩',
    tags: ['dance', 'electronic', 'edm', 'house', 'techno', 'disco', 'trance', 'club'],
    jamendoTags: ['dance', 'house', 'edm', 'electronic', 'disco'],
    playlistQueries: ['dance party', 'house party', 'edm hits'],
    deezerChartGenres: ['Dance', 'Electro'],
  },
  latino: {
    id: 'latino', label: 'Latino', emoji: '💃',
    tags: ['latin', 'reggaeton', 'salsa', 'bachata', 'cumbia', 'merengue', 'dembow'],
    jamendoTags: ['latin', 'reggaeton', 'salsa', 'cumbia'],
    playlistQueries: ['reggaeton party', 'latin party'],
    deezerChartGenres: ['Latin Music', 'Reggaeton'],
  },
  hiphop: {
    id: 'hiphop', label: 'Hip-hop', emoji: '🧢',
    tags: ['hiphop', 'rap', 'trap', 'rnb', 'drill', 'afrobeats'],
    jamendoTags: ['hiphop', 'rap', 'trap', 'rnb'],
    playlistQueries: ['hip hop party', 'rap hits'],
    deezerChartGenres: ['Rap/Hip Hop', 'R&B'],
  },
  retro: {
    id: 'retro', label: 'Anos 80–2000', emoji: '📼',
    tags: ['disco', 'pop', 'dance', 'funk', 'eurodance', '80s', '90s', '00s', 'retro'],
    jamendoTags: ['80s', '90s', 'disco', 'retro', 'funk'],
    playlistQueries: ['80s party', '90s party', '2000s party'],
    deezerChartGenres: [],
    years: [1978, 2009],
  },
  lusofonia: {
    id: 'lusofonia', label: 'Português', emoji: '🇵🇹',
    tags: ['kizomba', 'kuduro', 'funk', 'pimba', 'afrohouse', 'portuguese', 'brazilian', 'sertanejo', 'semba', 'tarraxinha'],
    jamendoTags: ['kizomba', 'kuduro', 'brazilian', 'portuguese'],
    playlistQueries: ['festa portuguesa', 'kizomba', 'funk brasil'],
    deezerChartGenres: ['Brazilian Music', 'African Music'],
  },
};

export const PRESET_LIST: PartyPreset[] = Object.values(PRESETS);
