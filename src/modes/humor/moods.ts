import type { Mood, MoodId } from './types';

// Valência: 0 = triste/sombrio, 1 = alegre. Energia: 0 = calmo, 1 = agitado.
export const MOODS: Record<MoodId, Mood> = {
  feliz: {
    id: 'feliz', label: 'Feliz', emoji: '😊', color: '#f5b700', hint: 'Música alegre e luminosa',
    valence: 0.85, energy: 0.65,
    tags: ['happy', 'upbeat', 'feel good', 'cheerful', 'fun', 'joyful', 'positive', 'summer', 'sunny', 'pop', 'funk', 'disco', 'reggae', 'ska'],
    avoidTags: ['sad', 'dark', 'melancholic', 'depressive', 'doom', 'funeral', 'gothic'],
    jamendoTags: ['happy', 'upbeat', 'positive', 'fun', 'pop'],
    jamendoSpeed: ['medium', 'high'],
    playlistQueries: ['happy hits', 'feel good songs', 'musicas felizes'],
  },
  triste: {
    id: 'triste', label: 'Triste', emoji: '😢', color: '#5b7db1', hint: 'Para acompanhar um dia mais pesado',
    valence: 0.15, energy: 0.3,
    tags: ['sad', 'melancholic', 'melancholy', 'heartbreak', 'emotional', 'lonely', 'rain', 'tears', 'ballad', 'fado', 'blues', 'slowcore'],
    avoidTags: ['party', 'happy', 'upbeat', 'dance', 'fun', 'workout', 'club', 'edm'],
    jamendoTags: ['sad', 'melancholic', 'emotional', 'ballad'],
    jamendoSpeed: ['verylow', 'low', 'medium'],
    playlistQueries: ['sad songs', 'musicas tristes', 'heartbreak'],
  },
  relaxado: {
    id: 'relaxado', label: 'Relaxado', emoji: '😌', color: '#3fb68b', hint: 'Calma, sem pressa',
    valence: 0.65, energy: 0.2,
    tags: ['relaxing', 'chillout', 'calm', 'peaceful', 'lofi', 'acoustic', 'ambient', 'bossanova', 'downtempo', 'soft', 'mellow', 'easy listening', 'smooth jazz', 'newage'],
    avoidTags: ['metal', 'hardcore', 'aggressive', 'party', 'workout', 'dnb', 'hardstyle', 'punk', 'trap'],
    jamendoTags: ['relaxing', 'chillout', 'calm', 'acoustic', 'lounge'],
    jamendoSpeed: ['verylow', 'low', 'medium'],
    playlistQueries: ['chill vibes', 'relaxing music', 'musica relaxante'],
  },
  energetico: {
    id: 'energetico', label: 'Energético', emoji: '⚡', color: '#ff5a36', hint: 'Ritmo forte para dar gás',
    valence: 0.7, energy: 0.9,
    tags: ['energetic', 'powerful', 'workout', 'dance', 'edm', 'electro', 'house', 'rock', 'dnb', 'party', 'hype', 'drive', 'uplifting'],
    avoidTags: ['calm', 'sleep', 'meditation', 'ambient', 'lullaby', 'sad', 'slowcore', 'drone'],
    jamendoTags: ['energetic', 'powerful', 'dance', 'electro', 'rock'],
    jamendoSpeed: ['high', 'veryhigh'],
    playlistQueries: ['energy boost', 'high energy hits', 'musica energia'],
  },
  romantico: {
    id: 'romantico', label: 'Romântico', emoji: '❤️', color: '#e0457b', hint: 'Canções de amor',
    valence: 0.7, energy: 0.35,
    tags: ['romantic', 'love', 'love song', 'sensual', 'rnb', 'soul', 'ballad', 'bossanova', 'smooth jazz', 'tender', 'kizomba'],
    avoidTags: ['metal', 'aggressive', 'hardcore', 'angry', 'workout', 'hardstyle'],
    jamendoTags: ['romantic', 'love', 'soul', 'rnb'],
    jamendoSpeed: ['low', 'medium'],
    playlistQueries: ['love songs', 'romantic songs', 'musicas romanticas'],
  },
  nostalgico: {
    id: 'nostalgico', label: 'Nostálgico', emoji: '📼', color: '#b07d4f', hint: 'Saudades de outros tempos',
    valence: 0.45, energy: 0.4,
    tags: ['nostalgic', 'nostalgia', 'retro', 'vintage', 'oldies', 'synthwave', '80s', '90s', '70s', 'classic rock', 'fado', 'saudade', 'memories'],
    avoidTags: ['trap', 'hardstyle', 'dubstep'],
    jamendoTags: ['nostalgic', 'retro', 'vintage', 'synthwave'],
    jamendoSpeed: ['low', 'medium'],
    playlistQueries: ['nostalgia', 'throwback songs', 'musicas antigas'],
  },
  zangado: {
    id: 'zangado', label: 'Zangado', emoji: '😤', color: '#c0392b', hint: 'Deitar cá para fora',
    valence: 0.2, energy: 0.92,
    tags: ['angry', 'aggressive', 'rage', 'metal', 'hardcore', 'punk', 'rap', 'hiphop', 'grunge', 'industrial', 'heavy', 'intense', 'dark'],
    avoidTags: ['happy', 'calm', 'romantic', 'lullaby', 'meditation', 'love song', 'cheerful'],
    jamendoTags: ['aggressive', 'metal', 'punk', 'hardcore', 'industrial'],
    jamendoSpeed: ['high', 'veryhigh'],
    playlistQueries: ['angry songs', 'rage music', 'heavy metal rage'],
  },
  sonhador: {
    id: 'sonhador', label: 'Sonhador', emoji: '🌙', color: '#7c5cd6', hint: 'Atmosférico, para viajar',
    valence: 0.55, energy: 0.3,
    tags: ['dreamy', 'dreampop', 'shoegaze', 'atmospheric', 'ambient', 'ethereal', 'cinematic', 'space', 'chillwave', 'post rock', 'soundscape', 'night'],
    avoidTags: ['party', 'workout', 'hardcore', 'trap', 'karaoke'],
    jamendoTags: ['dreamy', 'atmospheric', 'ethereal', 'cinematic', 'ambient'],
    jamendoSpeed: ['verylow', 'low', 'medium'],
    playlistQueries: ['dreamy vibes', 'dream pop', 'night drive atmospheric'],
  },
};

export const MOOD_LIST: Mood[] = Object.values(MOODS);

/** Alvos sugeridos para "mudar de humor" (o 1.º é o recomendado). */
export const SUGGESTED_TARGETS: Record<MoodId, MoodId[]> = {
  feliz: ['energetico', 'relaxado'],
  triste: ['feliz', 'relaxado'],
  relaxado: ['feliz', 'sonhador'],
  energetico: ['relaxado', 'feliz'],
  romantico: ['feliz', 'relaxado'],
  nostalgico: ['feliz', 'relaxado'],
  zangado: ['relaxado', 'energetico'],
  sonhador: ['relaxado', 'feliz'],
};
