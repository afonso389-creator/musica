// Tipos do modo de treino.
// WorkoutTrack é um subconjunto estrutural do Track da app (src/recommender/types.ts):
// qualquer Track serve sem conversões. Os campos "extra" são opcionais.

export type Source = 'jamendo' | 'spotify' | 'deezer' | 'local';

export interface WorkoutTrack {
  id: string;
  source: Source;
  title: string;
  artist: string;
  album?: string;
  genres: string[];
  tags: string[];
  durationSec: number;
  bpm?: number;
  popularity?: number;
  isPreview?: boolean;
  isrc?: string;
  /** extra: Jamendo musicinfo.vocalinstrumental. */
  vocalInstrumental?: 'vocal' | 'instrumental';
  /** extra: Jamendo musicinfo.speed. */
  speed?: 'verylow' | 'low' | 'medium' | 'high' | 'veryhigh';
  /** extra: Spotify/Deezer `explicit`. */
  explicit?: boolean;
  /** extra: nome da playlist de onde a faixa veio (ex.: "Beast Mode Gym"). Conta como pista. */
  fromPlaylist?: string;
}

export type WorkoutPresetId = 'misto' | 'corrida' | 'ginasio' | 'hiit' | 'ciclismo' | 'caminhada';

export interface WorkoutPreset {
  id: WorkoutPresetId;
  /** Nome mostrado na UI (PT-PT). */
  label: string;
  emoji: string;
  /** Intervalo de BPM ideal [min, max]. Meio tempo/dobro também contam (85 BPM = 170 na corrida). */
  bpm: [number, number];
  /** Tags que encaixam bem neste treino (já normalizadas). Vazio = qualquer estilo enérgico. */
  tags: string[];
  /** Pesquisa Jamendo (fuzzytags = OU). */
  jamendoTags: string[];
  /** Pesquisas de playlists (Spotify e Deezer). */
  playlistQueries: string[];
}

/** Forma da energia ao longo da sessão. */
export type EnergyCurve = 'constante' | 'subida' | 'piramide';

export interface WorkoutOptions {
  preset?: WorkoutPresetId;
  /**
   * Cadência alvo em passos/min (corrida/caminhada) ou rpm (ciclismo).
   * Se dada, substitui o intervalo de BPM do treino por [cadência-6, cadência+6].
   */
  cadence?: number;
  /** Forma da energia na fila. Por omissão 'piramide' (aquecer, pico, arrefecer). */
  curve?: EnergyCurve;
  /** Deixa passar previews de 30 s da Deezer. Por omissão false: cortes a meio da série irritam. */
  allowPreviews?: boolean;
  /** Afasta letras explícitas. Por omissão false (não filtra). */
  avoidExplicit?: boolean;
  /** Pontuação mínima (0..1) para a faixa entrar. Por omissão 0.55. */
  minScore?: number;
}

export interface WorkoutVerdict {
  trackId: string;
  /** 0..1, quanto a faixa serve para este treino. */
  score: number;
  /** 0..1, energia estimada da faixa (para a curva de energia). */
  energy: number;
  /** BPM efetivo usado (depois de meio tempo/dobro), se conhecido. */
  effectiveBpm?: number;
  accepted: boolean;
  /** Explicações curtas em PT-PT. */
  reasons: string[];
}
