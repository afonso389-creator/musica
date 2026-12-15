// Estado da festa fora do componente: continua a encher a fila mesmo com a página do modo fechada.
// O host chama refill() (via host.setRefill) quando faltam < 3 faixas; o componente só mostra e controla.
import { gatherPartyCandidates, type PartyHostLike } from './gather';
import { estimateEnergy } from './partyFilter';
import { partyQueue, recentlyPlayedIds, type RecommenderLike } from './partyQueue';
import type { PartyOptions, PartyPresetId, PartyTrack } from './types';

export const FIRST_BATCH = 10;
export const NEXT_BATCH = 6;

export interface PartySessionHost<T extends PartyTrack, E> extends PartyHostLike<T> {
  history: E[];
  recommender?: RecommenderLike<T, E>;
}

type Item<T> = { track: T; reason?: string };

export class PartySession<T extends PartyTrack, E extends { trackId: string; at: number }> {
  private host: PartySessionHost<T, E> | null = null;
  private pool: T[] = [];
  private used = new Set<string>();
  private artists: string[] = [];
  private position = 0;
  private lastEnergy?: number;
  private lastBpm?: number;
  private busy = false;
  private preset: PartyPresetId = 'misto';
  private options: PartyOptions = {};
  private listeners = new Set<() => void>();
  private snap: { running: boolean; requests: T[] } = { running: false, requests: [] };

  /** Guarda o host mais recente (o componente chama isto a cada render). */
  setHost(h: PartySessionHost<T, E>) { this.host = h; }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = () => this.snap;
  private emit(p: Partial<typeof this.snap>) { this.snap = { ...this.snap, ...p }; this.listeners.forEach((f) => f()); }

  /** Prepara a festa e devolve o primeiro lote (vazio se não houver música). */
  async start(preset: PartyPresetId, options: PartyOptions): Promise<Item<T>[]> {
    const host = this.need();
    this.preset = preset; this.options = { ...options, preset };
    this.pool = await gatherPartyCandidates(host, preset);
    this.used = recentlyPlayedIds(host.history);
    this.artists = []; this.position = 0; this.lastEnergy = undefined; this.lastBpm = undefined;
    const items = this.batch(FIRST_BATCH);
    this.emit({ running: items.length > 0, requests: [] });
    return items;
  }

  stop() { this.emit({ running: false, requests: [] }); }

  request(t: T) {
    if (!this.snap.requests.some((x) => x.id === t.id)) this.emit({ requests: [...this.snap.requests, t] });
  }

  /** Próximo lote: pedidos primeiro, depois faixas a seguir o ambiente da que está a tocar. */
  async refill(nowPlaying?: { id: string } | null): Promise<Item<T>[]> {
    if (!this.snap.running || this.busy) return [];
    this.busy = true;
    try {
      const reqs = this.snap.requests;
      this.emit({ requests: [] });
      for (const r of reqs) { this.used.add(r.id); this.artists.push(r.artist); this.position++; }
      const seed = nowPlaying?.id;
      let items = this.batch(Math.max(0, NEXT_BATCH - reqs.length), seed);
      if (items.length < Math.min(3, NEXT_BATCH - reqs.length)) {
        // Esgotou: mais candidatos; se mesmo assim nada for novo, recomeça em vez de parar a festa.
        const more = await gatherPartyCandidates(this.need(), this.preset);
        const known = new Set(this.pool.map((t) => t.id));
        this.pool.push(...more.filter((t) => !known.has(t.id)));
        if (this.pool.every((t) => this.used.has(t.id))) this.used = new Set(items.map((i) => i.track.id));
        items = [...items, ...this.batch(NEXT_BATCH - reqs.length - items.length, seed)];
      }
      return [...reqs.map((t) => ({ track: t, reason: 'Pedido' })), ...items];
    } finally { this.busy = false; }
  }

  private need(): PartySessionHost<T, E> {
    if (!this.host) throw new Error('PartySession sem host');
    return this.host;
  }

  private batch(limit: number, seed?: string): Item<T>[] {
    if (limit <= 0) return [];
    const host = this.need();
    const picks = partyQueue({
      candidates: this.pool, history: host.history, recommender: host.recommender,
      seedTrackIds: seed ? [seed] : undefined, limit, options: this.options,
      position: this.position, excludeIds: this.used, recentArtists: this.artists,
      lastEnergy: this.lastEnergy, lastBpm: this.lastBpm,
    });
    const byId = new Map(this.pool.map((t) => [t.id, t]));
    const items = picks.map((k) => ({ track: byId.get(k.trackId)!, reason: k.reason }));
    for (const { track } of items) {
      this.used.add(track.id); this.artists.push(track.artist); this.position++;
      this.lastEnergy = estimateEnergy(track); this.lastBpm = track.bpm ?? this.lastBpm;
    }
    return items;
  }
}
