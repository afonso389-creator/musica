// Vai buscar candidatos para o modo de estudo através do host (sem fetch próprio).
import type { ModeHost, ModeTrack } from '../modeTypes';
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

/** 'full' = faixas completas (Jamendo e/ou Deezer via Spotify); 'previews' = só excertos de 30 s da Deezer. */
export type StudySource = 'full' | 'previews';

type Host = Pick<ModeHost, 'jamendo' | 'deezerPlaylists' | 'catalog' | 'fullLengthDeezer'>;

/**
 * Junta Jamendo (faixas completas, com dados de voz/andamento), playlists de estudo da Deezer e o catálogo.
 * Sem Spotify Premium, a Deezer só entra se a Jamendo falhar ou não der nada (ex.: sem Client ID):
 * aí tocam-se excertos de 30 s em vez de nada (source = 'previews').
 */
export async function loadStudyCandidates(host: Host, preset: StudyPresetId, page = 0): Promise<{ tracks: ModeTrack[]; source: StudySource | null }> {
  const queries = PRESETS[preset].playlistQueries;
  const deezer = () => host.deezerPlaylists(queries[page % queries.length], { playlists: 2, perPlaylist: 50 });

  const jamendoP = host.jamendo(jamendoStudyParams(preset, page * 100));
  const [jam, dz] = await Promise.allSettled([jamendoP, host.fullLengthDeezer ? deezer() : Promise.resolve([] as ModeTrack[])]);
  const jamendo = jam.status === 'fulfilled' ? jam.value : [];
  let deezerTracks = dz.status === 'fulfilled' ? dz.value : [];
  let source: StudySource | null = jamendo.length || deezerTracks.length ? 'full' : null;

  const catalog = page === 0 ? host.catalog : [];
  const fullCatalog = host.fullLengthDeezer ? catalog : catalog.filter((t) => t.source !== 'deezer');

  if (!source && !host.fullLengthDeezer) {
    // Sem Jamendo e sem Spotify: excertos da Deezer são melhor do que silêncio.
    try { deezerTracks = await deezer(); } catch { deezerTracks = []; }
    if (deezerTracks.length || catalog.some((t) => t.source === 'deezer')) source = 'previews';
  }

  const pool = source === 'previews'
    ? [...deezerTracks, ...catalog]
    : [...jamendo, ...deezerTracks, ...fullCatalog];
  if (!source && fullCatalog.length) source = 'full';

  const seen = new Set<string>();
  const tracks: ModeTrack[] = [];
  for (const t of pool) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    tracks.push(t);
  }
  return { tracks, source };
}
