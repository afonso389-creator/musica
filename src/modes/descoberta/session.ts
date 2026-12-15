// Sessão do modo Descoberta, fora do React: continua a encher a fila mesmo com a página do modo fechada.
// O componente só a mostra e a controla.
import type { ModeHost } from '../modeTypes';
import { buildArtistMemory, mainArtistKey } from './artists';
import { DEFAULT_OPTIONS, discoveryQueue, type DiscoveryOptions } from './discoveryQueue';
import { discoveryFetchPlan, gatherDiscoveryCandidates } from './sources';

export const LISTEN_CONTEXT = 'discovery';
export const FIRST_BATCH = 20;
export const REFILL_BATCH = 10;

type Item = { track: ModeHost['catalog'][number]; reason?: string };

export interface SessionArtist { key: string; name: string; title: string }
export interface SessionSnapshot { active: boolean; artists: SessionArtist[] }

class DiscoverySession {
  private host: ModeHost | null = null;
  private options: DiscoveryOptions = DEFAULT_OPTIONS;
  private queuedIds = new Set<string>();
  private queuedArtists = new Set<string>();
  private refilling = false;
  private snap: SessionSnapshot = { active: false, artists: [] };
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = (): SessionSnapshot => this.snap;
  private emit(next: Partial<SessionSnapshot>) { this.snap = { ...this.snap, ...next }; this.listeners.forEach((l) => l()); }

  /** O host mais recente (histórico atualizado). Chamar sempre que o componente renderiza. */
  attach(host: ModeHost) { this.host = host; }

  /** A faixa é de um artista posto na fila por esta sessão? */
  isSessionArtist(t: { artist: string; title: string } | null | undefined): boolean {
    return !!t && this.snap.active && this.queuedArtists.has(mainArtistKey(t));
  }

  private async batch(limit: number): Promise<Item[]> {
    const host = this.host;
    if (!host) return [];
    const memory = buildArtistMemory(host.history, host.catalog);
    const plan = discoveryFetchPlan(host.history, host.catalog, memory, this.options, { fullLengthDeezer: host.fullLengthDeezer });
    const candidates = await gatherDiscoveryCandidates(host, plan);
    const picks = discoveryQueue({
      candidates, history: host.history, catalog: host.catalog, recommender: host.recommender, limit,
      options: this.options, fullLengthDeezer: host.fullLengthDeezer, memory,
      excludeTrackIds: this.queuedIds, excludeArtistKeys: this.queuedArtists,
    });
    for (const p of picks) { this.queuedIds.add(p.track.id); this.queuedArtists.add(p.artistKey); }
    return picks.map((p) => ({ track: p.track, reason: p.reason }));
  }

  /** Começa: devolve false se não encontrou nada. Lança erro se as fontes falharem. */
  async start(host: ModeHost, options: DiscoveryOptions): Promise<boolean> {
    this.attach(host);
    this.options = options;
    this.queuedIds.clear(); this.queuedArtists.clear();
    const items = await this.batch(FIRST_BATCH);
    if (!items.length) return false;
    host.playQueue(items, LISTEN_CONTEXT);
    this.emit({ active: true, artists: [] });
    // O host chama isto quando faltam < 3 faixas, mesmo com o ecrã do modo fechado.
    host.setRefill((np) => { this.noteNowPlaying(np); return this.refill(); });
    return true;
  }

  stop() {
    this.host?.setRefill(null);
    this.emit({ active: false });
  }

  /** Quando o modo deixa de estar ativo (outro modo ou outra reprodução começou). */
  deactivate() { if (this.snap.active) this.stop(); }

  /** Mais faixas para o fim da fila (chamado pelo host via setRefill). */
  async refill(): Promise<Item[]> {
    if (!this.snap.active || this.refilling) return [];
    this.refilling = true;
    try { return await this.batch(REFILL_BATCH); } catch { return []; } finally { this.refilling = false; }
  }

  noteNowPlaying(np: ModeHost['nowPlaying']) {
    if (!np || !this.isSessionArtist(np)) return;
    const key = mainArtistKey(np);
    if (this.snap.artists.some((a) => a.key === key)) return;
    this.emit({ artists: [{ key, name: np.artist, title: np.title }, ...this.snap.artists] });
  }
}

/** Uma sessão por app (o modo só pode estar ativo uma vez). */
export const discoverySession = new DiscoverySession();
