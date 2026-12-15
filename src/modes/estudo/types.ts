// Tipos do modo de estudo.
// StudyTrack é um subconjunto estrutural do Track da app (src/recommender/types.ts),
// por isso qualquer Track serve aqui sem conversões. Os campos "extra" são opcionais.

export type Source = 'jamendo' | 'spotify' | 'deezer' | 'local';

export interface StudyTrack {
  id: string;
  source: Source;
  title: string;
  artist: string;
  album?: string;
  genres: string[];
  tags: string[];
  durationSec: number;
  bpm?: number;
  isPreview?: boolean;
  /** extra: Jamendo musicinfo.vocalinstrumental. */
  vocalInstrumental?: 'vocal' | 'instrumental';
  /** extra: Jamendo musicinfo.speed. */
  speed?: 'verylow' | 'low' | 'medium' | 'high' | 'veryhigh';
  /** extra: letra explícita (se o host a souber). */
  explicit?: boolean;
  /** extra: nome da playlist de onde a faixa veio. Também se lê da tag "playlist:<nome>". */
  fromPlaylist?: string;
}

export type StudyPresetId = 'misto' | 'lofi' | 'classica' | 'ambiente' | 'piano' | 'jazz';

export interface StudyPreset {
  id: StudyPresetId;
  /** Nome mostrado na UI (PT-PT). */
  label: string;
  emoji: string;
  /** Tags que fazem a faixa pertencer a este estilo (já normalizadas). */
  tags: string[];
  /** Pesquisa Jamendo (fuzzytags = OU). */
  jamendoTags: string[];
  /** Pesquisas de playlists Deezer. */
  playlistQueries: string[];
}

export interface StudyOptions {
  preset?: StudyPresetId;
  /** Deixa passar faixas com voz (ex.: lo-fi com voz suave). Por omissão false. */
  allowVocals?: boolean;
  /** Deixa passar previews de 30 s da Deezer. Por omissão false: cortes a cada 30 s distraem. */
  allowPreviews?: boolean;
  /** Pontuação mínima (0..1) para a faixa entrar. Por omissão 0.5. */
  minScore?: number;
}

export interface StudyVerdict {
  trackId: string;
  /** 0..1, quanto a faixa serve para estudar. */
  score: number;
  accepted: boolean;
  /** Explicações curtas em PT-PT, úteis para depurar ou mostrar na UI. */
  reasons: string[];
}
