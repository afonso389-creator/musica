import { test } from 'vitest';
import assert from 'node:assert/strict';
import { studyScore, filterForStudy } from '../../../src/modes/estudo/studyFilter';
import { studyQueue } from '../../../src/modes/estudo/studyQueue';
import { createPomodoro, start, tick, pause, resume, remainingMs, skip, formatRemaining } from '../../../src/modes/estudo/pomodoro';
import { loadStudyCandidates, jamendoStudyParams } from '../../../src/modes/estudo/loader';
import { StudySession } from '../../../src/modes/estudo/studySession';
type ModeHost = Parameters<StudySession['start']>[0];
type Track = Awaited<ReturnType<typeof loadStudyCandidates>>['tracks'][number];
import type { StudyTrack } from '../../../src/modes/estudo/types';

const t = (id: string, x: Partial<StudyTrack> = {}): StudyTrack =>
  ({ id, source: 'jamendo', title: `Song ${id}`, artist: `A${id}`, genres: [], tags: [], durationSec: 180, ...x });

test('lo-fi instrumental é aceite com nota alta', () => {
  const v = studyScore(t('1', { genres: ['Lo-Fi'], vocalInstrumental: 'instrumental', speed: 'low' }));
  assert.ok(v.accepted); assert.ok(v.score > 0.85, String(v.score));
});

test('metal, trap e pop com voz são rejeitados', () => {
  for (const g of ['metal', 'trap', 'pop']) {
    assert.equal(studyScore(t(g, { genres: [g], vocalInstrumental: 'vocal' })).accepted, false, g);
    assert.equal(studyScore(t(g + 'x', { genres: [g] })).accepted, false, g + ' sem info de voz');
  }
});

test('faixa com voz só passa com allowVocals', () => {
  const tr = t('v', { genres: ['ambient'], vocalInstrumental: 'vocal', speed: 'low' });
  assert.equal(studyScore(tr).accepted, false);
  assert.equal(studyScore(tr, { allowVocals: true }).accepted, true);
});

test('"lofi hip hop" não é tratado como rap', () => {
  assert.ok(studyScore(t('h', { genres: ['hip-hop', 'lofi'] })).accepted);
  assert.equal(studyScore(t('r', { genres: ['hip-hop'] })).accepted, false);
});

test('previews de 30 s ficam de fora por omissão', () => {
  const p = t('p', { source: 'deezer', genres: ['classical'], isPreview: true, durationSec: 30 });
  assert.equal(studyScore(p).accepted, false);
  assert.ok(studyScore(p, { allowPreviews: true }).accepted);
});

test('ritmo muito rápido e letra explícita penalizam', () => {
  const base = studyScore(t('a', { genres: ['electronic'], bpm: 90 })).score;
  assert.ok(studyScore(t('b', { genres: ['electronic'], bpm: 170 })).score < base);
  assert.ok(studyScore(t('c', { genres: ['electronic'], bpm: 90, explicit: true })).score < base);
});

test('nome da playlist conta como pista (faixas do Spotify não têm géneros)', () => {
  const s = t('s', { source: 'spotify', fromPlaylist: 'Lofi beats to study/relax' });
  assert.ok(studyScore(s).accepted);
  assert.equal(studyScore(t('s2', { source: 'spotify', fromPlaylist: 'Gym hype' })).accepted, false);
});

test('estilo escolhido filtra: Clássica não deixa entrar lo-fi', () => {
  const lofi = t('l', { genres: ['lofi'], vocalInstrumental: 'instrumental' });
  const bach = t('b', { genres: ['classical'], title: 'Prelude in C', vocalInstrumental: 'instrumental' });
  const r = filterForStudy([lofi, bach], { preset: 'classica', minScore: 0.75 });
  assert.deepEqual(r.map((x) => x.track.id), ['b']);
});

