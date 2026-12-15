// Tipos do modo condução.
// DriveTrack é um subconjunto estrutural do Track da app (src/recommender/types.ts):
// qualquer Track serve sem conversões. Os campos "extra" são opcionais.

export type Source = 'jamendo' | 'spotify' | 'deezer' | 'local';

export interface DriveTrack {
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
  /** 0..1 normalizada por fonte (Deezer rank, Jamendo listens). O Spotify deixou de dar popularidade em 2026. */
  popularity?: number;
  isPreview?: boolean;
  isrc?: string;
  /** extra: Jamendo musicinfo.speed. */
  speed?: 'verylow' | 'low' | 'medium' | 'high' | 'veryhigh';
  /** extra: Jamendo musicinfo.vocalinstrumental. */
  vocalInstrumental?: 'vocal' | 'instrumental';
  /** extra: letra explícita (Spotify `explicit`, Deezer `explicit_lyrics`). */
  explicit?: boolean;
  /** extra: veio da biblioteca do utilizador (Spotify top/guardadas/recentes) → conta como conhecida. */
  inUserLibrary?: boolean;
  /** extra: veio de um top/chart (Deezer chart) → muita gente conhece. */
  fromChart?: boolean;
}

/** O mínimo de um ListenEvent da app de que precisamos. */
export interface DriveListenEvent {
  trackId: string;
  type: 'play' | 'skip' | 'complete' | 'like' | 'unlike' | 'dislike';
  at: number;
  context?: string;
}

export type DrivePresetId = 'misto' | 'pop' | 'rock' | 'retro' | 'eletronica' | 'portuguesa';

export interface DrivePreset {
  id: DrivePresetId;
  label: string;
  emoji: string;
  /** Tags que fazem a faixa pertencer ao estilo (normalizadas). Vazio = qualquer estilo animado. */
  tags: string[];
  /** Pesquisa Jamendo (fuzzytags = OU). */
  jamendoTags: string[];
  /** Género do chart da Deezer (nome Deezer, ex. 'Pop'); undefined = geral. */
  deezerChartGenre?: string;
  /** Pesquisas de playlists Deezer (ex.: "road trip"). */
  playlistQueries: string[];
  /** Década mínima/máxima (para "Clássicos"). */
  yearRange?: [number, number];
}

export interface DriveOptions {
  preset?: DrivePresetId;
  /** Rejeita letra explícita (viagens com crianças). Por omissão false. */
  familyFriendly?: boolean;
  /** Só deixa entrar faixas que conheces (ou que estão em tops). Por omissão false. */
  onlyFamiliar?: boolean;
  /** Deixa tocar previews de 30 s. Por omissão false: cortes a cada 30 s a conduzir são maus. */
  allowPreviews?: boolean;
  /** Pontuação mínima de "animada" (0..1). Por omissão 0.5. */
  minScore?: number;
}

export interface DriveVerdict {
  trackId: string;
  /** 0..1, quanto a faixa é animada e serve para conduzir. */
  energy: number;
  /** 0..1, quanto a faixa é conhecida (por ti ou em geral). */
  familiarity: number;
  accepted: boolean;
  /** Motivos curtos em PT-PT. */
  reasons: string[];
}

export interface DrivePick { trackId: string; score: number; reason: string }
