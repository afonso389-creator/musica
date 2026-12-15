// Vai buscar candidatos para o modo de estudo através do host (sem fetch próprio).
import type { Track } from '../../recommender/types';
import type { ModeHost } from '../modeTypes';
import { PRESETS } from './presets';
import type { StudyPresetId } from './types';

/**
 * Parâmetros Jamendo para estudo. Multi-valores separados por espaço: o URLSearchParams
 * do host codifica o espaço como "+", que é o separador da Jamendo (speed=verylow+low+medium).
 */
export function jamendoStudyParams(preset: StudyPresetId, offset = 0): Record<string, string> {
  return {
    vocalinstrumental: 'instrumental',
    speed: 'verylow low medium',
    fuzzytags: PRESETS[preset].jamendoTags.join(' '),
    boost: 'popularity_month',
    limit: '100',
    offset: String(offset),
  };
}

type Host = Pick<ModeHost, 'jamendo' | 'deezerPlaylists' | 'catalog' | 'fullLengthDeezer'>;

/**
 * Junta Jamendo (principal: faixas completas, com dados de voz/andamento), playlists de estudo da Deezer
 * (só se o Spotify Premium estiver ligado, porque previews de 30 s a estudar distraem) e o catálogo já conhecido.
 * Falhas de uma fonte não estragam as outras. Remove duplicados por id.
 */
export async function loadStudyCandidates(host: Host, preset: StudyPresetId, page = 0): Promise<Track[]> {
  const jobs: Promise<Track[]>[] = [host.jamendo(jamendoStudyParams(preset, page * 100))];
  if (host.fullLengthDeezer) {
    const queries = PRESETS[preset].playlistQueries;
    const q = queries[page % queries.length];
    jobs.push(host.deezerPlaylists(q, { playlists: 2, perPlaylist: 50 }));
  }
  const results = await Promise.allSettled(jobs);
  const seen = new Set<string>();
  const out: Track[] = [];
  const pool = [...results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])), ...(page === 0 ? host.catalog : [])];
  for (const t of pool) {
    if (seen.has(t.id)) continue;
    if (t.source === 'deezer' && !host.fullLengthDeezer) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out;
}
