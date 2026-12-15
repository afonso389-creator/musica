import { test } from 'vitest';
import assert from 'node:assert/strict';
import { workoutScore, filterForWorkout, effectiveBpm, targetBpm, estimateEnergy } from '../../../src/modes/treino/workoutFilter';
import { workoutQueue, shapeEnergy } from '../../../src/modes/treino/workoutQueue';
import { jamendoWorkoutParams, deezerBpmQuery, fetchWorkoutCandidates, type WorkoutHostSources } from '../../../src/modes/treino/sources';
import * as iv from '../../../src/modes/treino/intervals';
import { createRecommender } from '../../../src/recommender';
import type { Track } from '../../../src/recommender/types';
import type { WorkoutTrack } from '../../../src/modes/treino/types';

const t = (id: string, x: Partial<WorkoutTrack> = {}): WorkoutTrack =>
  ({ id, source: 'jamendo', title: `Song ${id}`, artist: `A${id}`, genres: [], tags: [], durationSec: 200, ...x });

test('EDM rápida é aceite com nota alta', () => {
  const v = workoutScore(t('1', { genres: ['EDM'], speed: 'high', bpm: 128 }));
  assert.ok(v.accepted); assert.ok(v.score > 0.85, String(v.score)); assert.ok(v.energy > 0.8);
});

test('ambiente, piano e lo-fi são rejeitados', () => {
  for (const g of ['ambient', 'piano', 'lofi', 'sleep']) {
    assert.equal(workoutScore(t(g, { genres: [g] })).accepted, false, g);
    assert.equal(workoutScore(t(g + 's', { genres: [g], speed: 'low', bpm: 70 })).accepted, false, g + ' lento');
  }
});

test('lofi hip hop não conta como rap de ginásio', () => {
  assert.ok(estimateEnergy(t('h', { genres: ['hip-hop'] })) > estimateEnergy(t('l', { genres: ['hip-hop', 'lofi'] })));
  assert.equal(workoutScore(t('l2', { genres: ['hip hop', 'lofi'] })).accepted, false);
});

test('faixa sem informação nenhuma não entra', () => {
  assert.equal(workoutScore(t('x')).accepted, false);
});

test('meio tempo conta: 85 BPM serve para correr a 170', () => {
  assert.equal(effectiveBpm(85, [150, 180]), 170);
  assert.equal(effectiveBpm(128, [150, 180]), 128); // 256 e 64 ficam mais longe
  const v = workoutScore(t('r', { genres: ['electronic'], bpm: 85 }), { preset: 'corrida' });
  assert.ok(v.reasons.some((r) => r.startsWith('Ritmo certo')), v.reasons.join());
});

test('cadência escolhida substitui o intervalo do treino', () => {
  assert.deepEqual(targetBpm({ preset: 'corrida', cadence: 160 }), [154, 166]);
  const near = workoutScore(t('a', { genres: ['dance'], bpm: 160 }), { preset: 'corrida', cadence: 160 });
  const far = workoutScore(t('b', { genres: ['dance'], bpm: 125 }), { preset: 'corrida', cadence: 160 });
  assert.ok(near.score > far.score);
});

test('previews de 30 s ficam de fora por omissão; explícitas só com avoidExplicit', () => {
  const p = t('p', { source: 'deezer', genres: ['dance'], bpm: 128, isPreview: true, durationSec: 30 });
  assert.equal(workoutScore(p).accepted, false);
  assert.ok(workoutScore(p, { allowPreviews: true }).accepted);
  const e = t('e', { genres: ['trap'], speed: 'high', explicit: true });
  assert.ok(workoutScore(e).accepted);
  assert.equal(workoutScore(e, { avoidExplicit: true }).accepted, false);
});

test('playlist Deezer de treino (tag playlist:) conta como pista', () => {
  const v = workoutScore(t('d', { source: 'deezer', tags: ['playlist:Beast Mode Gym'] }));
  assert.ok(v.accepted, JSON.stringify(v));
  assert.equal(workoutScore(t('d2', { source: 'deezer', tags: ['playlist:Sleep Sounds'] })).accepted, false);
});

test('filterForWorkout ordena pela pontuação', () => {
  const out = filterForWorkout([t('a', { genres: ['pop'], speed: 'medium' }), t('b', { genres: ['dnb'], speed: 'veryhigh', bpm: 174 }), t('c', { genres: ['ambient'] })]);
  assert.equal(out[0].track.id, 'b');
  assert.ok(!out.some((o) => o.track.id === 'c'));
});

