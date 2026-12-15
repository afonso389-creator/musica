import { test } from 'vitest';
import assert from 'node:assert/strict';
import { WorkoutSession, type WorkoutSessionHost } from '../../../src/modes/treino/workoutSession';
import { createRecommender } from '../../../src/recommender';
import type { ModeTrack } from '../../../src/modes/modeTypes';

const tracks: ModeTrack[] = Array.from({ length: 60 }, (_, i) => ({
  id: `jamendo:${i}`, source: 'jamendo', title: `Hype ${i}`, artist: `Art${i % 12}`, genres: ['electronic'], tags: ['energetic'],
  durationSec: 200, bpm: 125 + (i % 10) * 4, speed: 'high',
}));

function mockHost() {
  const log: string[] = [];
  let refill: ((np: ModeTrack | null) => unknown) | null = null;
  const h: WorkoutSessionHost & { log: string[]; volume: number; queue: string[]; getRefill(): typeof refill } = {
    log, volume: 1, queue: [],
    recommender: createRecommender(), history: [], catalog: [], fullLengthDeezer: false,
    jamendo: async () => tracks, deezerSearch: async () => [], deezerPlaylists: async () => [], deezerChart: async () => [],
    playQueue(items) { h.queue = items.map((i) => i.track.id); log.push('play'); },
    appendQueue(items) { h.queue.push(...items.map((i) => i.track.id)); log.push('append'); },
    pause() { log.push('pause'); }, resume() { log.push('resume'); },
    setVolumeMultiplier(m) { h.volume = m; },
    setRefill(fn) { refill = fn as typeof refill; log.push(fn ? 'setRefill' : 'clearRefill'); },
    getRefill: () => refill,
    nowPlaying: null, isPlaying: true, remaining: 20,
  };
  return h;
}

test('sessão: regista refill no host, que devolve faixas novas sem repetir (sem ecrã aberto)', async () => {
  let now = 0;
  const s = new WorkoutSession(() => {}, () => now);
  const h = mockHost(); s.setHost(h);
  assert.ok(await s.start({ options: { preset: 'misto', curve: 'constante' } }));
  assert.equal(h.log.filter((l) => l === 'setRefill').length, 1);
  const first = new Set(h.queue);
  const more = (await h.getRefill()!(null)) as { track: ModeTrack }[];
  assert.ok(more.length > 0);
  assert.ok(more.every((m) => !first.has(m.track.id)));
  s.stop();
  assert.ok(h.log.includes('clearRefill') && h.log.includes('pause'));
});

test('sessão: o descanso do HIIT baixa o volume; sair do modo repõe-no sem pausar', async () => {
  let now = 0;
  const phases: string[] = [];
  const s = new WorkoutSession((p) => phases.push(p), () => now);
  const h = mockHost(); s.setHost(h);
  await s.start({ options: { preset: 'hiit' }, intervals: { warmupSec: 0, workSec: 20, restSec: 10, rounds: 3, cooldownSec: 0 }, restVolume: 0.4 });
  assert.equal(s.snapshot.iv.phase, 'work');
  now = 21_000; s.tick();
  assert.equal(s.snapshot.iv.phase, 'rest');
  assert.equal(h.volume, 0.4);
  assert.deepEqual(phases, ['rest']);
  s.deactivate();
  assert.equal(h.volume, 1);
  assert.ok(!h.log.includes('pause'));
  assert.equal(s.snapshot.status, 'idle');
});

test('sessão: o temporizador continua na sessão (estado não depende do ecrã)', async () => {
  let now = 0;
  const s = new WorkoutSession(() => {}, () => now);
  const h = mockHost(); s.setHost(h);
  await s.start({ options: { preset: 'hiit' }, intervals: { warmupSec: 0, workSec: 20, restSec: 10, rounds: 2, cooldownSec: 0 } });
  now = 25_000; s.tick();
  // Um "novo ecrã" lê a mesma sessão e vê a fase certa.
  assert.equal(s.snapshot.iv.phase, 'rest');
  assert.equal(s.snapshot.iv.round, 1);
  now = 31_000; s.tick();
  assert.equal(s.snapshot.iv.phase, 'work');
  assert.equal(h.volume, 1);
  s.stop();
});
