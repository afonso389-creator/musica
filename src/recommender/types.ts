// Tipos partilhados com a app (src/recommender/types.ts).
// Os campos marcados "extra" são opcionais e não quebram o contrato combinado.

export type Source = 'jamendo' | 'spotify' | 'deezer' | 'local';

export interface Track {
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
  /**
   * extra: popularidade 0..1, normalizada por fonte
   * (Spotify: popularity/100; Deezer: rank/1e6 limitado a 1; Jamendo: listens normalizados).
   */
  popularity?: number;
  /** extra: true se só existe excerto (ex.: previews de 30 s da Deezer). */
  isPreview?: boolean;
  /** extra: ISRC, para juntar a mesma música vinda de fontes diferentes. */
  isrc?: string;
}

export type ListenEventType = 'play' | 'skip' | 'complete' | 'like' | 'unlike' | 'dislike';

/**
 * Contexto de audição. Além dos básicos, cada modo da app tem o seu (ex.: 'study', 'mood',
 * 'workout', 'party', 'driving', 'sleep', 'discovery'). Qualquer outro texto também é aceite.
 */
export type ListenContext =
  | 'library' | 'search' | 'radio' | 'playlist'
  | 'study' | 'mood' | 'workout' | 'party' | 'driving' | 'sleep' | 'discovery'
  | (string & {});

export interface ListenEvent {
  trackId: string;
  type: ListenEventType;
  /** epoch ms */
  at: number;
  positionSec: number;
  durationSec: number;
  context?: ListenContext;
  /** extra: true se o que tocou foi só a pré-visualização (30 s). positionSec é então relativo à preview. */
  isPreview?: boolean;
}

export interface Recommendation {
  trackId: string;
  score: number;
  /** PT-PT, ex.: "Porque ouviste X" */
  reason?: string;
}

export type RecommendMode = 'autoplay' | 'forYou';

export interface ColdStartPreferences {
  genres?: string[];
  artists?: string[];
}

export interface RecommendInput {
  candidates: Track[];
  history: ListenEvent[];
  seedTrackIds?: string[];
  limit: number;
  now?: number;
  /** extra: por omissão 'autoplay' se houver seedTrackIds, senão 'forYou'. */
  mode?: RecommendMode;
  /** extra: escolhas do onboarding, usadas sobretudo no arranque a frio. */
  preferences?: ColdStartPreferences;
  /**
   * extra: o modo/atividade para que se está a recomendar (ex.: 'study', 'workout').
   * Eventos desse contexto pesam por inteiro; eventos de outros modos pesam menos
   * (ex.: horas de lo-fi a estudar não dominam o "Para ti").
   */
  activity?: string;
  /** extra: o mesmo que `activity` (nome usado pela app). */
  modeContext?: string;
  /** extra: atalho antigo para activity: 'study'. */
  studyMode?: boolean;
  /** extra: gerador aleatório [0,1) (para testes determinísticos). */
  random?: () => number;
}

export interface Recommender {
  recommend(input: RecommendInput): Recommendation[];
}

export interface RecommenderOptions {
  /** Meia-vida do peso de um evento, em dias. Por omissão 30. */
  halfLifeDays?: number;
  /** 0..1, quanto se explora música nova. Por omissão 0.15. */
  explorationRate?: number;
  /** 0..1, peso da relevância vs diversidade no MMR (1 = só relevância). Por omissão 0.75. */
  relevanceWeight?: number;
  /** Máximo de faixas do mesmo artista na lista "Para ti". Por omissão 2. */
  maxPerArtist?: number;
  /** Minutos durante os quais uma faixa ouvida não volta no autoplay. Por omissão 120. */
  noRepeatMinutes?: number;
}
