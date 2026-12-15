import { test } from 'vitest';
import assert from 'node:assert/strict';
import { artistKey, buildArtistMemory, favoriteArtists, isNewArtist, keptDiscoveries, trackArtistKeys, type TrackWithRef } from '../../../src/modes/descoberta/artists';
import { discoveryCandidates, discoveryQueue } from '../../../src/modes/descoberta/discoveryQueue';
import { discoveryFetchPlan, gatherDiscoveryCandidates, type DiscoveryHost } from '../../../src/modes/descoberta/sources';
import { DEFAULT_OPTIONS } from '../../../src/modes/descoberta/discoveryQueue';
import { createRecommender } from '../../../src/recommender';
import type { ListenEvent } from '../../../src/recommender/types';

const NOW = Date.UTC(2026, 11, 15);
const t = (id: string, artist: string, x: Partial<TrackWithRef> = {}): TrackWithRef =>
  ({ id: `jamendo:${id}`, source: 'jamendo', title: `Song ${id}`, artist, genres: ['indie'], tags: [], durationSec: 200, ...x });
const ev = (track: TrackWithRef, type: ListenEvent['type'], minsAgo = 60, context?: string): ListenEvent =>
  ({ trackId: track.id, type, at: NOW - minsAgo * 60_000, positionSec: type === 'skip' ? 10 : track.durationSec, durationSec: track.durationSec, context });
let seed = 1;
const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

test('nomes de artistas normalizados e colaborações separadas', () => {
  assert.equal(artistKey('The Weeknd'), 'weeknd');
  assert.equal(artistKey('Mariza'), artistKey('MARIZA '));
  assert.equal(artistKey('Ana Moura'), artistKey('Ána Moura'));
  assert.deepEqual(trackArtistKeys({ artist: 'Slow J, Gson & Papillon', title: 'X' }).sort(), ['gson', 'papillon', 'slow j']);
  assert.deepEqual(trackArtistKeys({ artist: 'Dino D\'Santiago', title: 'Nova (feat. Mayra Andrade)' }).sort(), ['dino dsantiago', 'mayra andrade']);
  // "e"/"and" não partem nomes de bandas
  assert.deepEqual(trackArtistKeys({ artist: 'Simon and Garfunkel', title: 'x' }), ['simon and garfunkel']);
});

test('artista já ouvido (mesmo noutra faixa ou como "feat.") não é novo', () => {
  const known = t('1', 'Slow J');
  const mem = buildArtistMemory([ev(known, 'play'), ev(known, 'complete')], [known], { now: NOW });
  assert.equal(isNewArtist(t('2', 'Slow J'), mem), false);
  assert.equal(isNewArtist(t('3', 'SLOW J'), mem), false);
  assert.equal(isNewArtist(t('4', 'Nova Artista', { title: 'Tema (feat. Slow J)' }), mem), false);
  assert.equal(isNewArtist(t('5', 'Nova Artista'), mem), true);
});

test('"segunda oportunidade" aceita artistas ouvidos 1-2 vezes sem opinião, nunca os de "Não gosto"', () => {
  const a = t('a', 'Pouco Ouvido'); const b = t('b', 'Detestado'); const c = t('c', 'Adorado');
  const mem = buildArtistMemory([ev(a, 'play'), ev(a, 'skip'), ev(b, 'play'), ev(b, 'dislike'), ev(c, 'play'), ev(c, 'like')], [a, b, c], { now: NOW });
  assert.equal(isNewArtist(t('a2', 'Pouco Ouvido'), mem, 'nunca'), false);
  assert.equal(isNewArtist(t('a2', 'Pouco Ouvido'), mem, 'segunda'), true);
  assert.equal(isNewArtist(t('b2', 'Detestado'), mem, 'segunda'), false);
  assert.equal(isNewArtist(t('c2', 'Adorado'), mem, 'segunda'), false);
});

test('artistas da biblioteca (knownArtists) contam como conhecidos', () => {
  const mem = buildArtistMemory([], [], { knownArtists: ['Mariza'] });
  assert.equal(isNewArtist(t('m', 'Mariza'), mem), false);
});

test('a fila só tem artistas novos, 1 faixa por artista por omissão', () => {
  const heard = [t('h1', 'Conhecido A'), t('h2', 'Conhecido B')];
  const history = heard.flatMap((h) => [ev(h, 'play'), ev(h, 'complete')]);
  const cands = [
    t('h1b', 'Conhecido A'), t('n1', 'Novo 1'), t('n1b', 'Novo 1'), t('n2', 'Novo 2'), t('n3', 'Novo 3'), t('x', 'Novo 4', { title: 'Y (feat. Conhecido B)' }),
  ];
  const q = discoveryQueue({ candidates: cands, history, catalog: heard, limit: 10, random: rng, now: NOW });
  const artists = q.map((p) => p.track.artist);
  assert.deepEqual([...artists].sort(), ['Novo 1', 'Novo 2', 'Novo 3']);
  assert.ok(q.every((p) => p.reason.startsWith('Artista novo')));
  const q2 = discoveryQueue({ candidates: cands, history, catalog: heard, limit: 10, random: rng, now: NOW, options: { perArtist: 2 } });
  assert.equal(q2.filter((p) => p.track.artist === 'Novo 1').length, 2);
});

