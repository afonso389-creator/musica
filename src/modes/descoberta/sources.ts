// Onde ir buscar artistas novos. Não faz fetch: usa os serviços do host.
import { jamendoTagsToExplore } from '../../recommender';
import type { ListenEvent } from '../../recommender/types';
import type { ModeHost } from '../modeTypes';
import { favoriteArtists, type ArtistMemory, type TrackWithRef } from './artists';
import type { DiscoveryOptions } from './discoveryQueue';

export type DiscoveryHost = Pick<ModeHost,
  'jamendo' | 'deezerSearch' | 'deezerPlaylists' | 'deezerRelated' | 'fullLengthDeezer' | 'catalog' | 'history'>;

export interface FetchPlan {
  /** Parâmetros para host.jamendo (a app junta client_id, format, include, audioformat). */
  jamendo: Record<string, string>[];
  /** artistRef Deezer dos teus favoritos: host.deezerRelated dá artistas parecidos. */
  deezerRelated: string[];
  /** Pesquisas de playlists Deezer (tags do teu gosto). */
  deezerPlaylists: string[];
  /** Tags usadas (para mostrar/depurar). */
  tags: string[];
}

/**
 * Plano de pesquisa:
 * - Deezer "artistas relacionados" com os teus favoritos (a melhor fonte de artistas novos parecidos contigo);
 * - Jamendo com as tuas tags + tags vizinhas (jamendoTagsToExplore), em alta (buzzrate) ou recentes;
 * - Playlists Deezer das tuas 2 tags principais.
 * Se `fullOnly` e não houver Spotify Premium, a Deezer só daria previews, por isso fica de fora.
 */
export function discoveryFetchPlan(
  history: ListenEvent[],
  catalog: TrackWithRef[],
  memory: ArtistMemory,
  options: DiscoveryOptions,
  ctx: { fullLengthDeezer: boolean; now?: number; random?: () => number },
): FetchPlan {
  const rng = ctx.random ?? Math.random;
  const tags = jamendoTagsToExplore(history, catalog, { now: ctx.now, limit: 6 });
  const useDeezer = ctx.fullLengthDeezer || !options.fullOnly;
  // Aventureiro: usa mais as tags vizinhas (as últimas da lista), perto: só as principais.
  const jTags = options.distance === 'perto' ? tags.slice(0, 3) : options.distance === 'aventureiro' ? tags.slice(2).concat(tags.slice(0, 1)) : tags.slice(0, 5);
  const offset = String(Math.floor(rng() * 5) * 40); // varia a página para não repetir
  const jamendo: Record<string, string>[] = [
    { fuzzytags: jTags.join('+'), boost: 'buzzrate', limit: '60', offset },
    { fuzzytags: jTags.join('+'), order: 'releasedate_desc', limit: '40' },
  ];

  const favs = favoriteArtists(memory, 6).filter((f) => f.refs.deezer);
  return {
    jamendo,
    deezerRelated: useDeezer ? favs.map((f) => f.refs.deezer!).slice(0, options.distance === 'perto' ? 6 : 4) : [],
    deezerPlaylists: useDeezer ? tags.slice(0, 2) : [],
    tags,
  };
}

const safe = <T,>(p: Promise<T[]>): Promise<T[]> => p.catch(() => []);

/** Corre o plano no host. Falhas de uma fonte não estragam as outras. Inclui o catálogo conhecido. */
export async function gatherDiscoveryCandidates(host: DiscoveryHost, plan: FetchPlan): Promise<TrackWithRef[]> {
  const jobs: Promise<TrackWithRef[]>[] = [
    ...plan.jamendo.map((p) => safe(host.jamendo(p))),
    ...plan.deezerRelated.map((ref) => safe(host.deezerRelated(ref, { artists: 8, perArtist: 2 }))),
    ...plan.deezerPlaylists.map((q) => safe(host.deezerPlaylists(q, { playlists: 2, perPlaylist: 25 }))),
  ];
  const results = await Promise.all(jobs);
  const seen = new Set<string>();
  const out: TrackWithRef[] = [];
  for (const t of [...results.flat(), ...host.catalog]) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out;
}
