import { test } from 'vitest';
import assert from 'node:assert/strict';
import { buildFamiliarity, driveScore, familiarity, filterForDriving } from '../../../src/modes/conducao/driveFilter';
import { driveQueue, spaceArtists } from '../../../src/modes/conducao/driveQueue';
import { favouriteArtists, gatherDriveCandidates, jamendoDriveParams } from '../../../src/modes/conducao/sources';
import type { DriveListenEvent, DriveTrack } from '../../../src/modes/conducao/types';

const NOW = Date.UTC(2026, 11, 15);
const mk = (id: string, p: Partial<DriveTrack> = {}): DriveTrack => ({
  id, source: 'jamendo', title: `Song ${id}`, artist: `Artist ${id}`, genres: [], tags: [], durationSec: 210, ...p,
});
const ev = (trackId: string, type: DriveListenEvent['type'], daysAgo = 1): DriveListenEvent => ({ trackId, type, at: NOW - daysAgo * 86_400_000 });

test('música animada passa, ambiente calma não', () => {
  const up = driveScore(mk('a', { genres: ['Pop', 'Dance'], speed: 'high', bpm: 124 }));
  const calm = driveScore(mk('b', { genres: ['Ambient'], tags: ['relaxing', 'sleep'], speed: 'verylow', bpm: 60 }));
  assert.equal(up.accepted, true);
  assert.ok(up.energy > 0.8);
  assert.equal(calm.accepted, false);
  assert.ok(calm.reasons.includes('Calma demais'));
});

test('previews de 30 s ficam de fora por omissão', () => {
  const t = mk('p', { source: 'deezer', genres: ['pop'], isPreview: true, durationSec: 30 });
  assert.equal(driveScore(t).accepted, false);
  assert.equal(driveScore(t, { allowPreviews: true }).accepted, true);
});

test('modo família rejeita letra explícita', () => {
  const t = mk('x', { genres: ['hip hop'], explicit: true, speed: 'high' });
  assert.equal(driveScore(t).accepted, true);
  assert.equal(driveScore(t, { familyFriendly: true }).accepted, false);
});

test('estilo escolhido tem de encaixar', () => {
  const rock = mk('r', { genres: ['rock'], speed: 'high' });
  const house = mk('h', { genres: ['house'], speed: 'high' });
  assert.equal(driveScore(rock, { preset: 'rock' }).accepted, true);
  assert.equal(driveScore(house, { preset: 'rock' }).accepted, false);
});

test('Clássicos aceita pelo ano mesmo sem tag de década', () => {
  const t = mk('old', { genres: ['pop'], year: 1986, speed: 'high' });
  assert.equal(driveScore(t, { preset: 'retro' }).accepted, true);
});

test('nome de playlist conta como pista', () => {
  const t = mk('pl', { source: 'deezer', tags: ['playlist:Road Trip Hits'] });
  const v = driveScore(t);
  assert.equal(v.accepted, true);
  assert.ok(v.energy > 0.6);
  const pt = mk('pt', { source: 'deezer', tags: ['playlist:Portugal Hits'] });
  assert.equal(driveScore(pt, { preset: 'portuguesa' }).accepted, true);
});

test('familiaridade: ouvir até ao fim, gosto e artista contam; não gosto rejeita', () => {
  const tracks = [mk('a', { artist: 'Queen' }), mk('b', { artist: 'Queen' }), mk('c', { artist: 'Nobody' })];
  const art = (id: string) => tracks.find((t) => t.id === id)?.artist;
  const idx = buildFamiliarity([ev('a', 'complete'), ev('a', 'complete'), ev('a', 'like'), ev('c', 'dislike')], art, NOW);
  assert.ok(familiarity(tracks[0], idx) > 0.8);
  assert.ok(familiarity(tracks[1], idx) > 0.3, 'outra música do mesmo artista é meio conhecida');
  assert.equal(familiarity(tracks[2], idx), 0);
  const c = { ...tracks[2], genres: ['pop'], speed: 'high' as const };
  assert.equal(driveScore(c, {}, idx).accepted, false);
});

test('saltar várias vezes sem ouvir penaliza', () => {
  const t = mk('s', { genres: ['pop'] });
  const idx = buildFamiliarity([ev('s', 'skip', 2), ev('s', 'skip', 1)], () => 'Artist s', NOW);
  assert.ok(idx.oftenSkipped.has('s'));
  assert.ok(driveScore(t, {}, idx).energy < driveScore(t).energy);
});

test('"Só músicas que conheço" deixa passar tops e o teu histórico', () => {
  const chart = mk('ch', { genres: ['pop'], popularity: 0.9, fromChart: true });
  const unknown = mk('un', { genres: ['pop'], speed: 'high' });
  const mine = mk('mi', { genres: ['pop'] });
  const idx = buildFamiliarity([ev('mi', 'complete'), ev('mi', 'complete')], () => undefined, NOW);
  const out = filterForDriving([chart, unknown, mine], { onlyFamiliar: true }, idx).map((x) => x.track.id);
  assert.deepEqual(out.sort(), ['ch', 'mi']);
});

test('driveQueue: conhecidas primeiro, sem repetir a mesma música de outra fonte', () => {
  const cands = [
    mk('jamendo:1', { genres: ['pop'], speed: 'high', artist: 'A' }),
    mk('deezer:2', { source: 'deezer', genres: ['pop'], artist: 'B', title: 'Hit', isrc: 'X1' }),
    mk('spotify:3', { source: 'spotify', genres: ['pop'], artist: 'B', title: 'Hit', isrc: 'X1' }),
    mk('jamendo:4', { genres: ['pop'], artist: 'C' }),
  ];
  const q = driveQueue({ candidates: cands, history: [ev('deezer:2', 'like')], limit: 10, now: NOW });
  assert.equal(q[0].trackId, 'deezer:2');
  assert.equal(q[0].reason, 'Conheces bem');
  assert.ok(!q.some((p) => p.trackId === 'spotify:3'));
});