test('previews: "Só completas" tira-as; a mesma música de 2 fontes fica com a versão completa', () => {
  const deez = t('d', 'Novo D', { id: 'deezer:1', source: 'deezer', isrc: 'PTX1', durationSec: 30 });
  const jam = t('j', 'Novo D', { isrc: 'ptx1' });
  const prevOnly = t('p', 'Novo P', { id: 'deezer:2', source: 'deezer', durationSec: 210 });
  const base = { history: [], catalog: [], limit: 10, random: rng, now: NOW };
  const c1 = discoveryCandidates({ ...base, candidates: [deez, jam, prevOnly], fullLengthDeezer: false });
  assert.deepEqual(c1.map((x) => x.id).sort(), ['deezer:2', 'jamendo:j']);
  const c2 = discoveryCandidates({ ...base, candidates: [deez, jam, prevOnly], fullLengthDeezer: false, options: { fullOnly: true } });
  assert.deepEqual(c2.map((x) => x.id), ['jamendo:j']);
  const c3 = discoveryCandidates({ ...base, candidates: [prevOnly], fullLengthDeezer: true, options: { fullOnly: true } });
  assert.equal(c3.length, 1, 'com Spotify Premium a Deezer toca completa');
});

test('"Só pouco conhecidos" exclui artistas populares', () => {
  const cands = [t('pop', 'Famoso', { popularity: 0.9 }), t('gem', 'Escondido', { popularity: 0.1 }), t('u', 'Sem Info')];
  const c = discoveryCandidates({ candidates: cands, history: [], catalog: [], limit: 10, options: { hiddenGems: true } });
  assert.deepEqual(c.map((x) => x.artist).sort(), ['Escondido', 'Sem Info']);
});

test('reabastecer não repete faixas nem artistas já na fila', () => {
  const cands = [t('1', 'A'), t('2', 'B'), t('3', 'C')];
  const q = discoveryQueue({ candidates: cands, history: [], catalog: [], limit: 10, excludeTrackIds: ['jamendo:1'], excludeArtistKeys: ['b'], random: rng });
  assert.deepEqual(q.map((p) => p.track.artist), ['C']);
});

test('com o motor: artistas novos parecidos com o gosto vêm primeiro em "Perto"', () => {
  const fado = Array.from({ length: 6 }, (_, i) => t(`f${i}`, `Fadista ${i}`, { genres: ['fado'], tags: ['portuguese', 'guitarra portuguesa'] }));
  const metal = Array.from({ length: 6 }, (_, i) => t(`m${i}`, `Metaleiro ${i}`, { genres: ['metal'], tags: ['heavy'] }));
  const history = fado.slice(0, 3).flatMap((f, i) => [ev(f, 'play', 100 + i), ev(f, 'complete', 99 + i), ev(f, 'like', 98 + i)]);
  const cands = [...fado.slice(3), ...metal];
  const rec = createRecommender({ explorationRate: 0 });
  seed = 7;
  const q = discoveryQueue({ candidates: cands, history, catalog: fado, recommender: rec, limit: 4, random: rng, now: NOW, options: { distance: 'perto' } });
  assert.equal(q.length, 4);
  assert.ok(q.every((p) => !p.track.artist.startsWith('Fadista 0') && !p.track.artist.startsWith('Fadista 1') && !p.track.artist.startsWith('Fadista 2')));
  const top3 = q.slice(0, 3).map((p) => p.track.genres[0]);
  assert.deepEqual(top3, ['fado', 'fado', 'fado'], JSON.stringify(q.map((p) => [p.track.artist, p.score.toFixed(2), p.reason])));
  assert.match(q[0].reason, /^Artista novo para ti/);
});

test('limite de género: no máximo metade da fila (Equilibrado) do mesmo género quando há alternativas', () => {
  const cands = [
    ...Array.from({ length: 10 }, (_, i) => t(`r${i}`, `Rock ${i}`, { genres: ['rock'] })),
    ...Array.from({ length: 10 }, (_, i) => t(`j${i}`, `Jazz ${i}`, { genres: ['jazz'] })),
    ...Array.from({ length: 10 }, (_, i) => t(`e${i}`, `Elec ${i}`, { genres: ['electronic'] })),
  ];
  const q = discoveryQueue({ candidates: cands, history: [], catalog: [], limit: 10, random: rng });
  const counts: Record<string, number> = {};
  for (const p of q) counts[p.track.genres[0]] = (counts[p.track.genres[0]] ?? 0) + 1;
  assert.equal(q.length, 10);
  assert.ok(Object.values(counts).every((n) => n <= 5), JSON.stringify(counts));
});

