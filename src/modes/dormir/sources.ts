// Onde ir buscar música para dormir, só através dos serviços que a app dá (sem fetch próprio).
import { PRESETS } from './presets';
import type { SleepOptions, SleepTrack } from './types';

/** O mínimo do ModeHost de que precisamos (estrutural). */
export interface SleepHostLike<T extends SleepTrack> {
  catalog: T[];
  fullLengthDeezer: boolean;
  jamendo(params: Record<string, string>): Promise<T[]>;
  deezerPlaylists(q: string, opts?: { playlists?: number; perPlaylist?: number }): Promise<T[]>;
}

/**
 * Parâmetros Jamendo /v3.0/tracks para dormir: instrumental, andamento muito baixo/baixo.
 * Os valores múltiplos vão separados por espaço: o URLSearchParams da app escreve-os como "+",
 * que é o separador que a Jamendo espera (fuzzytags = OU).
 */
export function jamendoSleepParams(options: SleepOptions = {}, limit = 100): Record<string, string> {
  const p = PRESETS[options.preset ?? 'misto'];
  const params: Record<string, string> = {
    fuzzytags: p.jamendoTags.join(' '),
    speed: 'verylow low',
    limit: String(Math.min(limit, 200)),
    boost: 'popularity_total',
  };
  if (!options.allowVocals) params.vocalinstrumental = 'instrumental';
  return params;
}

/** Faixas Deezer são só excertos de 30 s sem Spotify Premium. */
export function markPreviews<T extends SleepTrack>(tracks: T[], fullLengthDeezer: boolean): T[] {
  if (fullLengthDeezer) return tracks;
  return tracks.map((t) => (t.source === 'deezer' && !t.isPreview ? { ...t, isPreview: true } : t));
}

export interface SleepCandidates<T> {
  tracks: T[];
  /** A Jamendo falhou (normalmente: falta o Client ID nas Definições). */
  jamendoFailed: boolean;
}

/** Junta catálogo + Jamendo + playlists Deezer (se tocarem completas ou se as previews forem permitidas), sem repetidos.
 *  Falhas de uma fonte não param as outras. */
export async function gatherSleepCandidates<T extends SleepTrack & { isrc?: string }>(
  host: SleepHostLike<T>, options: SleepOptions = {},
): Promise<SleepCandidates<T>> {
  const preset = PRESETS[options.preset ?? 'misto'];
  const useDeezer = host.fullLengthDeezer || !!options.allowPreviews;
  const jobs: Promise<T[]>[] = [host.jamendo(jamendoSleepParams(options))];
  if (useDeezer) {
    for (const q of preset.playlistQueries.slice(0, 2)) jobs.push(host.deezerPlaylists(q, { playlists: 2, perPlaylist: 60 }));
  }
  const results = await Promise.allSettled(jobs);
  const fetched = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  return {
    tracks: dedupe(markPreviews([...fetched, ...host.catalog], host.fullLengthDeezer)),
    jamendoFailed: results[0].status === 'rejected',
  };
}

export function dedupe<T extends SleepTrack & { isrc?: string }>(tracks: T[]): T[] {
  const seenId = new Set<string>();
  const seenIsrc = new Set<string>();
  const out: T[] = [];
  for (const t of tracks) {
    if (seenId.has(t.id) || (t.isrc && seenIsrc.has(t.isrc))) continue;
    seenId.add(t.id);
    if (t.isrc) seenIsrc.add(t.isrc);
    out.push(t);
  }
  return out;
}