test('curva pirâmide: aquece a subir, pico, arrefece a descer', () => {
  const picks = Array.from({ length: 10 }, (_, i) => ({ id: i, energy: i / 10, score: 1 - Math.abs(i - 5) / 10 }));
  const out = shapeEnergy(picks, 'piramide');
  assert.equal(out.length, 10);
  assert.deepEqual(out.slice(0, 2).map((p) => p.id), [0, 1]); // aquecimento
  assert.deepEqual(out.slice(-2).map((p) => p.id), [3, 2]); // arrefecimento a descer
  const peak = out.slice(2, -2);
  assert.ok(peak.every((p, i) => i === 0 || peak[i - 1].score >= p.score));
  assert.deepEqual(shapeEnergy(picks, 'subida').map((p) => p.id), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('workoutQueue com o motor real: só faixas de treino, sem repetir excluídas nem ISRC duplicado', () => {
  const cands: Track[] = [
    ...Array.from({ length: 12 }, (_, i) => ({ id: `jamendo:${i}`, source: 'jamendo' as const, title: `Hype ${i}`, artist: `Art${i % 5}`, genres: ['electronic'], tags: ['energetic'], durationSec: 200, bpm: 125 + i * 4 })),
    { id: 'jamendo:calm', source: 'jamendo', title: 'Calm', artist: 'X', genres: ['ambient'], tags: [], durationSec: 300 },
    { id: 'deezer:dup', source: 'deezer', title: 'Hype 0', artist: 'Art0', genres: ['dance'], tags: [], durationSec: 200, bpm: 128, isrc: 'I1' },
    { id: 'spotify:dup', source: 'spotify', title: 'Hype 0', artist: 'Art0', genres: ['dance'], tags: [], durationSec: 200, bpm: 128, isrc: 'I1' },
  ];
  let seed = 1; const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const q = workoutQueue({ candidates: cands, history: [], recommender: createRecommender(), limit: 10, excludeIds: ['jamendo:3'], options: { curve: 'constante' }, random, now: Date.now() });
  const ids = q.map((p) => p.trackId);
  assert.ok(q.length > 0 && q.length <= 10);
  assert.ok(!ids.includes('jamendo:calm'));
  assert.ok(!ids.includes('jamendo:3'));
  assert.ok(!(ids.includes('deezer:dup') && ids.includes('spotify:dup')));
  assert.ok(q.every((p) => p.reason.length > 0));
});

test('pedidos às fontes: Jamendo rápida, Deezer com BPM; previews só com Premium ou allowPreviews', async () => {
  const pj = jamendoWorkoutParams({ preset: 'ciclismo' });
  assert.equal(pj.speed, 'high veryhigh');
  assert.match(pj.fuzzytags, /house/);
  assert.equal(deezerBpmQuery({ preset: 'corrida' }), 'bpm_min:150 bpm_max:180');
  const calls: string[] = [];
  const mk = (src: 'jamendo' | 'deezer', n: string): Track => ({ id: `${src}:${n}`, source: src, title: n, artist: n, genres: [], tags: [], durationSec: 200 });
  const host = (full: boolean): WorkoutHostSources => ({
    catalog: [mk('deezer', 'cat')],
    fullLengthDeezer: full,
    jamendo: async () => { calls.push('jamendo'); return [mk('jamendo', 'j')]; },
    deezerSearch: async (q) => { calls.push('search ' + q); return [mk('deezer', 's')]; },
    deezerPlaylists: async () => { calls.push('playlists'); throw new Error('falhou'); },
    deezerChart: async () => { calls.push('chart'); return [mk('deezer', 'c')]; },
  });
  const a = await fetchWorkoutCandidates(host(false), { preset: 'corrida' });
  assert.deepEqual(calls, ['jamendo']);
  assert.deepEqual(a.map((x) => x.id), ['jamendo:j', 'deezer:cat']);
  calls.length = 0;
  const b = await fetchWorkoutCandidates(host(true), { preset: 'corrida' });
  assert.ok(calls.some((c) => c.includes('bpm_min:150')));
  assert.equal(b.find((x) => x.id === 'deezer:s')?.bpm, 165); // meio do intervalo pedido
  assert.ok(b.some((x) => x.id === 'deezer:c'));
});

test('intervalos: aquecer, rondas esforço/descanso, arrefecer, fim', () => {
  let s = iv.start(iv.createIntervals({ warmupSec: 10, workSec: 20, restSec: 10, rounds: 2, cooldownSec: 5 }), 0);
  assert.equal(s.phase, 'warmup');
  let r = iv.tick(s, 10_000); s = r.state; assert.equal(s.phase, 'work'); assert.equal(s.round, 1);
  r = iv.tick(s, 30_000); s = r.state; assert.equal(s.phase, 'rest');
  r = iv.tick(s, 40_000); s = r.state; assert.equal(s.phase, 'work'); assert.equal(s.round, 2);
  r = iv.tick(s, 60_000); s = r.state; assert.equal(s.phase, 'cooldown'); // sem descanso depois da última ronda
  r = iv.tick(s, 65_000); s = r.state; assert.equal(s.phase, 'done');
  assert.equal(iv.totalMs(s.settings), 65_000);
});

test('intervalos: separador suspenso recupera tudo de uma vez; pausa congela; sem aquecimento salta-o', () => {
  let s = iv.start(iv.createIntervals({ warmupSec: 0, workSec: 20, restSec: 10, rounds: 3, cooldownSec: 0 }), 0);
  assert.equal(s.phase, 'work');
  const r = iv.tick(s, 65_000);
  assert.deepEqual(r.entered, ['rest', 'work', 'rest', 'work']);
  assert.equal(r.state.round, 3);
  s = iv.pause(r.state, 66_000);
  assert.equal(iv.remainingMs(s, 999_999), 14_000);
  s = iv.resume(s, 100_000);
  assert.equal(iv.tick(s, 114_000).state.phase, 'done');
  assert.equal(iv.formatRemaining(65_000), '1:05');
});
