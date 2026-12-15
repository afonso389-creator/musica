// Armazenamento local (IndexedDB): faixas vistas, eventos de audição e playlists.
import type { ListenEvent, Track } from '../recommender/types';

export interface AppTrack extends Track {
  streamUrl: string;
  artworkUrl?: string;
  shareUrl?: string;
  license?: string;
  artistRef?: string; // id do artista na fonte
  vocalInstrumental?: 'vocal' | 'instrumental';
  speed?: 'verylow' | 'low' | 'medium' | 'high' | 'veryhigh';
  explicit?: boolean;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
}

const DB = 'musica-db';
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('tracks', { keyPath: 'id' });
        d.createObjectStore('events', { autoIncrement: true });
        d.createObjectStore('playlists', { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
  const d = await open();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res((req ? req.result : undefined) as T);
    t.onerror = () => rej(t.error);
  });
}

export const db = {
  allTracks: () => tx<AppTrack[]>('tracks', 'readonly', (s) => s.getAll()),
  putTracks: async (ts: AppTrack[]) => {
    const d = await open();
    await new Promise<void>((res, rej) => {
      const t = d.transaction('tracks', 'readwrite');
      const s = t.objectStore('tracks');
      for (const x of ts) s.put(x);
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
  },
  allEvents: () => tx<ListenEvent[]>('events', 'readonly', (s) => s.getAll()),
  addEvent: (e: ListenEvent) => tx<void>('events', 'readwrite', (s) => s.add(e)),
  clearEvents: () => tx<void>('events', 'readwrite', (s) => s.clear()),
  allPlaylists: () => tx<Playlist[]>('playlists', 'readonly', (s) => s.getAll()),
  putPlaylist: (p: Playlist) => tx<void>('playlists', 'readwrite', (s) => s.put(p)),
  deletePlaylist: (id: string) => tx<void>('playlists', 'readwrite', (s) => s.delete(id)),
};

export const settings = {
  get<T>(k: string, def: T): T {
    try {
      const v = localStorage.getItem('musica:' + k);
      return v == null ? def : (JSON.parse(v) as T);
    } catch {
      return def;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem('musica:' + k, JSON.stringify(v));
    } catch {
      /* ignorar */
    }
  },
};
