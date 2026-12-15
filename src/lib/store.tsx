import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { db, settings, type AppTrack, type Playlist } from './db';
import { DEFAULT_CLIENT_ID, fetchTracks, type Query } from './jamendo';
import { deezer, type DGenre } from './deezer';
import { AudioEngine, SpotifyEngine, type Engine, type Handlers } from './engines';
import { handleRedirect, isLinked, spotifyLogin, spotifyLogout } from './spotify';
import { createRecommender, jamendoTagsToExplore, type ListenEvent, type ListenEventType, type Recommendation } from '../recommender';

type Ctx = ListenEvent['context'];
export interface QueueItem { trackId: string; context: Ctx; reason?: string }
export type ModeRefill = (now: AppTrack | null) => { track: AppTrack; reason?: string }[] | Promise<{ track: AppTrack; reason?: string }[]>;
export type SpotifyStatus = 'off' | 'connecting' | 'ready' | 'error' | 'unsupported';

interface Store {
  ready: boolean;
  tracks: Map<string, AppTrack>;
  events: ListenEvent[];
  playlists: Playlist[];
  liked: Set<string>;
  disliked: Set<string>;
  queue: QueueItem[];
  index: number;
  current: AppTrack | null;
  playing: boolean;
  loading: boolean;
  position: number;
  duration: number;
  volume: number;
  error: string | null;
  notice: string | null;
  engineKind: 'audio' | 'spotify';
  clientId: string;
  spotifyId: string;
  spotify: SpotifyStatus;
  prefs: { genres: string[]; artists: string[] };
  onboarded: boolean;
  autoplay: boolean;
  dzGenres: DGenre[];
  remember: (ts: AppTrack[]) => void;
  search: (q: string) => Promise<{ big: AppTrack[]; indie: AppTrack[]; errors: string[] }>;
  jamendo: (q: Query) => Promise<AppTrack[]>;
  playList: (ids: string[], start: number, context: Ctx, reasons?: Map<string, string>) => void;
  playNext: (id: string) => void;
  addToQueue: (id: string) => void;
  removeFromQueue: (i: number) => void;
  jump: (i: number) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (s: number) => void;
  setVolume: (v: number) => void;
  toggleLike: (id: string) => void;
  dislike: (id: string) => void;
  startRadio: (id: string) => Promise<void>;
  recommend: (limit: number, seeds?: string[]) => Recommendation[];
  explore: () => Promise<void>;
  createPlaylist: (name: string, ids?: string[]) => Promise<Playlist>;
  addToPlaylist: (pid: string, id: string) => Promise<void>;
  removeFromPlaylist: (pid: string, idx: number) => Promise<void>;
  renamePlaylist: (pid: string, name: string) => Promise<void>;
  deletePlaylist: (pid: string) => Promise<void>;
  setClientId: (s: string) => void;
  setSpotifyId: (s: string) => void;
  connectSpotify: () => void;
  disconnectSpotify: () => void;
  setPrefs: (p: { genres: string[]; artists: string[] }) => void;
  setAutoplay: (b: boolean) => void;
  clearHistory: () => Promise<void>;
  dismiss: () => void;
  activeMode: string | null;
  setActiveMode: (id: string | null) => void;
  /** O modo enviou faixas para tocar (playQueue/appendQueue): guarda o contexto e as faixas para reabastecer. */
  modeQueued: (ids: string[], context: string) => void;
  setModeRefill: (fn: ModeRefill | null) => void;
  setVolumeMultiplier: (m: number) => void;
  appendItems: (items: { trackId: string; reason?: string }[], context: Ctx) => void;
  spotifyFull: boolean;
}

