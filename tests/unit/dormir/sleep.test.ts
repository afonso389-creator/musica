import { test } from 'vitest';
import assert from 'node:assert/strict';
import { sleepScore, filterForSleep } from '../../../src/modes/dormir/sleepFilter';
import { sleepQueue, windDown } from '../../../src/modes/dormir/sleepQueue';
import { createTimer, startTimer, tick, volumeAt, extendTimer, trackChanged, remainingMs, formatRemaining, cancelTimer } from '../../../src/modes/dormir/sleepTimer';
import { jamendoSleepParams, gatherSleepCandidates, dedupe } from '../../../src/modes/dormir/sources';
import { SleepSession } from '../../../src/modes/dormir/sleepSession';
import type { SleepTrack } from '../../../src/modes/dormir/types';

const t = (id: string, x: Partial<SleepTrack> = {}): SleepTrack =>
  ({ id, source: 'jamendo', title: `Song ${id}`, artist: `A${id}`, genres: [], tags: [], durationSec: 240, ...x });
const MIN = 60_000;

test('ambiente instrumental lento é aceite com nota alta', () => {
  const v = sleepScore(t('1', { genres: ['Ambient'], vocalInstrumental: 'instrumental', speed: 'verylow' }));
  assert.ok(v.accepted); assert.ok(v.score > 0.85, String(v.score));
});

test('metal, EDM, rock e pop não passam', () => {
  for (const g of ['metal', 'edm', 'rock', 'pop', 'trap']) {
    assert.equal(sleepScore(t(g, { genres: [g] })).accepted, false, g);
    assert.equal(sleepScore(t(g + 'i', { genres: [g], vocalInstrumental: 'instrumental' })).accepted, false, g + ' instrumental');
  }
});

test('ritmo rápido é rejeitado mesmo com tag calma', () => {
  assert.equal(sleepScore(t('f', { genres: ['ambient'], speed: 'high' })).accepted, false);
  assert.ok(sleepScore(t('b', { genres: ['ambient'], bpm: 160 })).score < sleepScore(t('c', { genres: ['ambient'], bpm: 60 })).score);
});

test('lo-fi de estudo (andamento médio) fica abaixo de piano lento', () => {
  const lofi = sleepScore(t('l', { genres: ['lofi'], vocalInstrumental: 'instrumental', speed: 'medium' }));
  const piano = sleepScore(t('p', { genres: ['piano'], vocalInstrumental: 'instrumental', speed: 'low' }));
  assert.ok(piano.score > lofi.score);
});

test('voz só passa com allowVocals; letra explícita nunca', () => {
  const tr = t('v', { genres: ['lullaby'], vocalInstrumental: 'vocal', speed: 'verylow' });
  assert.equal(sleepScore(tr).accepted, false);
  assert.equal(sleepScore(tr, { allowVocals: true }).accepted, true);
  assert.equal(sleepScore({ ...tr, explicit: true }, { allowVocals: true }).accepted, false);
});

test('previews de 30 s ficam de fora por omissão', () => {
  const tr = t('d', { source: 'deezer', genres: ['ambient'], isPreview: true, durationSec: 30 });
  assert.equal(sleepScore(tr).accepted, false);
});

test('nome da playlist (tag playlist:) conta como pista', () => {
  const plain = sleepScore(t('s', { source: 'deezer' }));
  const fromPl = sleepScore(t('s', { source: 'deezer', tags: ['playlist:Deep Sleep Piano'] }));
  assert.ok(fromPl.score > plain.score); assert.ok(fromPl.accepted);
});

test('estilo escolhido filtra (Natureza)', () => {
  const rain = t('r', { tags: ['rain', 'nature'], vocalInstrumental: 'instrumental' });
  const piano = t('p', { genres: ['piano'], vocalInstrumental: 'instrumental', speed: 'low' });
  const res = filterForSleep([rain, piano], { preset: 'natureza' });
  assert.equal(res[0].track.id, 'r');
  assert.ok(sleepScore(piano, { preset: 'natureza' }).score < sleepScore(piano).score);
});

const calm = (id: string, artist = `A${id}`, speed: SleepTrack['speed'] = 'low') =>
  t(id, { artist, genres: ['ambient'], vocalInstrumental: 'instrumental', speed });

test('sleepQueue usa o motor, passa activity sleep e limita 2 por artista', () => {
  const cands = [calm('1', 'X'), calm('2', 'X'), calm('3', 'X'), calm('4', 'Y'), t('m', { genres: ['metal'] })];
  let seen: any;
  const rec = { recommend: (i: any) => { seen = i; return i.candidates.map((c: SleepTrack, k: number) => ({ trackId: c.id, score: 1 - k / 10, reason: 'Porque ouviste Z' })); } };
  const q = sleepQueue({ candidates: cands, history: [], recommender: rec, limit: 10 });
  assert.equal(seen.activity, 'sleep');
  assert.ok(!seen.candidates.some((c: SleepTrack) => c.id === 'm'));
  assert.equal(q.filter((p) => p.track.artist === 'X').length, 2);
  assert.equal(q[0].reason, 'Porque ouviste Z');
});