test('driveQueue usa o motor e respeita exclude', () => {
  const cands = ['1', '2', '3', '4'].map((i) => mk(i, { genres: ['pop', 'dance'], speed: 'high' }));
  const calls: number[] = [];
  const recommender = {
    recommend: (inp: { candidates: DriveTrack[] }) => {
      calls.push(inp.candidates.length);
      return [...inp.candidates].reverse().map((c, i) => ({ trackId: c.id, score: 1 - i * 0.1, reason: 'Porque ouviste X' }));
    },
  };
  const q = driveQueue({ candidates: cands, history: [], recommender, limit: 3, exclude: ['4'], now: NOW });
  assert.deepEqual(calls, [3]);
  assert.equal(q.length, 3);
  assert.equal(q[0].trackId, '3', 'o motor manda no desempate');
  assert.equal(q[0].reason, 'Porque ouviste X');
});

test('spaceArtists: nunca o mesmo artista seguido', () => {
  const picks = ['a1', 'a2', 'a3', 'b1', 'c1', 'd1'].map((id, i) => ({ trackId: id, score: 1 - i / 10, reason: '' }));
  const out = spaceArtists(picks, (id) => id[0], 10);
  for (let i = 1; i < out.length; i++) assert.notEqual(out[i].trackId[0], out[i - 1].trackId[0]);
  assert.equal(out[0].trackId, 'a1');
});

test('fontes: Jamendo pede andamento alto e popularidade; favoritos e Deezer sem Premium = preview', async () => {
  const p = jamendoDriveParams({ preset: 'rock' });
  assert.equal(p.speed, 'medium+high+veryhigh');
  assert.equal(p.boost, 'popularity_total');
  assert.match(p.fuzzytags, /rock/);

  const catalog = [mk('deezer:9', { source: 'deezer', artist: 'Queen' })];
  const history = [ev('deezer:9', 'like'), ev('deezer:9', 'complete')];
  assert.deepEqual(favouriteArtists(history, catalog), ['Queen']);

  const searches: string[] = [];
  const host = {
    catalog, history, fullLengthDeezer: false,
    jamendo: async () => [mk('jamendo:1', { genres: ['rock'] })],
    deezerSearch: async (q: string) => { searches.push(q); return [mk('deezer:10', { source: 'deezer', artist: 'Queen' })]; },
    deezerPlaylists: async () => { throw new Error('rede'); },
    deezerChart: async () => [mk('deezer:11', { source: 'deezer' })],
  };
  const all = await gatherDriveCandidates(host, { preset: 'rock' });
  assert.deepEqual(searches, ['artist:"Queen"']);
  assert.equal(all.length, 4);
  assert.ok(all.filter((t) => t.source === 'deezer').every((t) => t.isPreview));
  assert.ok(all.find((t) => t.id === 'deezer:11')!.fromChart);
  assert.ok(all.find((t) => t.id === 'deezer:11')!.tags.includes('rock'));
});

import { startTrip } from '../../../src/modes/conducao/driveSession';

const fakeHost = (p: { jamendo?: DriveTrack[]; chart?: DriveTrack[]; full?: boolean; jamendoFails?: boolean }) => ({
  catalog: [] as DriveTrack[], history: [] as DriveListenEvent[], fullLengthDeezer: !!p.full,
  jamendo: async () => { if (p.jamendoFails) throw new Error('sem client id'); return p.jamendo ?? []; },
  deezerSearch: async () => [] as DriveTrack[],
  deezerPlaylists: async () => [] as DriveTrack[],
  deezerChart: async () => p.chart ?? [],
});
const deezerHits = Array.from({ length: 12 }, (_, i) => mk(`deezer:${i}`, { source: 'deezer', genres: ['pop'], artist: `D${i}`, durationSec: 200 }));

test('sem Jamendo nem Premium: usa os excertos da Deezer em vez de não tocar nada', async () => {
  const trip = await startTrip(fakeHost({ jamendoFails: true, chart: deezerHits }), {});
  assert.equal(trip.status, 'previews');
  assert.equal(trip.first.length, 12);
});

test('com faixas completas suficientes não usa excertos', async () => {
  const full = Array.from({ length: 10 }, (_, i) => mk(`jamendo:${i}`, { genres: ['pop'], speed: 'high', artist: `J${i}` }));
  const trip = await startTrip(fakeHost({ jamendo: full, chart: deezerHits }), {});
  assert.equal(trip.status, 'full');
  assert.ok(trip.first.every((x) => x.track.source === 'jamendo'));
});

test('sem nenhuma fonte: estado vazio', async () => {
  const trip = await startTrip(fakeHost({ jamendoFails: true }), {});
  assert.equal(trip.status, 'empty');
  assert.equal(trip.more(null).length, 0);
});

test('more(): continua sem repetir e recomeça quando acaba', async () => {
  const many = Array.from({ length: 30 }, (_, i) => mk(`jamendo:${i}`, { genres: ['pop'], speed: 'high', artist: `J${i}` }));
  const trip = await startTrip(fakeHost({ jamendo: many, full: true }), {});
  assert.equal(trip.first.length, 25);
  const b2 = trip.more('jamendo:0');
  assert.equal(b2.length, 5);
  assert.ok(b2.every((x) => !trip.first.some((f) => f.track.id === x.track.id)));
  const b3 = trip.more('jamendo:3');
  assert.ok(b3.length > 0 && !b3.some((x) => x.track.id === 'jamendo:3'));
});
