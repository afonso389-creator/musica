import { useMemo, useRef } from 'react';
import { useStore } from '../lib/store';
import { deezer } from '../lib/deezer';
import { fetchRaw } from '../lib/jamendo';
import type { AppTrack } from '../lib/db';
import { createRecommender } from '../recommender';
import type { ModeHost, ModeTrack } from './modeTypes';

const recommender = createRecommender();

/** ModeHost estável: os campos são getters vivos (servem também a código fora do React, ex. temporizadores). */
export function useModeHost(): ModeHost {
  const st = useStore();
  const ref = useRef(st);
  ref.current = st;
  const cat = useRef<{ src: unknown; list: ModeTrack[] }>({ src: null, list: [] });

  return useMemo<ModeHost>(() => {
    const s = () => ref.current;
    const keep = (p: Promise<AppTrack[]>) => p.then((ts) => { s().remember(ts); return ts as ModeTrack[]; });
    const genre = (name?: string) => (name ? s().dzGenres.find((g) => g.name.toLowerCase() === name.toLowerCase()) : undefined);
    const store = (items: { track: ModeTrack }[]) => {
      const cur = s();
      cur.remember(items.map((i) => ({ ...cur.tracks.get(i.track.id), ...(i.track as AppTrack) })));
    };
    return {
      recommender,
      get history() { return s().events; },
      get catalog() {
        const t = s().tracks;
        if (cat.current.src !== t) cat.current = { src: t, list: [...t.values()] };
        return cat.current.list;
      },
      get fullLengthDeezer() { return s().spotifyFull; },
      jamendo: (params) => keep(fetchRaw(s().clientId, params)),
      deezerSearch: (q, limit = 25) => keep(deezer.search(q, limit)),
      deezerPlaylists: (q, o) => keep(deezer.playlists(q, o?.playlists ?? 2, o?.perPlaylist ?? 25)),
      deezerChart: (g, limit = 40) => keep(deezer.chart(genre(g), limit)),
      deezerRelated: async (artistRef, o) => {
        const rel = await deezer.related(artistRef);
        const lists = await Promise.all(rel.slice(0, o?.artists ?? 5).map((a) => deezer.artistTop(String(a.id), [], o?.perArtist ?? 5).catch(() => [])));
        return keep(Promise.resolve(lists.flat()));
      },
      deezerArtistTop: (artistRef, limit = 10) => keep(deezer.artistTop(artistRef, [], limit)),
      setRefill: (fn) => s().setModeRefill(fn as never),
      playQueue: (items, ctx) => {
        if (!items.length) return;
        store(items);
        s().modeQueued(items.map((i) => i.track.id), ctx);
        setTimeout(() => s().playList(items.map((i) => i.track.id), 0, ctx, new Map(items.map((i) => [i.track.id, i.reason ?? '']))), 0);
      },
      appendQueue: (items, ctx) => {
        if (!items.length) return;
        store(items);
        s().modeQueued(items.map((i) => i.track.id), ctx);
        s().appendItems(items.map((i) => ({ trackId: i.track.id, reason: i.reason })), ctx);
      },
      pause: () => { if (s().playing) s().toggle(); },
      resume: () => { if (!s().playing) s().toggle(); },
      next: () => s().next(),
      previous: () => s().prev(),
      setLiked: (id, liked) => { if (s().liked.has(id) !== liked) s().toggleLike(id); },
      isLiked: (id) => s().liked.has(id),
      setVolumeMultiplier: (m) => s().setVolumeMultiplier(m),
      get nowPlaying() { return s().current; },
      get isPlaying() { return s().playing; },
      get remaining() { const c = s(); return Math.max(0, c.queue.length - c.index - 1); },
    };
  }, []);
}
