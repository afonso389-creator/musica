// Motores de reprodução: <audio> (Jamendo + previews Deezer) e Spotify (faixas completas).
import type { AppTrack } from './db';
import { deezer } from './deezer';
import { createSpotifyPlayer, playUri, resolveUri, type SpPlayer } from './spotify';

export interface Handlers {
  time(pos: number, dur: number): void;
  play(): void;
  pause(): void;
  ended(): void;
  error(msg: string): void;
}

export interface Engine {
  kind: 'audio' | 'spotify';
  load(t: AppTrack, autoplay: boolean): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  seek(s: number): void;
  volume(v: number): void;
  stop(): void;
}

export class AudioEngine implements Engine {
  kind = 'audio' as const;
  a = new Audio();
  private token = 0;
  constructor(private h: Handlers) {
    const a = this.a;
    a.preload = 'auto';
    a.addEventListener('timeupdate', () => h.time(a.currentTime, isFinite(a.duration) ? a.duration : 0));
    a.addEventListener('play', () => h.play());
    a.addEventListener('pause', () => { if (!a.ended) h.pause(); });
    a.addEventListener('ended', () => h.ended());
    a.addEventListener('error', () => { if (a.getAttribute('src')) h.error('Não foi possível tocar esta faixa.'); });
  }
  async load(t: AppTrack, autoplay: boolean) {
    const my = ++this.token;
    let url = t.streamUrl;
    if (t.source === 'deezer') {
      try { url = (await deezer.fresh(t.id)).preview || url; } catch { /* usa a guardada */ }
    }
    if (my !== this.token) return;
    this.a.src = url;
    if (autoplay) await this.play();
  }
  async play() {
    try { await this.a.play(); } catch (e) {
      if ((e as Error).name === 'NotAllowedError') this.h.error('Toca no play para começar.');
    }
  }
  pause() { this.a.pause(); }
  seek(s: number) { this.a.currentTime = s; }
  volume(v: number) { this.a.volume = v; }
  stop() { this.token++; this.a.pause(); this.a.removeAttribute('src'); this.a.load(); }
}

export class SpotifyEngine implements Engine {
  kind = 'spotify' as const;
  private uri: string | null = null;
  private wasPlaying = false;
  private timer = 0;
  private endedFired = false;
  private constructor(private h: Handlers, private player: SpPlayer, private deviceId: string) {
    player.addListener('player_state_changed', ((s: Parameters<SpotifyEngine['onState']>[0]) => this.onState(s)) as (d: never) => void);
    this.timer = window.setInterval(async () => {
      if (!this.uri || !this.wasPlaying) return;
      const s = await player.getCurrentState();
      if (s) h.time(s.position / 1000, s.duration / 1000);
    }, 500);
  }
  static async create(h: Handlers) {
    const { player, deviceId } = await createSpotifyPlayer(h.error);
    return new SpotifyEngine(h, player, deviceId);
  }
  private onState(s: { paused: boolean; position: number; duration: number; track_window: { current_track?: { uri: string }; previous_tracks: { uri: string }[] } } | null) {
    if (!s || !this.uri) return;
    const cur = s.track_window.current_track?.uri;
    const finished = s.paused && s.position === 0 && (s.track_window.previous_tracks.some((t) => t.uri === this.uri) || cur !== this.uri);
    if (finished && this.wasPlaying && !this.endedFired) {
      this.endedFired = true;
      this.wasPlaying = false;
      this.h.ended();
      return;
    }
    if (cur !== this.uri) return;
    this.h.time(s.position / 1000, s.duration / 1000);
    if (s.paused && this.wasPlaying) { this.wasPlaying = false; this.h.pause(); }
    if (!s.paused && !this.wasPlaying) { this.wasPlaying = true; this.h.play(); }
  }
  /** Devolve false se a faixa não existe no Spotify. */
  async resolve(t: AppTrack) {
    return resolveUri(t.id, t.title, t.artist, t.isrc);
  }
  async load(t: AppTrack, autoplay: boolean) {
    const uri = await this.resolve(t);
    if (!uri) throw new Error('notfound');
    this.uri = uri;
    this.endedFired = false;
    this.wasPlaying = false;
    await this.player.activateElement().catch(() => {});
    if (autoplay) await playUri(this.deviceId, uri);
    else this.pendingUri = uri;
  }
  private pendingUri: string | null = null;
  async play() {
    if (this.pendingUri) { const u = this.pendingUri; this.pendingUri = null; await playUri(this.deviceId, u); }
    else await this.player.resume();
  }
  pause() { this.player.pause(); }
  seek(s: number) { this.player.seek(Math.round(s * 1000)); }
  volume(v: number) { this.player.setVolume(v); }
  stop() { this.uri = null; this.pendingUri = null; this.wasPlaying = false; this.player.pause().catch(() => {}); }
  destroy() { clearInterval(this.timer); this.player.disconnect(); }
}
