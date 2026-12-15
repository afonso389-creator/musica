// Vai buscar candidatos através do host da app (sem fetch próprio).
import { PRESETS } from './presets';
import type { PartyPresetId, PartyTrack } from './types';

/** O subconjunto do ModeHost que usamos aqui (estrutural, para testar sem a app). */
export interface PartyHostLike<T extends PartyTrack> {
  fullLengthDeezer: boolean;
  jamendo(params: Record<string, string>): Promise<T[]>;
  deezerPlaylists(q: string, opts?: { playlists?: number; perPlaylist?: number }): Promise<T[]>;
  deezerChart(genre?: string, limit?: number): Promise<T[]>;
}

/**
 * Junta êxitos (tabelas Deezer), playlists de festa (Deezer) e faixas completas da Jamendo
 * com andamento alto. Uma fonte a falhar (ex.: Jamendo sem client id) não impede as outras.
 */
export async function gatherPartyCandidates<T extends PartyTrack>(host: PartyHostLike<T>, presetId: PartyPresetId = 'misto'): Promise<T[]> {
  const p = PRESETS[presetId];
  const charts = p.deezerChartGenres.length ? p.deezerChartGenres : [undefined];
  const jobs: Promise<T[]>[] = [
    ...charts.map((g) => host.deezerChart(g, 100).then((ts) => ts.map((t) => ({ ...t, fromChart: true })))),
    ...p.playlistQueries.map((q) => host.deezerPlaylists(q, { playlists: 2, perPlaylist: 60 })),
    host.jamendo({
      limit: '100',
      fuzzytags: p.jamendoTags.join('+'),
      speed: 'medium+high+veryhigh',
      boost: 'popularity_total',
      ...(p.years ? { datebetween: `${p.years[0]}-01-01_${p.years[1]}-12-31` } : {}),
    }),
  ];
  const settled = await Promise.allSettled(jobs);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of settled) {
    if (r.status !== 'fulfilled') continue;
    for (const t of r.value) if (!seen.has(t.id)) { seen.add(t.id); out.push(t); }
  }
  return out;
}