test('studyQueue usa o motor para ordenar só faixas aprovadas', () => {
  const cands = [t('ok1', { genres: ['ambient'] }), t('ok2', { genres: ['piano'] }), t('bad', { genres: ['metal'] })];
  let seen: string[] = [];
  const rec = { recommend: (i: { candidates: StudyTrack[] }) => { seen = i.candidates.map((c) => c.id); return [{ trackId: 'ok2', score: 1 }, { trackId: 'ok1', score: 0.5 }]; } };
  const q = studyQueue({ candidates: cands, history: [], recommender: rec, limit: 5 });
  assert.ok(!seen.includes('bad'));
  assert.deepEqual(q.map((x) => x.trackId).sort(), ['ok1', 'ok2']);
  assert.deepEqual(studyQueue({ candidates: [cands[2]], history: [], limit: 5 }), []);
});

test('Pomodoro: foco -> pausa curta -> ... -> pausa longa ao 4.º bloco', () => {
  let s = start(createPomodoro({ focusMin: 1, shortBreakMin: 1, longBreakMin: 2 }), 0);
  const phases: string[] = [];
  for (let m = 1; m <= 8; m++) { const r = tick(s, m * 60_000); s = r.state; phases.push(...r.entered); }
  assert.deepEqual(phases, ['shortBreak', 'focus', 'shortBreak', 'focus', 'shortBreak', 'focus', 'longBreak']);
  assert.equal(s.completedFocus, 4);
});

test('Pomodoro: pausa congela o tempo, separador suspenso recupera', () => {
  let s = start(createPomodoro(), 0);
  s = pause(s, 60_000);
  assert.equal(remainingMs(s, 10 * 60_000), 24 * 60_000);
  s = resume(s, 10 * 60_000);
  assert.equal(remainingMs(s, 10 * 60_000), 24 * 60_000);
  const r = tick(s, 10 * 60_000 + 24 * 60_000 + 5 * 60_000 + 1);
  assert.deepEqual(r.entered, ['shortBreak', 'focus']);
  assert.equal(skip(r.state, 0).phase, 'shortBreak');
  assert.equal(formatRemaining(61_000), '01:01');
});

test('Jamendo: parâmetros de estudo (espaços viram "+" no URLSearchParams)', () => {
  const qs = new URLSearchParams(jamendoStudyParams('lofi')).toString();
  assert.match(qs, /vocalinstrumental=instrumental/);
  assert.match(qs, /speed=verylow\+low\+medium/);
  assert.match(qs, /fuzzytags=lofi\+chillhop/);
});

test('tag "playlist:<nome>" da Deezer conta como pista', () => {
  assert.ok(studyScore(t('d', { source: 'deezer', tags: ['playlist:Lofi Study Beats'] })).accepted);
  assert.equal(studyScore(t('d2', { source: 'deezer', tags: ['playlist:Workout Hits'] })).accepted, false);
});

const tr = (id: string, source: Track['source'], genres = ['ambient']): Track => ({ id, source, title: id, artist: 'x' + id, genres, tags: [], durationSec: 200 });

test('loader: com Jamendo e sem Premium, não pede nem usa Deezer', async () => {
  let deezerCalls = 0;
  const host = {
    jamendo: async () => [tr('jamendo:1', 'jamendo'), tr('jamendo:1', 'jamendo')],
    deezerPlaylists: async () => { deezerCalls++; return [tr('deezer:2', 'deezer')]; },
    catalog: [tr('deezer:3', 'deezer'), tr('jamendo:4', 'jamendo')],
    fullLengthDeezer: false,
  };
  const r = await loadStudyCandidates(host, 'misto');
  assert.deepEqual(r.tracks.map((x) => x.id), ['jamendo:1', 'jamendo:4']);
  assert.equal(r.source, 'full');
  assert.equal(deezerCalls, 0);
});

test('loader: sem Client ID da Jamendo nem Premium, usa excertos da Deezer (erro #1 do QA)', async () => {
  const host = {
    jamendo: async (): Promise<Track[]> => { throw new Error('sem client id'); },
    deezerPlaylists: async () => [tr('deezer:2', 'deezer')],
    catalog: [] as Track[],
    fullLengthDeezer: false,
  };
  const r = await loadStudyCandidates(host, 'misto');
  assert.equal(r.source, 'previews');
  assert.deepEqual(r.tracks.map((x) => x.id), ['deezer:2']);
});

