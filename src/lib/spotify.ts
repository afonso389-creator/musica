// Spotify: login PKCE (sem servidor) + Web Playback SDK (requer conta Premium).
// Usado apenas como "leitor" de faixas completas; o catálogo vem da Deezer.
import { settings } from './db';

const SCOPES = 'streaming user-read-email user-read-private user-modify-playback-state user-read-playback-state';
export const DEFAULT_SPOTIFY_ID = (import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined) ?? '';

interface Tok { access: string; refresh: string; exp: number }

export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
export const spotifyClientId = () => settings.get('spotifyId', DEFAULT_SPOTIFY_ID) || DEFAULT_SPOTIFY_ID;

const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function spotifyLogin() {
  const id = spotifyClientId();
  if (!id) throw new Error('Falta o Client ID do Spotify (Definições).');
  const verifier = b64(crypto.getRandomValues(new Uint8Array(48)).buffer);
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  sessionStorage.setItem('sp_verifier', verifier);
  const p = new URLSearchParams({
    client_id: id, response_type: 'code', redirect_uri: redirectUri(), scope: SCOPES,
    code_challenge_method: 'S256', code_challenge: challenge,
  });
  location.href = `https://accounts.spotify.com/authorize?${p}`;
}

async function tokenReq(body: Record<string, string>): Promise<Tok> {
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: spotifyClientId(), ...body }),
  });
  if (!r.ok) throw new Error('Falha no login do Spotify.');
  const j = await r.json();
  const prev = settings.get<Tok | null>('spTok', null);
  const t = { access: j.access_token, refresh: j.refresh_token ?? prev?.refresh ?? '', exp: Date.now() + (j.expires_in - 60) * 1000 };
  settings.set('spTok', t);
  return t;
}

/** Trata o regresso do login (?code=...). Devolve true se ficou ligado. */
export async function handleRedirect(): Promise<boolean> {
  const q = new URLSearchParams(location.search);
  const code = q.get('code');
  if (!code && !q.get('error')) return false;
  history.replaceState(null, '', redirectUri() + location.hash);
  if (!code) return false;
  const verifier = sessionStorage.getItem('sp_verifier') ?? '';
  await tokenReq({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: verifier });
  return true;
}

export const isLinked = () => !!settings.get<Tok | null>('spTok', null)?.refresh;
export const spotifyLogout = () => settings.set('spTok', null);

export async function accessToken(): Promise<string> {
  const t = settings.get<Tok | null>('spTok', null);
  if (!t) throw new Error('Spotify não ligado.');
  if (Date.now() < t.exp) return t.access;
  return (await tokenReq({ grant_type: 'refresh_token', refresh_token: t.refresh })).access;
}

async function api(path: string, init: RequestInit = {}) {
  const r = await fetch(`https://api.spotify.com/v1${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json', ...init.headers },
  });
  if (r.status === 204) return null;
  if (!r.ok) throw new Error(`Spotify ${r.status}`);
  return r.json();
}

const uriCache = new Map<string, string | null>(Object.entries(settings.get('spUris', {})));

/** Encontra a faixa equivalente no Spotify (por ISRC, senão título+artista). */
export async function resolveUri(key: string, title: string, artist: string, isrc?: string): Promise<string | null> {
  if (uriCache.has(key)) return uriCache.get(key)!;
  const clean = (s: string) => s.replace(/\(.*?\)|\[.*?\]|feat\..*/gi, '').replace(/["']/g, '').trim();
  const tries = [isrc && `isrc:${isrc}`, `track:${clean(title)} artist:${clean(artist)}`].filter(Boolean) as string[];
  let uri: string | null = null;
  for (const q of tries) {
    const j = await api(`/search?${new URLSearchParams({ q, type: 'track', limit: '1' })}`);
    uri = j?.tracks?.items?.[0]?.uri ?? null;
    if (uri) break;
  }
  uriCache.set(key, uri);
  settings.set('spUris', Object.fromEntries([...uriCache].slice(-2000)));
  return uri;
}

export const playUri = (deviceId: string, uri: string, positionMs = 0) =>
  api(`/me/player/play?device_id=${deviceId}`, { method: 'PUT', body: JSON.stringify({ uris: [uri], position_ms: positionMs }) });

// ---- Web Playback SDK ----
declare global {
  interface Window { onSpotifyWebPlaybackSDKReady?: () => void; Spotify?: { Player: new (o: object) => SpPlayer } }
}
export interface SpState { paused: boolean; position: number; duration: number; track_window: { current_track?: { uri: string }; previous_tracks: { uri: string }[] } }
export interface SpPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  addListener(ev: string, cb: (d: never) => void): void;
  getCurrentState(): Promise<SpState | null>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  seek(ms: number): Promise<void>;
  setVolume(v: number): Promise<void>;
  activateElement(): Promise<void>;
}

let sdkP: Promise<void> | null = null;
function loadSdk() {
  if (!sdkP) sdkP = new Promise((res, rej) => {
    window.onSpotifyWebPlaybackSDKReady = () => res();
    const s = document.createElement('script');
    s.src = 'https://sdk.scdn.co/spotify-player.js';
    s.onerror = () => rej(new Error('Não foi possível carregar o leitor do Spotify.'));
    document.head.appendChild(s);
  });
  return sdkP;
}

export async function createSpotifyPlayer(onError: (msg: string) => void): Promise<{ player: SpPlayer; deviceId: string }> {
  await loadSdk();
  const player = new window.Spotify!.Player({
    name: 'Música (app)',
    getOAuthToken: (cb: (t: string) => void) => { accessToken().then(cb).catch(() => onError('Sessão do Spotify expirou; liga de novo nas Definições.')); },
    volume: settings.get('volume', 0.9),
  });
  const deviceId = await new Promise<string>((res, rej) => {
    player.addListener('ready', ((d: { device_id: string }) => res(d.device_id)) as (d: never) => void);
    player.addListener('initialization_error', ((e: { message: string }) => rej(new Error(e.message))) as (d: never) => void);
    player.addListener('authentication_error', (() => { onError('Sessão do Spotify inválida; liga de novo.'); rej(new Error('auth')); }) as (d: never) => void);
    player.addListener('account_error', (() => { onError('O Spotify exige conta Premium para tocar faixas completas.'); rej(new Error('premium')); }) as (d: never) => void);
    player.connect();
    setTimeout(() => rej(new Error('O leitor do Spotify não arrancou.')), 15000);
  });
  return { player, deviceId };
}