test('windDown: segunda metade fica com as mais calmas no fim', () => {
  const out = windDown([{ sleep: 0.9 }, { sleep: 0.8 }, { sleep: 0.95 }, { sleep: 0.7 }].map((x, i) => ({ ...x, i })));
  assert.deepEqual(out.map((x) => x.i), [0, 1, 3, 2]);
});

test('temporizador por minutos: volume 1, fade em cosseno, fim', () => {
  let s = startTimer(createTimer({ kind: 'minutes', minutes: 30, fadeSec: 60 }), 0);
  assert.equal(volumeAt(s, 10 * MIN), 1);
  assert.equal(volumeAt(s, 29 * MIN), 1);
  const mid = volumeAt(s, 30 * MIN - 30_000);
  assert.ok(Math.abs(mid - 0.5) < 1e-9, String(mid));
  assert.ok(volumeAt(s, 30 * MIN - 10_000) < mid);
  assert.equal(tick(s, 30 * MIN - 1).ended, false);
  const r = tick(s, 30 * MIN);
  assert.equal(r.ended, true); assert.equal(volumeAt(r.state, 30 * MIN), 0);
});

test('+10 min durante o fade volta ao volume normal', () => {
  let s = startTimer(createTimer({ kind: 'minutes', minutes: 15, fadeSec: 90 }), 0);
  assert.ok(volumeAt(s, 15 * MIN - 20_000) < 0.5);
  s = extendTimer(s, 15 * MIN - 20_000, 10);
  assert.equal(volumeAt(s, 15 * MIN - 20_000), 1);
  assert.equal(remainingMs(s, 15 * MIN), 10 * MIN);
});

test('temporizador por faixas: conta mudanças e faz fade na última', () => {
  let s = startTimer(createTimer({ kind: 'tracks', tracks: 2, fadeSec: 60 }), 0, { durationSec: 200 });
  assert.equal(remainingMs(s, 0), null); // ainda faltam 2
  s = trackChanged(s, 200_000, { durationSec: 300 });
  assert.equal(s.tracksLeft, 1);
  assert.equal(volumeAt(s, 200_000 + 100_000), 1);
  assert.ok(volumeAt(s, 200_000 + 290_000) < 0.1);
  s = trackChanged(s, 500_000, { durationSec: 100 });
  assert.equal(s.ended, true); assert.equal(volumeAt(s, 500_000), 0);
});

test('cancelar volta a 1 e formatRemaining', () => {
  const s = cancelTimer(startTimer(createTimer({ minutes: 1, fadeSec: 60 }), 0));
  assert.equal(volumeAt(s, 30_000), 1);
  assert.equal(formatRemaining(90 * MIN), '1:30:00');
  assert.equal(formatRemaining(61_000), '01:01');
});

test('jamendoSleepParams: instrumental, lento, tags do estilo', () => {
  const p = jamendoSleepParams({ preset: 'piano' });
  assert.equal(p.vocalinstrumental, 'instrumental');
  assert.equal(p.speed, 'verylow low');
  assert.equal(p.fuzzytags, 'piano');
  assert.equal(jamendoSleepParams({ allowVocals: true }).vocalinstrumental, undefined);
  assert.equal(new URLSearchParams(p).toString().includes('speed=verylow+low'), true);
});

function fakeHost(over: Partial<any> = {}) {
  const calls: string[] = [];
  const vols: number[] = [];
  const host: any = {
    catalog: [] as SleepTrack[],
    fullLengthDeezer: false,
    history: [],
    recommender: { recommend: (i: any) => i.candidates.map((c: SleepTrack, k: number) => ({ trackId: c.id, score: 1 - k / 100 })) },
    jamendo: async () => Array.from({ length: 30 }, (_, i) => calm(`jamendo:${i}`, `Ar${i}`)),
    deezerPlaylists: async () => { calls.push('deezer'); return [t('deezer:1', { source: 'deezer', tags: ['playlist:sleep'] })]; },
    playQueue: (items: any[], ctx: string) => { calls.push(`play:${items.length}:${ctx}`); host.nowPlaying = items[0].track; host.remaining = items.length - 1; },
    appendQueue: (items: any[], ctx: string) => { calls.push(`append:${items.length}:${ctx}`); host.remaining += items.length; },
    pause: () => calls.push('pause'),
    setVolumeMultiplier: (m: number) => vols.push(m),
    nowPlaying: null, remaining: 0,
    ...over,
  };
  return { host, calls, vols };
}

test('candidatos: sem Spotify não pede Deezer; falha da Jamendo não rebenta', async () => {
  const { host, calls } = fakeHost({ jamendo: async () => { throw new Error('sem client id'); }, catalog: [calm('jamendo:c')] });
  const c = await gatherSleepCandidates(host);
  assert.deepEqual(c.tracks.map((x) => x.id), ['jamendo:c']);
  assert.equal(c.jamendoFailed, true);
  assert.ok(!calls.includes('deezer'));
  host.fullLengthDeezer = true;
  await gatherSleepCandidates(host);
  assert.ok(calls.includes('deezer'));
  assert.equal(dedupe([{ ...calm('a'), isrc: 'X' }, { ...calm('b'), isrc: 'X' }]).length, 1);
});

