// Estado da viagem fora do componente: sobrevive quando se sai da página do modo,
// para o host (ou o componente, como recurso) continuar a pedir mais músicas.
import { driveQueue, type RecommenderLike } from './driveQueue';
import { gatherDriveCandidates, type DriveSourcesHost } from './sources';
import type { DriveListenEvent, DriveOptions, DriveTrack } from './types';

export const BATCH = 25;
/** Abaixo disto, a viagem usa também os excertos de 30 s da Deezer. */
export const MIN_FULL_TRACKS = 8;

export interface TripHost<T extends DriveTrack, E extends DriveListenEvent> extends DriveSourcesHost<T> {
  history: E[];
  recommender?: RecommenderLike<T, E>;
}

export type TripStatus =
  /** Faixas completas. */
  | 'full'
  /** Poucas faixas completas: juntámos excertos de 30 s da Deezer. */
  | 'previews'
  /** Nada: nem Jamendo nem Deezer responderam. */
  | 'empty';

export interface Trip<T extends DriveTrack> {
  status: TripStatus;
  /** Primeira fila a tocar. */
  first: { track: T; reason: string }[];
  /** Próximo lote (segue o ambiente da faixa atual). Quando tudo já tocou, recomeça sem a atual. */
  more(nowPlayingId?: string | null): { track: T; reason: string }[];
}

export async function startTrip<T extends DriveTrack, E extends DriveListenEvent>(host: TripHost<T, E>, opts: DriveOptions): Promise<Trip<T>> {
  const pool = await gatherDriveCandidates(host, opts);
  const byId = new Map(pool.map((t) => [t.id, t]));
  const catalogArtist = new Map(host.catalog.map((t) => [t.id, t.artist]));
  const artistOf = (id: string) => byId.get(id)?.artist ?? catalogArtist.get(id);
  const played = new Set<string>();
  // Histórico fixo no início da viagem (o motor não precisa de mais para o resto dela).
  const history = host.history;
  const recommender = host.recommender;

  const build = (o: DriveOptions, seed?: string | null) => {
    const picks = driveQueue<T, E>({ candidates: pool, history, recommender, seedTrackIds: seed ? [seed] : undefined, limit: BATCH, options: o, exclude: played, artistOf });
    return picks.map((p) => ({ track: byId.get(p.trackId)!, reason: p.reason }));
  };

  let options: DriveOptions = opts;
  let first = build(options);
  let status: TripStatus = 'full';
  if (first.length < MIN_FULL_TRACKS && !opts.allowPreviews) {
    const withPreviews = build({ ...opts, allowPreviews: true });
    if (withPreviews.length > first.length) { options = { ...opts, allowPreviews: true }; first = withPreviews; status = 'previews'; }
  }
  if (!first.length) status = 'empty';
  first.forEach((x) => played.add(x.track.id));

  return {
    status,
    first,
    more(nowPlayingId) {
      let batch = build(options, nowPlayingId);
      if (!batch.length) {
        played.clear();
        if (nowPlayingId) played.add(nowPlayingId);
        batch = build(options, nowPlayingId);
      }
      batch.forEach((x) => played.add(x.track.id));
      return batch;
    },
  };
}
