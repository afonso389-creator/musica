// API pública da Deezer (sem chave): catálogo de artistas grandes + pré-visualizações de 30 s.
// A Deezer não envia cabeçalhos CORS, por isso usamos JSONP (output=jsonp), suportado oficialmente.
import type { AppTrack } from './db';

const API = 'https://api.deezer.com';
let seq = 0;

function jsonp<T>(path: string, params: Record<string, string | number> = {}, timeout = 12000): Promise<T> {
  return new Promise((resolve, reject) => {
    const cb = `__dz${Date.now()}_${seq++}`;
    const p = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), output: 'jsonp', callback: cb });
    const s = document.createElement('script');
    const w = window as unknown as Record<string, unknown>;
    // depois de terminar, deixa um callback vazio durante 1 min para uma resposta tardia não dar erro
    const done = () => { w[cb] = () => {}; s.remove(); clearTimeout(t); setTimeout(() => { delete w[cb]; }, 60000); };
    const t = setTimeout(() => { done(); reject(new Error('A Deezer não respondeu.')); }, timeout);
    w[cb] = (data: T & { error?: { message?: string } }) => {
      done();
      if (data && (data as { error?: unknown }).error) reject(new Error(data.error?.message || 'Erro da Deezer.'));
      else resolve(data);
    };
    s.onerror = () => { done(); reject(new Error('Sem ligação à Deezer.')); };
    s.src = `${API}${path}?${p}`;
    document.head.appendChild(s);
  });
}

interface DTrack {
  id: number;
  title: string;
  duration: number;
  preview: string;
  rank?: number;
  isrc?: string;
  link?: string;
  artist: { id: number; name: string };
  album?: { id: number; title: string; cover_medium?: string; release_date?: string };
  release_date?: string;
  bpm?: number;
  explicit_lyrics?: boolean;
}

export interface DGenre { id: number; name: string; picture_medium?: string }
export interface DArtist { id: number; name: string; picture_medium?: string; nb_fan?: number }

function toTrack(d: DTrack, genres: string[] = []): AppTrack {
  const rd = d.release_date || d.album?.release_date;
  return {
    id: 'deezer:' + d.id,
    source: 'deezer',
    title: d.title,
    artist: d.artist.name,
    album: d.album?.title,
    genres,
    tags: [],
    durationSec: d.duration,
    year: rd ? Number(rd.slice(0, 4)) || undefined : undefined,
    bpm: d.bpm || undefined,
    streamUrl: d.preview,
    artworkUrl: d.album?.cover_medium,
    shareUrl: d.link,
    popularity: d.rank ? Math.min(1, d.rank / 1_000_000) : undefined,
    isrc: d.isrc,
    artistRef: String(d.artist.id),
    isPreview: true,
    explicit: d.explicit_lyrics,
  };
}

type List<T> = { data: T[] };
const norm = (g: string) => g.toLowerCase();

export const deezer = {
  async search(q: string, limit = 25) {
    const r = await jsonp<List<DTrack>>('/search', { q, limit });
    return r.data.filter((d) => d.preview).map((d) => toTrack(d));
  },
  async genres() {
    const r = await jsonp<List<DGenre>>('/genre');
    return r.data.filter((g) => g.id !== 0);
  },
  async chart(genre?: DGenre, limit = 40) {
    const r = await jsonp<List<DTrack>>(`/chart/${genre?.id ?? 0}/tracks`, { limit });
    return r.data.filter((d) => d.preview).map((d) => toTrack(d, genre ? [norm(genre.name)] : []));
  },
  async artistTop(artistId: string, genres: string[] = [], limit = 10) {
    const r = await jsonp<List<DTrack>>(`/artist/${artistId}/top`, { limit });
    return r.data.filter((d) => d.preview).map((d) => toTrack(d, genres));
  },
  async related(artistId: string) {
    const r = await jsonp<List<DArtist>>(`/artist/${artistId}/related`, { limit: 10 });
    return r.data;
  },
  async artistRadio(artistId: string, genres: string[] = []) {
    const r = await jsonp<List<DTrack>>(`/artist/${artistId}/radio`, { limit: 25 });
    return r.data.filter((d) => d.preview).map((d) => toTrack(d, genres));
  },
  async playlists(q: string, playlists = 2, perPlaylist = 25) {
    const r = await jsonp<List<{ id: number; title: string }>>('/search/playlist', { q, limit: playlists });
    const out = await Promise.all(r.data.slice(0, playlists).map(async (pl) => {
      const t = await jsonp<List<DTrack>>(`/playlist/${pl.id}/tracks`, { limit: perPlaylist });
      return t.data.filter((d) => d.preview).map((d) => { const x = toTrack(d); x.tags = ['playlist:' + pl.title.toLowerCase()]; return x; });
    }));
    return out.flat();
  },
  // A URL de preview expira: obter uma fresca antes de tocar.
  async fresh(id: string): Promise<{ preview: string; isrc?: string; bpm?: number }> {
    const d = await jsonp<DTrack>(`/track/${id.replace('deezer:', '')}`);
    return { preview: d.preview, isrc: d.isrc, bpm: d.bpm };
  },
};
