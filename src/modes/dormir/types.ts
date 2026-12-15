// Tipos do modo dormir.
// SleepTrack é um subconjunto estrutural do Track da app (src/recommender/types.ts):
// qualquer Track serve aqui sem conversões. Os campos "extra" são opcionais.

export type Source = 'jamendo' | 'spotify' | 'deezer' | 'local';

export interface SleepTrack {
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
  /** extra: Spotify `explicit` / Deezer `explicit_lyrics`. */
  explicit?: boolean;
  /** extra: nome da playlist de onde a faixa veio (ex.: "sleep piano"). Conta como pista. */
  fromPlaylist?: string;
}

export type SleepPresetId = 'misto' | 'ambiente' | 'piano' | 'natureza' | 'classica';

export interface SleepPreset {
  id: SleepPresetId;
  /** Nome mostrado na UI (PT-PT). */
  label: string;
  emoji: string;
  /** Tags que fazem a faixa pertencer a este estilo (vazio = qualquer estilo calmo). */
  tags: string[];
  /** Pesquisa Jamendo (fuzzytags = OU). */
  jamendoTags: string[];
  /** Pesquisas de playlists (Spotify e Deezer). */
  playlistQueries: string[];
}

export interface SleepOptions {
  preset?: SleepPresetId;
  /** Deixa passar voz suave (canções de embalar, folk acústico). Por omissão false. */
  allowVocals?: boolean;
  /** Deixa passar previews de 30 s. Por omissão false: cortes a cada 30 s acordam. */
  allowPreviews?: boolean;
  /** Pontuação mínima (0..1). Por omissão 0.55 (mais exigente que o estudo). */
  minScore?: number;
}

export interface SleepVerdict {
  trackId: string;
  /** 0..1, quanto a faixa serve para adormecer. */
  score: number;
  accepted: boolean;
  /** Explicações curtas em PT-PT. */
  reasons: string[];
}
