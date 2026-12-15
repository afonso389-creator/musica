// Tipos do modo humor. MoodTrack = Track da app + extras opcionais que o host já entrega.
import type { Track } from '../../recommender/types';

export type MoodTrack = Track & {
  /** extra: Jamendo musicinfo.vocalinstrumental. */
  vocalInstrumental?: 'vocal' | 'instrumental';
  /** extra: Jamendo musicinfo.speed. */
  speed?: 'verylow' | 'low' | 'medium' | 'high' | 'veryhigh';
  /** extra: letra explícita. */
  explicit?: boolean;
  /** extra: nome da playlist de origem (também aceite como tag `playlist:<nome>`). Conta como pista de humor. */
  fromPlaylist?: string;
};

export type MoodId =
  | 'feliz' | 'triste' | 'relaxado' | 'energetico'
  | 'romantico' | 'nostalgico' | 'zangado' | 'sonhador';

export interface Mood {
  id: MoodId;
  /** Nome mostrado na UI (PT-PT). */
  label: string;
  emoji: string;
  /** Cor de destaque (CSS). */
  color: string;
  /** Frase curta por baixo do nome. */
  hint: string;
  /** Alvo no plano valência (triste 0 → alegre 1) × energia (calmo 0 → agitado 1). */
  valence: number;
  energy: number;
  /** Tags (normalizadas) que encaixam diretamente neste humor. */
  tags: string[];
  /** Tags que chocam com este humor. */
  avoidTags: string[];
  /** Pesquisa Jamendo (fuzzytags, OU) e andamentos aceites. */
  jamendoTags: string[];
  jamendoSpeed: NonNullable<MoodTrack['speed']>[];
  /** Pesquisas de playlists Deezer. */
  playlistQueries: string[];
}

/** Um ponto do caminho entre dois humores (para a fila de transição). */
export interface MoodPoint {
  valence: number;
  energy: number;
  tags: string[];
  avoidTags: string[];
  /** true se o humor valoriza música antiga (nostálgico). */
  likesOld?: boolean;
}

export interface MoodOptions {
  mood: MoodId;
  /**
   * Para onde levar a fila. Igual a `mood` (ou omisso) = acompanhar o humor.
   * Diferente = começa no teu humor e muda aos poucos até ao alvo (ex.: triste → feliz).
   */
  target?: MoodId;
  /** Deixa tocar previews de 30 s (com penalização). Por omissão true. */
  allowPreviews?: boolean;
  /** Tira faixas com letra explícita. Por omissão false. */
  noExplicit?: boolean;
  /** Pontuação mínima (0..1) para a faixa entrar. Por omissão 0.45. */
  minScore?: number;
}

export interface MoodVerdict {
  trackId: string;
  /** Valência e energia estimadas (0..1) e confiança da estimativa (0..1). */
  valence: number;
  energy: number;
  confidence: number;
  /** 0..1, quanto a faixa encaixa no ponto de humor pedido. */
  score: number;
  accepted: boolean;
  /** Explicações curtas em PT-PT. */
  reasons: string[];
}