const C = createContext<Store | null>(null);
export const useStore = () => useContext(C)!;
const engine = createRecommender();
export const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const rnd = (n: number) => Math.floor(Math.random() * n);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [tracks, setTracks] = useState(new Map<string, AppTrack>());
  const [events, setEvents] = useState<ListenEvent[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>(() => settings.get('queue', []));
  const [index, setIndex] = useState<number>(() => settings.get('index', -1));
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);
  playingRef.current = playing;
  const [loading, setLoading] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVol] = useState<number>(() => settings.get('volume', 0.9));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [engineKind, setEngineKind] = useState<'audio' | 'spotify'>('audio');
  const [clientId, setCid] = useState<string>(() => settings.get('clientId', DEFAULT_CLIENT_ID) || DEFAULT_CLIENT_ID);
  const [spotifyId, setSid] = useState<string>(() => settings.get('spotifyId', ''));
  const [spotify, setSpotify] = useState<SpotifyStatus>('off');
  const [prefs, setPrefsS] = useState(() => settings.get('prefs', { genres: [] as string[], artists: [] as string[] }));
  const [onboarded, setOnboarded] = useState(() => settings.get('onboarded', false));
  const [autoplay, setAutoplayS] = useState(() => settings.get('autoplay', true));
  const [activeMode, setActiveModeS] = useState<string | null>(null);
  const volMult = useRef(1);
  const mode = useRef<{ ctx: string | null; refill: ModeRefill | null; owner: string | null; pool: Set<string>; busy: boolean }>({ ctx: null, refill: null, owner: null, pool: new Set(), busy: false });
  const [dzGenres, setDzGenres] = useState<DGenre[]>(() => settings.get('dzGenres', []));

  const S = useRef({ tracks, events, queue, index, prefs, clientId, autoplay, dzGenres, activeMode, disliked: new Set<string>() });
  S.current = { tracks, events, queue, index, prefs, clientId, autoplay, dzGenres, activeMode, disliked: S.current?.disliked ?? new Set() };
  const session = useRef<{ trackId: string; started: boolean; maxPos: number; dur: number; preview: boolean; context: Ctx } | null>(null);
  const artistGenres = useRef(new Map<string, string[]>());

  // ---------- dados ----------
  useEffect(() => {
    (async () => {
      try {
        const [ts, es, ps] = await Promise.all([db.allTracks(), db.allEvents(), db.allPlaylists()]);
        for (const t of ts) if (t.artistRef && t.genres.length) artistGenres.current.set(t.source + t.artistRef, t.genres);
        setTracks(new Map(ts.map((t) => [t.id, t])));
        setEvents(es);
        setPlaylists(ps.sort((a, b) => a.createdAt - b.createdAt));
      } catch {
        setError('O armazenamento do browser não está disponível; o histórico não será guardado.');
      }
      setReady(true);
    })();
    deezer.genres().then((g) => { setDzGenres(g); settings.set('dzGenres', g); }).catch(() => {});
  }, []);

  useEffect(() => {
    const cut = Math.max(0, queue.length - 300);
    settings.set('queue', queue.slice(cut));
    settings.set('index', Math.max(-1, index - cut));
  }, [queue, index]);

  const remember = useCallback((ts: AppTrack[]) => {
    if (!ts.length) return;
    const ag = artistGenres.current;
    for (const t of ts) if (t.artistRef && t.genres.length) ag.set(t.source + t.artistRef, t.genres);
    const merged = ts.map((t) => {
      const old = S.current.tracks.get(t.id);
      const genres = t.genres.length ? t.genres : old?.genres.length ? old.genres : (t.artistRef && ag.get(t.source + t.artistRef)) || [];
      return { ...old, ...t, genres, isrc: t.isrc ?? old?.isrc };
    });
    setTracks((m) => {
      const n = new Map(m);
      for (const t of merged) n.set(t.id, t);
      return n;
    });
    db.putTracks(merged).catch(() => {});
  }, []);

  const jamendo = useCallback(async (q: Query) => {
    const ts = await fetchTracks(S.current.clientId, q);
    remember(ts);
    return ts;
  }, [remember]);

  const dz = useCallback(async (p: Promise<AppTrack[]>) => {
    const ts = await p;
    remember(ts);
    return ts;
  }, [remember]);

  const search = useCallback(async (q: string) => {
    const errors: string[] = [];
    const [a, b] = await Promise.allSettled([dz(deezer.search(q, 25)), S.current.clientId ? jamendo({ search: q, limit: 20 }) : Promise.resolve([])]);
    if (a.status === 'rejected') errors.push((a.reason as Error).message);
    if (b.status === 'rejected') errors.push((b.reason as Error).message);
    return { big: a.status === 'fulfilled' ? a.value : [], indie: b.status === 'fulfilled' ? b.value : [], errors };
  }, [dz, jamendo]);

  const log = useCallback((trackId: string, type: ListenEventType, extra?: Partial<ListenEvent>) => {
    const t = S.current.tracks.get(trackId);
    const e: ListenEvent = { trackId, type, at: Date.now(), positionSec: 0, durationSec: t?.durationSec ?? 0, ...extra };
    setEvents((es) => [...es, e]);
    db.addEvent(e).catch(() => {});
  }, []);

  // fecha a sessão de audição: regista 'complete' ou 'skip'
  const closeSession = useCallback(() => {
    const s = session.current;
    session.current = null;
    if (!s || !s.started) return;
    const t = S.current.tracks.get(s.trackId);
    const full = t?.durationSec || s.dur;
    const span = s.preview ? s.dur || 30 : full;
    const frac = span ? s.maxPos / span : 0;
    const extra = { positionSec: s.maxPos, durationSec: full, context: s.context, isPreview: s.preview };
    if (frac >= 0.9) log(s.trackId, 'complete', extra);
    else if (s.preview ? frac < 0.5 : s.maxPos < 30 || frac < 0.5) log(s.trackId, 'skip', extra);
  }, [log]);

  const liked = useMemo(() => {
    const s = new Set<string>();
    for (const e of events) {
      if (e.type === 'like') s.add(e.trackId);
      else if (e.type === 'unlike' || e.type === 'dislike') s.delete(e.trackId);
    }
    return s;
  }, [events]);
  const disliked = useMemo(() => {
    const s = new Set<string>();
    for (const e of events) {
      if (e.type === 'dislike') s.add(e.trackId);
      else if (e.type === 'like') s.delete(e.trackId);
    }
    return s;
  }, [events]);

  S.current.disliked = disliked;
  const current = index >= 0 && index < queue.length ? tracks.get(queue[index].trackId) ?? null : null;

  const recommend = useCallback((limit: number, seeds?: string[]) => {
    const { tracks, events, prefs, queue, index } = S.current;
    const upcoming = new Set(queue.slice(index).map((q) => q.trackId));
    const full = spEng.current != null;
    const candidates = [...tracks.values()].filter((t) => !upcoming.has(t.id) || seeds?.includes(t.id)).map((t) => (full && t.isPreview ? { ...t, isPreview: false } : t));
    try {
      return engine.recommend({ candidates, history: events, seedTrackIds: seeds, limit, mode: seeds?.length ? 'autoplay' : 'forYou', preferences: prefs });
    } catch (e) {
      console.error('recomendador', e);
      return [];
    }
  }, []);

  const genreByName = (n: string) => S.current.dzGenres.find((g) => g.name.toLowerCase() === n.toLowerCase());

  // alarga o catálogo com faixas novas à volta dos gostos do utilizador
  const explore = useCallback(async () => {
    const { events, tracks, prefs, clientId } = S.current;
    const tags = jamendoTagsToExplore(events, [...tracks.values()]);
    const wanted = [...new Set([...tags, ...prefs.genres.map((g) => g.toLowerCase())])].slice(0, 4);
    const jobs: Promise<unknown>[] = [dz(deezer.chart(undefined, 50))];
    for (const g of wanted) {
      const dg = genreByName(g);
      if (dg) jobs.push(dz(deezer.chart(dg, 40)));
    }
    // artistas de que gosta -> top e relacionados
    const likedArtists = new Map<string, string[]>();
    for (const e of events.slice(-300)) {
      const t = tracks.get(e.trackId);
      if (t?.source === 'deezer' && t.artistRef && (e.type === 'like' || e.type === 'complete')) likedArtists.set(t.artistRef, t.genres);
    }
    for (const [a, g] of [...likedArtists].slice(-3)) {
      jobs.push(dz(deezer.artistRadio(a, g)));
      jobs.push(deezer.related(a).then((rs) => Promise.all(rs.slice(0, 3).map((r) => dz(deezer.artistTop(String(r.id), g, 5))))));
    }
    for (const a of prefs.artists.slice(0, 3)) {
      jobs.push(deezer.search(`artist:"${a}"`, 10).then((ts) => dz(Promise.resolve(ts))));
    }
    if (clientId) {
      jobs.push(jamendo({ order: 'popularity_week', limit: 30 }));
      for (const g of wanted.slice(0, 2)) jobs.push(jamendo({ tags: [g], order: 'popularity_month', limit: 20, offset: rnd(3) * 20 }));
    }
    await Promise.allSettled(jobs);
  }, [dz, jamendo]);

  // ---------- motores de reprodução ----------
  const nextRef = useRef<() => void>(() => {});
  const handlers: Handlers = useMemo(() => ({
    time: (pos, dur) => {
      setPosition(pos);
      if (dur) setDuration(dur);
      const s = session.current;
      if (s) { s.maxPos = Math.max(s.maxPos, pos); if (dur) s.dur = dur; }
    },
    play: () => {
      setPlaying(true);
      setLoading(false);
      setError(null);
      const s = session.current;
      if (s && !s.started) { s.started = true; log(s.trackId, 'play', { context: s.context }); }
    },
    pause: () => setPlaying(false),
    ended: () => {
      const s = session.current;
      if (s) s.maxPos = Math.max(s.maxPos, s.dur);
      nextRef.current();
    },
    error: (m) => {
      setLoading(false);
      if (m === 'Não foi possível tocar esta faixa.') {
        setError(m + ' A passar à seguinte…');
        setTimeout(() => nextRef.current(), 1500);
      } else setError(m);
    },
  }), [log]);
  const audioEng = useMemo(() => new AudioEngine(handlers), [handlers]);
  const spEng = useRef<SpotifyEngine | null>(null);
  const active = useRef<Engine>(audioEng);

  const startSpotify = useCallback(async () => {
    if (spEng.current) return;
    if (IS_MOBILE) { setSpotify('unsupported'); return; }
    setSpotify('connecting');
    try {
      spEng.current = await SpotifyEngine.create(handlers);
      spEng.current.volume(settings.get('volume', 0.9));
      setSpotify('ready');
    } catch (e) {
      setSpotify('error');
      if ((e as Error).message !== 'premium' && (e as Error).message !== 'auth') setError((e as Error).message);
    }
  }, [handlers]);

  useEffect(() => {
    handleRedirect()
      .then((ok) => { if (ok) setNotice('Spotify ligado. As faixas de artistas grandes tocam agora completas.'); })
      .catch((e) => setError((e as Error).message))
      .finally(() => { if (isLinked()) startSpotify(); });
  }, [startSpotify]);

  const loadToken = useRef(0);
  const loadTrack = useCallback(async (t: AppTrack, ctx: Ctx, autoplay: boolean) => {
    const my = ++loadToken.current;
    active.current.stop();
    setPlaying(false);
    setPosition(0);
    setDuration(t.durationSec);
    setLoading(autoplay);
    setError(null);
    session.current = { trackId: t.id, started: false, maxPos: 0, dur: t.durationSec, preview: false, context: ctx };
    if (t.source === 'deezer' && spEng.current) {
      try {
        await spEng.current.load(t, autoplay);
        if (my !== loadToken.current) return;
        active.current = spEng.current;
        setEngineKind('spotify');
        return;
      } catch (e) {
        if ((e as Error).message !== 'notfound') console.warn('spotify', e);
        if (my !== loadToken.current) return;
      }
    }
    if (session.current) session.current.preview = t.source === 'deezer';
    active.current = audioEng;
    setEngineKind('audio');
    audioEng.volume(settings.get('volume', 0.9) * volMult.current);
    await audioEng.load(t, autoplay);
  }, [audioEng]);

  const currentId = current?.id;
  const autoStart = useRef(false);
  const loadedKey = useRef('');
  useEffect(() => {
    if (!ready || !current) return;
    const key = index + ':' + current.id;
    if (loadedKey.current === key) return;
    loadedKey.current = key;
    loadTrack(current, queue[index]?.context, autoStart.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, currentId, index]);

  // Reabastece a fila de um modo ativo, mesmo com o ecrã do modo fechado.
  const refillMode = useCallback(async () => {
    const m = mode.current;
    if (m.busy || !m.ctx) return;
    m.busy = true;
    try {
      const { queue, index, tracks, events } = S.current;
      const now = tracks.get(queue[index]?.trackId) ?? null;
      let items: { track: AppTrack; reason?: string }[] = [];
      if (m.refill) {
        try { items = await m.refill(now); } catch (e) { console.warn('refill do modo', e); }
      }
      if (!items.length && m.pool.size) {
        // recurso: faixas que o modo já escolheu, sem repetir as das últimas 2 h nem as que estão na fila
        const recent = new Set(events.filter((e) => Date.now() - e.at < 2 * 3600e3).map((e) => e.trackId));
        const upcoming = new Set(queue.slice(index).map((q) => q.trackId));
        let pool = [...m.pool].filter((id) => !upcoming.has(id) && !S.current.disliked.has(id));
        const fresh = pool.filter((id) => !recent.has(id));
        if (fresh.length) pool = fresh;
        const cands = pool.map((id) => tracks.get(id)).filter(Boolean) as AppTrack[];
        const ranked = cands.length ? engine.recommend({ candidates: cands, history: events, limit: 10, mode: 'forYou', modeContext: m.ctx, seedTrackIds: now ? [now.id] : undefined, preferences: S.current.prefs }) : [];
        items = ranked.map((r) => ({ track: tracks.get(r.trackId)!, reason: r.reason }));
        if (!items.length) items = cands.sort(() => Math.random() - 0.5).slice(0, 10).map((track) => ({ track }));
      }
      if (items.length && mode.current.ctx === m.ctx) {
        remember(items.map((i) => i.track));
        for (const i of items) m.pool.add(i.track.id);
        const ctx = m.ctx;
        setQueue((q) => [...q, ...items.map((i) => ({ trackId: i.track.id, context: ctx as Ctx, reason: i.reason }))]);
      }
    } finally {
      m.busy = false;
    }
  }, [remember]);

  const clearMode = useCallback(() => {
    mode.current = { ctx: null, refill: null, owner: null, pool: new Set(), busy: false };
    setActiveModeS(null);
  }, []);

  const ensureMore = useCallback(async () => {
    const { queue, index, tracks, autoplay, activeMode } = S.current;
    if (activeMode) {
      // com refill registado: quando faltam < 3; sem ele, só na última faixa (o modo pode encher sozinho)
      if (index >= queue.length - (mode.current.refill ? 3 : 1)) refillMode();
      return;
    }
    if (!autoplay || index < queue.length - 2) return;
    const seedIds = queue.slice(Math.max(0, index - 2), index + 1).map((q) => q.trackId);
    let recs = recommend(10, seedIds);
    if (recs.length < 6) {
      const seed = tracks.get(seedIds[seedIds.length - 1]);
      try {
        if (seed?.source === 'deezer' && seed.artistRef) await dz(deezer.artistRadio(seed.artistRef, seed.genres));
        else if (seed?.genres.length) await jamendo({ tags: seed.genres.slice(0, 1), order: 'popularity_month', limit: 40, offset: rnd(4) * 40 });
        else await dz(deezer.chart(undefined, 50));
      } catch { /* sem rede */ }
      recs = recommend(10, seedIds);
    }
    if (recs.length) setQueue((q) => [...q, ...recs.map((r) => ({ trackId: r.trackId, context: 'radio' as Ctx, reason: r.reason }))]);
  }, [recommend, dz, jamendo, refillMode]);

  useEffect(() => { if (ready && current) ensureMore(); }, [ready, currentId, ensureMore]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = useCallback((i: number) => {
    if (i === S.current.index && session.current) {
      // tocar na faixa atual: volta ao início sem registar um salto
      active.current.seek(0);
      if (!playingRef.current) active.current.play();
      return;
    }
    closeSession();
    autoStart.current = true;
    loadedKey.current = '';
    setIndex(i);
  }, [closeSession]);

  const next = useCallback(() => {
    const { index, queue } = S.current;
    if (index + 1 < queue.length) go(index + 1);
    else { closeSession(); active.current.pause(); }
  }, [go, closeSession]);
  nextRef.current = next;

  const prev = useCallback(() => {
    if (position > 4) { active.current.seek(0); return; }
    if (S.current.index > 0) go(S.current.index - 1);
  }, [go, position]);

  useEffect(() => {
    const f = () => closeSession();
    window.addEventListener('pagehide', f);
    return () => window.removeEventListener('pagehide', f);
  }, [closeSession]);

  const toggle = useCallback(() => {
    if (!S.current.queue.length || !current) return;
    if (playing) active.current.pause();
    else {
      autoStart.current = true;
      if (!session.current) loadTrack(current, S.current.queue[S.current.index]?.context, true);
      else active.current.play();
    }
  }, [playing, current, loadTrack]);

  // Media Session (ecrã de bloqueio, auscultadores)
  useEffect(() => {
    if (!('mediaSession' in navigator) || !current) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current.title, artist: current.artist, album: current.album ?? '',
      artwork: current.artworkUrl ? [{ src: current.artworkUrl, sizes: '250x250' }] : [],
    });
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', () => active.current.play());
    ms.setActionHandler('pause', () => active.current.pause());
    ms.setActionHandler('nexttrack', () => nextRef.current());
    ms.setActionHandler('previoustrack', () => prev());
    try { ms.setActionHandler('seekto', (d) => d.seekTime != null && active.current.seek(d.seekTime)); } catch { /* */ }
  }, [current, prev]);

  const playList = useCallback((ids: string[], start: number, context: Ctx, reasons?: Map<string, string>) => {
    if (!ids.length) return;
    if (S.current.activeMode && context !== mode.current.ctx) clearMode();
    closeSession();
    const { queue, index } = S.current;
    const before = queue.slice(Math.max(0, index - 50), index + 1);
    const items = ids.map((trackId) => ({ trackId, context, reason: reasons?.get(trackId) || undefined }));
    autoStart.current = true;
    loadedKey.current = '';
    setQueue([...before, ...items]);
    setIndex(before.length + start);
  }, [closeSession, clearMode]);

  const playNext = useCallback((id: string) => {
    setQueue((q) => { const n = [...q]; n.splice(S.current.index + 1, 0, { trackId: id, context: 'library' }); return n; });
    setNotice('Vai tocar a seguir.');
  }, []);
  const addToQueue = useCallback((id: string) => { setQueue((q) => [...q, { trackId: id, context: 'library' }]); setNotice('Adicionada à fila.'); }, []);
  const removeFromQueue = useCallback((i: number) => {
    if (i === S.current.index) return;
    setQueue((q) => q.filter((_, j) => j !== i));
    if (i < S.current.index) setIndex((x) => x - 1);
  }, []);

  const startRadio = useCallback(async (id: string) => {
    const seed = S.current.tracks.get(id);
    try {
      if (seed?.source === 'deezer' && seed.artistRef) await dz(deezer.artistRadio(seed.artistRef, seed.genres));
      else if (seed?.genres.length && S.current.clientId) await jamendo({ tags: seed.genres.slice(0, 1), order: 'popularity_month', limit: 40 });
    } catch { /* */ }
    const recs = recommend(15, [id]);
    playList([id, ...recs.map((r) => r.trackId)], 0, 'radio', new Map(recs.map((r) => [r.trackId, r.reason ?? ''])));
  }, [dz, jamendo, recommend, playList]);

  const playlistsRef = useRef(playlists);
  playlistsRef.current = playlists;
  const savePl = async (p: Playlist) => {
    setPlaylists((ps) => (ps.some((x) => x.id === p.id) ? ps.map((x) => (x.id === p.id ? p : x)) : [...ps, p]));
    await db.putPlaylist(p).catch(() => {});
  };
  const findPl = (id: string) => playlistsRef.current.find((p) => p.id === id)!;

  const value: Store = {
    ready, tracks, events, playlists, liked, disliked, queue, index, current, playing, loading, position, duration, volume,
    error, notice, engineKind, clientId, spotifyId, spotify, prefs, onboarded, autoplay, dzGenres,
    remember, search, jamendo, playList, playNext, addToQueue, removeFromQueue,
    jump: go, toggle, next, prev,
    seek: (s) => { active.current.seek(s); setPosition(s); },
    setVolume: (v) => { audioEng.volume(v * volMult.current); spEng.current?.volume(v * volMult.current); setVol(v); settings.set('volume', v); },
    toggleLike: (id) => log(id, liked.has(id) ? 'unlike' : 'like'),
    dislike: (id) => {
      log(id, 'dislike');
      setNotice('Não vamos recomendar esta faixa outra vez.');
      if (S.current.queue[S.current.index]?.trackId === id) next();
      else setQueue((q) => q.filter((x, j) => x.trackId !== id || j <= S.current.index));
    },
    startRadio, recommend, explore,
    createPlaylist: async (name, ids = []) => { const p = { id: crypto.randomUUID(), name, trackIds: [...new Set(ids)], createdAt: Date.now() }; await savePl(p); setNotice(`Playlist “${name}” criada.`); return p; },
    addToPlaylist: async (pid, id) => { const p = findPl(pid); if (p.trackIds.includes(id)) { setNotice(`Já está em “${p.name}”.`); return; } await savePl({ ...p, trackIds: [...p.trackIds, id] }); setNotice(`Adicionada a “${p.name}”.`); },
    removeFromPlaylist: async (pid, idx) => { const p = findPl(pid); await savePl({ ...p, trackIds: p.trackIds.filter((_, i) => i !== idx) }); },
    renamePlaylist: async (pid, name) => savePl({ ...findPl(pid), name }),
    deletePlaylist: async (pid) => { setPlaylists((ps) => ps.filter((p) => p.id !== pid)); await db.deletePlaylist(pid).catch(() => {}); },
    setClientId: (s) => { setCid(s.trim()); settings.set('clientId', s.trim()); },
    setSpotifyId: (s) => { setSid(s.trim()); settings.set('spotifyId', s.trim()); },
    connectSpotify: () => { spotifyLogin().catch((e) => setError((e as Error).message)); },
    disconnectSpotify: () => {
      spotifyLogout();
      if (active.current === spEng.current) {
        spEng.current?.stop();
        active.current = audioEng;
        setEngineKind('audio');
        setPlaying(false);
        loadedKey.current = '';
        session.current = null;
      }
      spEng.current?.destroy();
      spEng.current = null;
      setSpotify('off');
    },
    setPrefs: (p) => { setPrefsS(p); settings.set('prefs', p); setOnboarded(true); settings.set('onboarded', true); },
    setAutoplay: (b) => { setAutoplayS(b); settings.set('autoplay', b); },
    clearHistory: async () => {
      // mantém gostos e "não gosto"; apaga plays, saltos e músicas ouvidas
      const keep = events.filter((e) => e.type === 'like' || e.type === 'unlike' || e.type === 'dislike');
      try { await db.clearEvents(); for (const e of keep) await db.addEvent(e); } catch { /* */ }
      setEvents(keep);
    },
    dismiss: () => { setError(null); setNotice(null); },
    activeMode,
    setActiveMode: (id) => { if (id) setActiveModeS(id); else { clearMode(); volMult.current = 1; } },
    modeQueued: (ids, ctx) => {
      const m = mode.current;
      if (m.ctx !== ctx) { m.ctx = ctx; m.pool = new Set(); }
      if (m.owner === '?') m.owner = ctx;           // refill registado antes da primeira fila deste modo
      else if (m.owner !== ctx) { m.refill = null; m.owner = null; }
      for (const id of ids) m.pool.add(id);
    },
    setModeRefill: (fn) => { const m = mode.current; m.refill = fn; m.owner = fn ? (m.ctx ?? '?') : null; },
    setVolumeMultiplier: (m) => {
      volMult.current = Math.max(0, Math.min(1, m));
      const v = settings.get('volume', 0.9) * volMult.current;
      audioEng.volume(v);
      spEng.current?.volume(v);
    },
    appendItems: (items, context) => setQueue((q) => [...q, ...items.map((i) => ({ trackId: i.trackId, context, reason: i.reason }))]),
    spotifyFull: spotify === 'ready',
  };

  return <C.Provider value={value}>{children}</C.Provider>;
}
