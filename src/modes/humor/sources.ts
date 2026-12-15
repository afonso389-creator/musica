// Vai buscar candidatos para um humor através do host (o modo não faz fetch próprio).
import type { ModeHost } from '../modeTypes';
import { MOODS } from './moods';
import type { MoodId, MoodOptions, MoodTrack } from './types';

/** Parâmetros Jamendo para um humor. Os multi-valores vão separados por espaço (codificado como "+"). */
export function jamendoParams(mood: MoodId, limit = 80): Record<string, string> {
  const m = MOODS[mood];
  return {
    fuzzytags: m.jamendoTags.join(' '),
    speed: m.jamendoSpeed.join(' '),
    limit: String(limit),
    boost: 'popularity_month',
  };
}

type Fetcher = Pick<ModeHost, 'jamendo' | 'deezerPlaylists' | 'catalog' | 'fullLengthDeezer'>;

/**
 * Junta candidatos de várias fontes para o humor de partida e o humor-alvo:
 * Jamendo (faixas completas, com tags de humor), playlists Deezer e o catálogo que a app já conhece.
 * Falhas de uma fonte (ex.: sem client id da Jamendo) não impedem as outras.
 */
export async function gatherMoodCandidates(host: Fetcher, opts: MoodOptions): Promise<MoodTrack[]> {
  const moods = [...new Set([opts.mood, opts.target ?? opts.mood])];
  const safe = <X>(p: Promise<X[]>) => p.catch(() => [] as X[]);
  const jobs: Promise<MoodTrack[]>[] = [];
  for (const id of moods) {
    jobs.push(safe(host.jamendo(jamendoParams(id))));
    for (const q of MOODS[id].playlistQueries.slice(0, 2)) {
      jobs.push(safe(host.deezerPlaylists(q, { playlists: 2, perPlaylist: 40 })).then((ts) =>
        ts.map((t) => ({ ...t, fromPlaylist: (t as MoodTrack).fromPlaylist ?? q })),
      ));
    }
  }
  const lists = await Promise.all(jobs);
  const seen = new Set<string>();
  const out: MoodTrack[] = [];
  for (const t of [...lists.flat(), ...host.catalog]) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    // Sem Spotify Premium, as faixas Deezer são só previews de 30 s.
    out.push(t.source === 'deezer' && !host.fullLengthDeezer && t.isPreview === undefined ? { ...t, isPreview: true } : t);
  }
  return out;
}