test('sessão: toca com context sleep, faz fade, pausa no fim e repõe volume', async () => {
  let now = 0;
  const { host, calls, vols } = fakeHost();
  const s = new SleepSession<SleepTrack, unknown>(() => now, false);
  s.setHost(host);
  let ended = false;
  assert.equal(await s.start({}, { kind: 'minutes', minutes: 15, tracks: 1, fadeSec: 60 }, () => { ended = true; }), true);
  assert.equal(calls[0], 'play:20:sleep');
  now = 14.5 * MIN; s.step();
  assert.ok(s.getSnapshot().volume < 1 && s.getSnapshot().volume > 0);
  now = 15 * MIN; s.step();
  assert.ok(calls.includes('pause')); assert.equal(vols.at(-1), 1); assert.equal(ended, true);
  assert.equal(s.getSnapshot().status, 'idle');
});

test('sessão: acrescenta à fila quando faltam menos de 3', async () => {
  let now = 0;
  const { host, calls } = fakeHost();
  const s = new SleepSession<SleepTrack, unknown>(() => now, false);
  s.setHost(host);
  await s.start({}, { kind: 'minutes', minutes: 60, tracks: 1, fadeSec: 60 });
  host.remaining = 2; now = 1000; s.step();
  assert.ok(calls.some((c) => c.startsWith('append:') && c.endsWith(':sleep')));
});

test('sessão: sem música calma fica em "empty"', async () => {
  const { host } = fakeHost({ jamendo: async () => [t('jamendo:m', { genres: ['metal'] })], deezerPlaylists: async () => [] });
  const s = new SleepSession<SleepTrack, unknown>(() => 0, false);
  s.setHost(host);
  assert.equal(await s.start({}, { kind: 'minutes', minutes: 15, tracks: 1, fadeSec: 60 }), false);
  assert.equal(s.getSnapshot().status, 'empty');
});

test('sem Jamendo nem Spotify: recorre aos excertos da Deezer e avisa', async () => {
  const { host, calls } = fakeHost({
    jamendo: async () => { throw new Error('sem client id'); },
    deezerPlaylists: async (q: string) => Array.from({ length: 8 }, (_, i) =>
      t(`deezer:${q}${i}`, { source: 'deezer', artist: `D${q}${i}`, durationSec: 200, tags: [`playlist:${q}`] })),
  });
  const s = new SleepSession<SleepTrack, unknown>(() => 0, false);
  s.setHost(host);
  assert.equal(await s.start({}, { kind: 'minutes', minutes: 15, tracks: 1, fadeSec: 60 }), true);
  assert.ok(calls.some((c) => c.startsWith('play:')));
  assert.match(s.getSnapshot().notice ?? '', /30 s/);
});

test('sem nenhuma fonte: pede para configurar nas Definições', async () => {
  const { host } = fakeHost({ jamendo: async () => { throw new Error('x'); }, deezerPlaylists: async () => [] });
  const s = new SleepSession<SleepTrack, unknown>(() => 0, false);
  s.setHost(host);
  assert.equal(await s.start({}, { kind: 'minutes', minutes: 15, tracks: 1, fadeSec: 60 }), false);
  assert.equal(s.getSnapshot().needsSetup, true);
});

test('outra reprodução começa: a sessão sai sem pausar e repõe o volume', async () => {
  let now = 0;
  const { host, calls, vols } = fakeHost();
  const s = new SleepSession<SleepTrack, unknown>(() => now, false);
  s.setHost(host);
  let ended = false;
  await s.start({}, { kind: 'minutes', minutes: 15, tracks: 1, fadeSec: 120 }, () => { ended = true; });
  now = 14 * MIN; s.step(); // já em fade
  assert.ok(s.getSnapshot().volume < 1);
  host.nowPlaying = t('deezer:festa', { source: 'deezer' }); // a Festa começou
  now += 1000; s.step();
  assert.equal(s.getSnapshot().status, 'idle');
  assert.ok(!calls.includes('pause')); assert.equal(vols.at(-1), 1); assert.equal(ended, false);
  now = 16 * MIN; s.step(); // o temporizador já não faz nada
  assert.ok(!calls.includes('pause'));
});

test('faixa antiga ainda a tocar logo após começar não conta como "outra reprodução"', async () => {
  let now = 0;
  const { host } = fakeHost();
  const old = t('deezer:velha', { source: 'deezer' });
  const play = host.playQueue;
  host.playQueue = (items: any[], ctx: string) => { play(items, ctx); host.nowPlaying = old; }; // host ainda não atualizou
  const s = new SleepSession<SleepTrack, unknown>(() => now, false);
  s.setHost(host);
  await s.start({}, { kind: 'minutes', minutes: 15, tracks: 1, fadeSec: 60 });
  now = 1000; s.step();
  assert.equal(s.getSnapshot().status, 'playing');
});