test('loader: com Premium, Jamendo a falhar não estraga a Deezer', async () => {
  const host = {
    jamendo: async (): Promise<Track[]> => { throw new Error('x'); },
    deezerPlaylists: async () => [tr('deezer:2', 'deezer')],
    catalog: [tr('deezer:3', 'deezer')],
    fullLengthDeezer: true,
  };
  const r = await loadStudyCandidates(host, 'misto');
  assert.equal(r.source, 'full');
  assert.deepEqual(r.tracks.map((x) => x.id).sort(), ['deezer:2', 'deezer:3']);
});

function fakeHost(over: Partial<ModeHost> = {}) {
  const calls: string[] = [];
  const h = {
    recommender: { recommend: (i: { candidates: Track[]; limit: number }) => i.candidates.slice(0, i.limit).map((c, k) => ({ trackId: c.id, score: 1 - k / 100 })) },
    history: [], catalog: [], fullLengthDeezer: false,
    jamendo: async () => Array.from({ length: 40 }, (_, k) => tr(`jamendo:${k}`, 'jamendo')),
    deezerSearch: async () => [], deezerPlaylists: async () => [], deezerChart: async () => [],
    deezerRelated: async () => [], deezerArtistTop: async () => [],
    refill: null as null | ((np: Track | null) => unknown),
    playQueue: (items: { track: Track }[]) => { calls.push('play:' + items.length); h.nowPlaying = items[0].track; },
    appendQueue: () => { calls.push('append'); },
    setRefill: (fn: ((np: Track | null) => unknown) | null) => { h.refill = fn; calls.push(fn ? 'setRefill' : 'clearRefill'); },
    pause: () => { calls.push('pause'); }, resume: () => { calls.push('resume'); },
    next: () => {}, previous: () => {}, setLiked: () => {}, isLiked: () => false, setVolumeMultiplier: () => {},
    nowPlaying: null as Track | null, isPlaying: true, remaining: 10,
    ...over,
  };
  return { host: h as unknown as ModeHost & { refill: ((np: Track | null) => Promise<{ track: Track }[]>) | null; nowPlaying: Track | null }, calls };
}

const cfg = { options: { preset: 'misto' as const }, pomodoroOn: true, pomodoro: { focusMin: 1, shortBreakMin: 1, longBreakMin: 1, cyclesBeforeLong: 4 }, musicInBreaks: false };

test('sessão: Pomodoro e refill vivem fora do componente (erros #3 e #5 do QA)', async () => {
  let clock = 0;
  const s = new StudySession({ now: () => clock });
  const { host, calls } = fakeHost();
  assert.equal(await s.start(host, cfg), true);
  assert.deepEqual(calls.slice(0, 2), ['play:15', 'setRefill']);
  // Sem componente montado: o host pede mais faixas e não repete as que já tocaram.
  const more = await host.refill!(host.nowPlaying);
  assert.equal(more.length, 10);
  // Relógio a andar: pausa curta pausa a música, foco retoma.
  clock = 60_000; s.tick();
  assert.equal(s.getSnapshot().pomodoro.phase, 'shortBreak');
  clock = 120_000; s.tick();
  assert.deepEqual(calls.slice(-2), ['pause', 'resume']);
  s.end(); assert.ok(calls.includes('clearRefill'));
});

test('sessão: outra reprodução começou, termina sem pausar a música dos outros', async () => {
  let clock = 0;
  const s = new StudySession({ now: () => clock });
  const { host, calls } = fakeHost();
  await s.start(host, cfg);
  await host.refill!(tr('deezer:outra', 'deezer')); // o host diz que agora toca outra coisa
  clock = 60_000; s.tick();
  assert.equal(s.getSnapshot().status, 'idle');
  assert.ok(!calls.includes('pause'));
  assert.ok(!calls.includes('clearRefill'));
});

test('sessão: sem nenhuma fonte fica "empty"', async () => {
  const s = new StudySession();
  const { host } = fakeHost({ jamendo: async () => { throw new Error('x'); } });
  assert.equal(await s.start(host, cfg), false);
  assert.equal(s.getSnapshot().status, 'empty');
});

test('studyQueue não repete faixas já na fila', () => {
  const c = [t('a', { genres: ['ambient'] }), t('b', { genres: ['piano'] })];
  assert.deepEqual(studyQueue({ candidates: c, history: [], limit: 5, excludeIds: new Set(['a']) }).map((x) => x.trackId), ['b']);
});
