// Onde ir buscar música de treino. Sem fetch próprio: usa os serviços do host da app.
import type { ModeHost } from '../modeTypes';
import type { Track } from '../../recommender/types';
import { PRESETS } from './presets';
import { targetBpm } from './workoutFilter';
import type { WorkoutOptions } from './types';

export type WorkoutHostSources = Pick<ModeHost, 'jamendo' | 'deezerSearch' | 'deezerPlaylists' | 'deezerChart' | 'catalog' | 'fullLengthDeezer'>;

/** Parâmetros Jamendo /v3.0/tracks: andamento alto, tags do treino (a app junta client_id, include, etc.). */
export function jamendoWorkoutParams(opts: WorkoutOptions = {}, offset = 0): Record<string, string> {
  const p = PRESETS[opts.preset ?? 'misto'];
  return {
    // Parâmetros multi-valor da Jamendo: separados por espaço (o "+" codificado), fuzzytags = OU.
    fuzzytags: p.jamendoTags.join(' '),
    speed: 'high veryhigh',
    boost: 'popularity_month',
    limit: '100',
    offset: String(offset),
  };
}

/** Pesquisa Deezer com filtro de BPM (sintaxe avançada da Deezer). */
export function deezerBpmQuery(opts: WorkoutOptions = {}): string {
  const [lo, hi] = targetBpm(opts);
  return `bpm_min:${Math.round(lo)} bpm_max:${Math.round(hi)}`;
}

const DEEZER_CHART_GENRES = ['Dance', 'Rap/Hip Hop', 'Electro'];

/**
 * Junta candidatos de todas as fontes, sem rebentar se uma falhar.
 * Jamendo primeiro (faixas completas, tem andamento). Deezer: completas se o Spotify Premium
 * estiver ligado; senão são previews de 30 s e só entram se allowPreviews (o filtro decide).
 */
export async function fetchWorkoutCandidates(host: WorkoutHostSources, opts: WorkoutOptions = {}, round = 0): Promise<Track[]> {
  const p = PRESETS[opts.preset ?? 'misto'];
  const range = targetBpm(opts);
  const mid = Math.round((range[0] + range[1]) / 2);
  const wantDeezer = host.fullLengthDeezer || !!opts.allowPreviews;
  const jobs: Promise<Track[]>[] = [host.jamendo(jamendoWorkoutParams(opts, round * 100))];
  if (wantDeezer) {
    const q = p.playlistQueries[round % p.playlistQueries.length];
    jobs.push(host.deezerPlaylists(q, { playlists: 3, perPlaylist: 40 }));
    // A pesquisa por BPM da Deezer não devolve o bpm nas faixas: marca-se o meio do intervalo pedido.
    for (const tag of p.jamendoTags.slice(0, 2)) {
      jobs.push(host.deezerSearch(`${tag} ${deezerBpmQuery(opts)}`, 40).then((ts) => ts.map((t) => (t.bpm ? t : { ...t, bpm: mid }))));
    }
    if (round === 0) jobs.push(host.deezerChart(DEEZER_CHART_GENRES[0], 50));
  }
  const results = await Promise.allSettled(jobs);
  const out: Track[] = [];
  const seen = new Set<string>();
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const t of r.value) if (!seen.has(t.id)) { seen.add(t.id); out.push(t); }
  }
  // O catálogo já conhecido (pesquisas, biblioteca) também conta: o filtro tira o que não serve.
  for (const t of host.catalog) if (!seen.has(t.id)) { seen.add(t.id); out.push(t); }
  return out;
}
