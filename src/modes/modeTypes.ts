// Interface comum para TODOS os modos (estudo, treino, dormir, condução, festa, descoberta, humor).
// Copiada para a app em src/modes/modeTypes.ts. Importa os tipos do motor via '../recommender/types'
// (na app cada modo fica em src/modes/<id>/).
import type { ComponentType } from 'react';
import type { ListenEvent, Recommender, Track } from '../recommender/types';

/** Faixa como a app a entrega: Track + extras opcionais (preenchidos quando a fonte os tem). */
export type ModeTrack = Track & {
  artistRef?: string;                          // id do artista na fonte
  artworkUrl?: string;
  vocalInstrumental?: 'vocal' | 'instrumental'; // Jamendo musicinfo
  speed?: 'verylow' | 'low' | 'medium' | 'high' | 'veryhigh'; // Jamendo musicinfo
  explicit?: boolean;                          // Deezer explicit_lyrics
};

/** Serviços que a app dá ao modo. O modo NÃO faz fetch direto: usa isto. */
export interface ModeHost {
  recommender: Recommender;
  history: ListenEvent[];
  /** Todas as faixas conhecidas (Deezer + Jamendo), ids `${source}:${id}`. Cada Track pode ter
   *  artistRef (id do artista na fonte). Usa-o como lookup do histórico (history.trackId -> Track). */
  catalog: ModeTrack[];
  /** true se o Spotify Premium está ligado: faixas Deezer tocam completas. Se false, Deezer = preview 30 s. */
  fullLengthDeezer: boolean;
  /** GET /v3.0/tracks da Jamendo; a app junta client_id, format, include=musicinfo stats, audioformat.
   *  Devolve Track com extras: vocalInstrumental ('vocal'|'instrumental'), speed ('verylow'..'veryhigh'),
   *  tags (vartags+instrumentos), genres. Rejeita se não houver client id. */
  jamendo(params: Record<string, string>): Promise<ModeTrack[]>;
  /** Pesquisa de faixas Deezer (aceita sintaxe avançada: artist:"x" track:"y" bpm_min:120 bpm_max:140). */
  deezerSearch(q: string, limit?: number): Promise<ModeTrack[]>;
  /** Faixas das N primeiras playlists Deezer que correspondem a q (ex.: "workout", "sleep"). genres = [] mas
   *  tags inclui `playlist:<nome>`. */
  deezerPlaylists(q: string, opts?: { playlists?: number; perPlaylist?: number }): Promise<ModeTrack[]>;
  /** Chart Deezer, opcionalmente por género (nome Deezer, ex. 'Pop', 'Dance', 'Rap/Hip Hop'). */
  deezerChart(genre?: string, limit?: number): Promise<ModeTrack[]>;
  /** Artistas relacionados na Deezer (Track.artistRef = id do artista na fonte) e as suas faixas de topo. */
  deezerRelated(artistRef: string, opts?: { artists?: number; perArtist?: number }): Promise<ModeTrack[]>;
  /** Faixas de topo de um artista Deezer. */
  deezerArtistTop(artistRef: string, limit?: number): Promise<ModeTrack[]>;
  /** Toca a fila. As faixas passadas ficam no catálogo. listenContext é usado nos eventos. */
  playQueue(items: { track: ModeTrack; reason?: string }[], listenContext: string): void;
  /** Acrescenta ao fim da fila (para modos "infinitos"). */
  appendQueue(items: { track: ModeTrack; reason?: string }[], listenContext: string): void;
  /** Regista a função que volta a encher a fila do modo. O host chama-a quando faltam < 3 faixas,
   *  mesmo com o ecrã do modo fechado, enquanto o modo estiver ativo; passa null para limpar.
   *  Não deve depender de estado do componente (usa variáveis do módulo ou valores capturados).
   *  Sem refill registado, o host volta a usar as faixas que o modo já enviou (sem repetir as recentes). */
  setRefill(fn: ((nowPlaying: ModeTrack | null) => { track: ModeTrack; reason?: string }[] | Promise<{ track: ModeTrack; reason?: string }[]>) | null): void;
  pause(): void;
  resume(): void;
  next(): void;
  previous(): void;
  /** Regista like/unlike no histórico. */
  setLiked(trackId: string, liked: boolean): void;
  isLiked(trackId: string): boolean;
  /** Multiplicador 0..1 aplicado ao volume do utilizador (fade de dormir). 1 = normal. */
  setVolumeMultiplier(m: number): void;
  nowPlaying: ModeTrack | null;
  isPlaying: boolean;
  /** Número de faixas que ainda faltam na fila depois da atual. */
  remaining: number;
}

export interface ModeProps {
  host: ModeHost;
  /** O modo está a controlar a reprodução neste momento. */
  active: boolean;
  /** Chama setActive(true) ao começar e setActive(false) ao terminar. */
  setActive(a: boolean): void;
}

export interface MusicMode {
  id: string;            // 'estudo' | 'treino' | 'dormir' | 'conducao' | 'festa' | 'descoberta' | 'humor'
  label: string;         // PT-PT, ex. 'Treino'
  emoji?: string;        // não é mostrado como ícone; opcional
  description: string;   // uma frase PT-PT para o cartão do modo
  listenContext: string; // vai em ListenEvent.context (ex. 'workout'); o motor dá peso reduzido fora do modo
  accent: string;        // cor hex do cartão do modo
  Component: ComponentType<ModeProps>;
  /** Opcional: chamado quando o modo deixa de estar ativo sem passar pelo ecrã (ex.: o utilizador tocou outra coisa). */
  onDeactivate?(): void;
}
