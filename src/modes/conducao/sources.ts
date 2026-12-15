// Onde ir buscar música para conduzir, só através dos serviços do host (sem fetch próprio).
import { norm } from './driveFilter';
import { PRESETS } from './presets';
import type { DriveListenEvent, DriveOptions, DriveTrack } from './types';

/** O pedaço do ModeHost que as fontes usam (estrutural, facilita testes). */
export interface DriveSourcesHost<T extends DriveTrack> {
  catalog: T[];
  history: DriveListenEvent[];
  fullLengthDeezer: boolean;
  jamendo(params: Record<string, string>): Promise<T[]>;
  deezerSearch(q: string, limit?: number): Promise<T[]>;
  deezerPlaylists(q: string, opts?: { playlists?: number; perPlaylist?: number }): Promise<T[]>;
  deezerChart(genre?: string, limit?: number): Promise<T[]>;
}

/** Parâmetros Jamendo para músicas animadas e populares (o host junta client_id, format, include...). */
export function jamendoDriveParams(opts: DriveOptions = {}, limit = 60): Record<string, string> {
  const p = PRESETS[opts.preset ?? 'misto'];
  return {
    limit: String(Math.min(limit, 200)),
    // A Jamendo aceita "+" para OU; o host deve passar estes valores sem codificar o "+".
    fuzzytags: p.jamendoTags.join('+'),
    speed: 'medium+high+veryhigh',
    boost: 'popularity_total', // conhecidas primeiro
  };
}

/** Os artistas de que mais gostas (para ir buscar mais músicas deles). */
export function favouriteArtists(history: DriveListenEvent[], catalog: DriveTrack[], max = 4): string[] {
  const byId = new Map(catalog.map((t) => [t.id, t]));
  const score = new Map<string, { name: string; v: number }>();
  for (const e of history) {
    const v = e.type === 'like' ? 3 : e.type === 'complete' ? 1 : e.type === 'dislike' ? -3 : e.type === 'skip' ? -0.3 : 0;
    const t = byId.get(e.trackId);
    if (!v || !t) continue;
    const name = t.artist.split(/\s*(?:,|&| feat\.? | ft\.? )\s*/i)[0];
    const k = norm(name);
    const cur = score.get(k) ?? { name, v: 0 };
    cur.v += v;
    score.set(k, cur);
  }
  return [...score.values()].filter((x) => x.v >= 2).sort((a, b) => b.v - a.v).slice(0, max).map((x) => x.name);
}

const tagged = <T extends DriveTrack>(ts: T[], patch: Partial<DriveTrack>, extraTags: string[] = []): T[] =>
  ts.map((t) => ({ ...t, ...patch, tags: [...t.tags, ...extraTags] }));

/**
 * Junta candidatos de todas as fontes. Falhas de uma fonte (ex.: sem client id Jamendo) não param as outras.
 * Faixas Deezer contam como preview (30 s) se não houver Spotify Premium ligado.
 */
export async function gatherDriveCandidates<T extends DriveTrack>(host: DriveSourcesHost<T>, opts: DriveOptions = {}): Promise<T[]> {
  const p = PRESETS[opts.preset ?? 'misto'];
  const deezerPatch = (t: T): T => (t.source === 'deezer' && !host.fullLengthDeezer ? { ...t, isPreview: true } : t);
  const safe = (pr: Promise<T[]>) => pr.catch(() => [] as T[]);
  const genreTags = p.tags.slice(0, 1);

  const jobs: Promise<T[]>[] = [
    safe(host.jamendo(jamendoDriveParams(opts))),
    safe(host.deezerChart(p.deezerChartGenre, 50)).then((ts) => tagged(ts, { fromChart: true }, genreTags)),
    ...p.playlistQueries.map((q) => safe(host.deezerPlaylists(q, { playlists: 2, perPlaylist: 40 }))),
  ];
  // Mais músicas dos teus artistas favoritos (o que torna o modo "conhecido").
  for (const a of favouriteArtists(host.history, host.catalog)) {
    jobs.push(safe(host.deezerSearch(`artist:"${a.replace(/"/g, '')}"`, 10)));
  }
  const fetched = (await Promise.all(jobs)).flat();
  // O catálogo da app inclui o que já ouviste: entra também (são as faixas mais conhecidas).
  const all = [...host.catalog, ...fetched].map(deezerPatch);
  const byId = new Map<string, T>();
  for (const t of all) {
    const prev = byId.get(t.id);
    // Junta informação quando a mesma faixa vem de duas fontes (ex.: chart + catálogo).
    byId.set(t.id, prev ? { ...prev, ...t, tags: [...new Set([...prev.tags, ...t.tags])], fromChart: prev.fromChart || t.fromChart } : t);
  }
  return [...byId.values()];
}
