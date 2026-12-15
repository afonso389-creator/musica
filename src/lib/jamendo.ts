// Cliente da API Jamendo v3 (música Creative Commons, legal e sem anúncios).
import type { AppTrack } from './db';

const API = 'https://api.jamendo.com/v3.0';
// Client ID de omissão pode ser definido em build (VITE_JAMENDO_CLIENT_ID) ou nas Definições.
export const DEFAULT_CLIENT_ID = (import.meta.env.VITE_JAMENDO_CLIENT_ID as string | undefined) ?? '';

export const GENRES = [
  'pop', 'rock', 'electronic', 'hiphop', 'jazz', 'classical', 'ambient', 'lounge',
  'metal', 'folk', 'reggae', 'soundtrack', 'indie', 'chillout', 'dance', 'acoustic',
];

export const GENRE_PT: Record<string, string> = {
  pop: 'Pop', rock: 'Rock', electronic: 'Eletrónica', hiphop: 'Hip-hop', jazz: 'Jazz',
  classical: 'Clássica', ambient: 'Ambiente', lounge: 'Lounge', metal: 'Metal', folk: 'Folk',
  reggae: 'Reggae', soundtrack: 'Banda sonora', indie: 'Indie', chillout: 'Chillout',
  dance: 'Dance', acoustic: 'Acústica',
};

interface JTrack {
  id: string;
  name: string;
  duration: number;
  artist_name: string;
  album_name?: string;
  releasedate?: string;
  audio: string;
  image?: string;
  album_image?: string;
  shareurl?: string;
  license_ccurl?: string;
  artist_id?: string;
  musicinfo?: { vocalinstrumental?: string; tags?: { genres?: string[]; instruments?: string[]; vartags?: string[] }; speed?: string };
  stats?: { rate_listened_total?: number; popularity_total?: number };
}

export class JamendoError extends Error {}

function toTrack(j: JTrack): AppTrack {
  const tags = j.musicinfo?.tags;
  return {
    id: 'jamendo:' + j.id,
    source: 'jamendo',
    title: j.name,
    artist: j.artist_name,
    album: j.album_name,
    genres: tags?.genres ?? [],
    tags: [...(tags?.vartags ?? []), ...(tags?.instruments ?? [])],
    durationSec: j.duration,
    year: j.releasedate ? Number(j.releasedate.slice(0, 4)) || undefined : undefined,
    streamUrl: j.audio,
    artworkUrl: j.album_image || j.image,
    shareUrl: j.shareurl,
    license: j.license_ccurl,
    artistRef: j.artist_id,
    vocalInstrumental: j.musicinfo?.vocalinstrumental === 'vocal' || j.musicinfo?.vocalinstrumental === 'instrumental' ? j.musicinfo.vocalinstrumental : undefined,
    speed: (['verylow', 'low', 'medium', 'high', 'veryhigh'] as const).find((x) => x === j.musicinfo?.speed),
    popularity: j.stats?.popularity_total != null ? Math.max(0, Math.min(1, j.stats.popularity_total)) : undefined,
  };
}

export interface Query {
  search?: string;
  tags?: string[];
  order?: 'popularity_week' | 'popularity_month' | 'popularity_total' | 'releasedate_desc' | 'relevance';
  limit?: number;
  offset?: number;
  artistName?: string;
}

export function baseParams(clientId: string, limit = 30) {
  if (!clientId) throw new JamendoError('Falta o Client ID da Jamendo (Definições).');
  return new URLSearchParams({
    client_id: clientId,
    format: 'json',
    limit: String(limit),
    include: 'musicinfo stats',
    audioformat: 'mp32',
    imagesize: '300',
  });
}

/** Pedido livre a /tracks (usado pelos modos). */
export async function fetchRaw(clientId: string, params: Record<string, string>): Promise<AppTrack[]> {
  const p = baseParams(clientId, Number(params.limit) || 30);
  for (const [k, v] of Object.entries(params)) if (!['client_id', 'format'].includes(k)) p.set(k, v.replace(/\+/g, ' ')); // '+' e espaço = OU na Jamendo
  return run(p);
}

export async function fetchTracks(clientId: string, q: Query, signal?: AbortSignal): Promise<AppTrack[]> {
  const p = baseParams(clientId, q.limit ?? 30);
  if (q.offset) p.set('offset', String(q.offset));
  if (q.search) p.set('search', q.search);
  if (q.tags?.length) p.set('tags', q.tags.join('+'));
  if (q.artistName) p.set('artist_name', q.artistName);
  if (q.order && q.order !== 'relevance') p.set('order', q.order);
  return run(p, signal);
}

async function run(p: URLSearchParams, signal?: AbortSignal): Promise<AppTrack[]> {
  let r: Response;
  try {
    r = await fetch(`${API}/tracks/?${p}`, { signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new JamendoError('Sem ligação à Jamendo. Verifica a internet.');
  }
  if (!r.ok) throw new JamendoError(`A Jamendo respondeu com erro ${r.status}.`);
  const data = (await r.json()) as { headers: { status: string; error_message?: string }; results: JTrack[] };
  if (data.headers.status !== 'success') throw new JamendoError(data.headers.error_message || 'Erro da Jamendo.');
  return data.results.filter((j) => j.audio).map(toTrack);
}
