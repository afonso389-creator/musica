// Tipos do modo festa.
// PartyTrack é um subconjunto estrutural do Track da app (src/recommender/types.ts):
// qualquer Track serve aqui sem conversões. Os campos "extra" são opcionais.

export type Source = 'jamendo' | 'spotify' | 'deezer' | 'local';

export interface PartyTrack {
  id: string;
  source: Source;
  title: string;
  artist: string;
  album?: string;
  genres: string[];
  tags: string[];
  durationSec: number;
  year?: number;
  bpm?: number;
  /** 0..1, normalizada por fonte (Spotify popularity/100, Deezer rank/1e6, Jamendo listens). */
  popularity?: number;
  isPreview?: boolean;
  isrc?: string;
  /** extra: Jamendo musicinfo.speed. */
  speed?: 'verylow' | 'low' | 'medium' | 'high' | 'veryhigh';
  /** extra: Jamendo musicinfo.vocalinstrumental. */
  vocalInstrumental?: 'vocal' | 'instrumental';
  /** extra: letra explícita (Spotify explicit / Deezer explicit_lyrics). */
  explicit?: boolean;
  /** extra: nome da playlist/tabela de onde veio (ex.: "Top Portugal"). Conta como pista. */
  fromPlaylist?: string;
  /** extra: veio de uma tabela de êxitos (Deezer chart). */
  fromChart?: boolean;
}

export type PartyPresetId = 'misto' | 'pop' | 'danca' | 'latino' | 'hiphop' | 'retro' | 'lusofonia';

export interface PartyPreset {
  id: PartyPresetId;
  label: string;
  emoji: string;
  /** Tags/géneros que fazem a faixa pertencer a este estilo (normalizados). */
  tags: string[];
  /** Pesquisa Jamendo (fuzzytags = OU). */
  jamendoTags: string[];
  /** Pesquisas de playlists (Spotify e Deezer). */
  playlistQueries: string[];
  /** Géneros Deezer para as tabelas de êxitos (nomes Deezer; vazio = tabela geral). */
  deezerChartGenres: string[];
  /** Intervalo de anos (só no Retro). */
  years?: [number, number];
}

/** Como a energia evolui ao longo da festa. */
export type EnergyCurve = 'aquecer' | 'sempre-alto' | 'ondas';

export interface PartyOptions {
  preset?: PartyPresetId;
  /** Tira faixas com letra explícita (festa de família). Por omissão false. */
  cleanOnly?: boolean;
  /** Deixa tocar excertos de 30 s (Deezer sem Spotify Premium). Por omissão false. */
  allowPreviews?: boolean;
  energyCurve?: EnergyCurve;
  /** Pontuação mínima 0..1 para entrar. Por omissão 0.5. */
  minScore?: number;
  /** Peso do gosto do utilizador vs. "êxito de festa" (0..1). Por omissão 0.4. */
  tasteWeight?: number;
}

export interface PartyVerdict {
  trackId: string;
  /** 0..1, quanto a faixa serve para festa. */
  score: number;
  /** 0..1, energia estimada (usada para ordenar a fila). */
  energy: number;
  accepted: boolean;
  reasons: string[];
}

export interface PartyPick {
  trackId: string;
  score: number;
  energy: number;
  reason: string;
}
