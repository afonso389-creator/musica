import { test } from 'vitest';
import assert from 'node:assert/strict';
import { studyScore, filterForStudy } from '../../../src/modes/estudo/studyFilter';
import { studyQueue } from '../../../src/modes/estudo/studyQueue';
import { createPomodoro, start, tick, pause, resume, remainingMs, skip, formatRemaining } from '../../../src/modes/estudo/pomodoro';
import { loadStudyCandidates, jamendoStudyParams } from '../../../src/modes/estudo/loader';
type Track = Awaited<ReturnType<typeof loadStudyCandidates>>[number];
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

test('loader: sem Premium não pede nem usa Deezer; uma fonte a falhar não estraga as outras', async () => {
  const tr = (id: string, source: Track['source']): Track => ({ id, source, title: id, artist: 'x', genres: ['ambient'], tags: [], durationSec: 200 });
  let deezerCalls = 0;
  const host = {
    jamendo: async () => [tr('jamendo:1', 'jamendo'), tr('jamendo:1', 'jamendo')],
    deezerPlaylists: async () => { deezerCalls++; return [tr('deezer:2', 'deezer')]; },
    catalog: [tr('deezer:3', 'deezer'), tr('jamendo:4', 'jamendo')],
    fullLengthDeezer: false,
  };
  assert.deepEqual((await loadStudyCandidates(host, 'misto')).map((x) => x.id), ['jamendo:1', 'jamendo:4']);
  assert.equal(deezerCalls, 0);
  const premium = { ...host, fullLengthDeezer: true, jamendo: async (): Promise<Track[]> => { throw new Error('sem client id'); } };
  assert.deepEqual((await loadStudyCandidates(premium, 'misto')).map((x) => x.id).sort(), ['deezer:2', 'deezer:3', 'jamendo:4']);
});

test('studyQueue não repete faixas já na fila', () => {
  const c = [t('a', { genres: ['ambient'] }), t('b', { genres: ['piano'] })];
  assert.deepEqual(studyQueue({ candidates: c, history: [], limit: 5, excludeIds: new Set(['a']) }).map((x) => x.trackId), ['b']);
});