test('favoritos e "Descobertas que ficaram"', () => {
  const fav = t('fav', 'Favorito', { id: 'deezer:9', source: 'deezer', artistRef: '27' });
  const found = t('new', 'Descoberto');
  const history = [
    ev(fav, 'play', 500), ev(fav, 'complete', 499), ev(fav, 'like', 498),
    ev(found, 'play', 50, 'discovery'), ev(found, 'complete', 49, 'discovery'), ev(found, 'like', 48, 'discovery'),
  ];
  const mem = buildArtistMemory(history, [fav, found], { now: NOW });
  assert.equal(favoriteArtists(mem).find((f) => f.name === 'Favorito')?.refs.deezer, '27');
  assert.deepEqual(keptDiscoveries(mem).map((k) => k.name), ['Descoberto']);
});

test('plano de pesquisa e recolha via host (sem fetch próprio; uma fonte a falhar não estraga)', async () => {
  const fav = t('fav', 'Favorito', { id: 'deezer:9', source: 'deezer', artistRef: '27', genres: ['indie'] });
  const history = [ev(fav, 'play'), ev(fav, 'complete'), ev(fav, 'like')];
  const mem = buildArtistMemory(history, [fav], { now: NOW });
  const plan = discoveryFetchPlan(history, [fav], mem, DEFAULT_OPTIONS, { fullLengthDeezer: false, random: () => 0 });
  assert.deepEqual(plan.deezerRelated, ['27']);
  assert.ok(plan.jamendo.length === 2 && plan.jamendo[0].fuzzytags.length > 0);
  const planFull = discoveryFetchPlan(history, [fav], mem, { ...DEFAULT_OPTIONS, fullOnly: true }, { fullLengthDeezer: false });
  assert.deepEqual(planFull.deezerRelated, [], 'sem Premium e "Só completas" não pede Deezer');

  const calls: string[] = [];
  const host: DiscoveryHost = {
    history, catalog: [fav], fullLengthDeezer: false,
    jamendo: async (p) => { calls.push('jamendo'); if (p.order) throw new Error('falhou'); return [t('j1', 'Indie Novo')]; },
    deezerRelated: async (ref) => { calls.push('related:' + ref); return [t('d1', 'Parecido', { id: 'deezer:100', source: 'deezer' })]; },
    deezerPlaylists: async () => { calls.push('playlists'); return [t('j1', 'Indie Novo')]; },
    deezerSearch: async () => [],
  };
  const cands = await gatherDiscoveryCandidates(host, plan);
  assert.ok(calls.includes('related:27'));
  assert.deepEqual(cands.map((c) => c.id).sort(), ['deezer:100', 'deezer:9', 'jamendo:j1']);
  const q = discoveryQueue({ candidates: cands, history, catalog: [fav], limit: 5, fullLengthDeezer: false, random: rng });
  assert.deepEqual(q.map((p) => p.track.artist).sort(), ['Indie Novo', 'Parecido']);
});

test('sessão: o host recebe um refill que funciona sem o ecrã do modo e não repete artistas', async () => {
  const { discoverySession } = await import('../../../src/modes/descoberta/session');
  const pool = Array.from({ length: 40 }, (_, i) => t(`s${i}`, `Artista ${i}`, { genres: [['rock', 'jazz', 'pop', 'folk'][i % 4]] }));
  type Refill = (np: unknown) => unknown;
  const box: { refill: Refill | null } = { refill: null };
  const played: string[] = [];
  const host = {
    history: [], catalog: [], fullLengthDeezer: true, recommender: undefined, nowPlaying: null,
    jamendo: async () => pool, deezerRelated: async () => [], deezerPlaylists: async () => [], deezerSearch: async () => [],
    playQueue: (items: { track: TrackWithRef }[]) => { played.push(...items.map((i) => i.track.artist)); },
    appendQueue: () => {}, pause: () => {},
    setRefill: (fn: Refill | null) => { box.refill = fn; },
  } as unknown as Parameters<typeof discoverySession.start>[0];
  assert.equal(await discoverySession.start(host, DEFAULT_OPTIONS), true);
  assert.equal(played.length, 20);
  assert.ok(box.refill, 'refill registado no host');
  const more = (await box.refill!(null)) as { track: TrackWithRef }[];
  assert.equal(more.length, 10);
  const all = [...played, ...more.map((m) => m.track.artist)];
  assert.equal(new Set(all).size, all.length, 'sem artistas repetidos');
  discoverySession.stop();
  assert.equal(box.refill, null, 'stop limpa o refill');
  assert.equal(discoverySession.getSnapshot().active, false);
});
