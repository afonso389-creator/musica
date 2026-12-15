import { test } from 'vitest';
import assert from 'node:assert/strict';
import { estimateMood, moodScore, filterForMood, blendPoint } from './moodFilter';
import { buildMoodQueue } from './moodQueue';
import { gatherMoodCandidates, jamendoParams } from './sources';
import { MOODS, MOOD_LIST } from './moods';
import { createRecommender } from '../../recommender';
import type { MoodTrack } from './types';

const t = (id: string, x: Partial<MoodTrack> = {}): MoodTrack =>
  ({ id, source: 'jamendo', title: `Song ${id}`, artist: `A${id}`, genres: [], tags: [], durationSec: 200, ...x });

const happy = (id: string, x: Partial<MoodTrack> = {}) => t(id, { tags: ['happy', 'upbeat'], genres: ['pop'], speed: 'high', ...x });
const sad = (id: string, x: Partial<MoodTrack> = {}) => t(id, { tags: ['sad', 'melancholic'], genres: ['ballad'], speed: 'low', ...x });
const calm = (id: string, x: Partial<MoodTrack> = {}) => t(id, { tags: ['relaxing', 'calm'], genres: ['acoustic'], speed: 'verylow', ...x });
const metal = (id: string, x: Partial<MoodTrack> = {}) => t(id, { tags: ['aggressive'], genres: ['metal'], speed: 'veryhigh', ...x });

test('estimativa: alegre tem valência alta, triste baixa, metal energia alta', () => {
  const h = estimateMood(happy('h')), s = estimateMood(sad('s')), m = estimateMood(metal('m')), c = estimateMood(calm('c'));
  assert.ok(h.valence > 0.7 && s.valence < 0.3, `${h.valence} ${s.valence}`);
  assert.ok(m.energy > 0.85 && c.energy < 0.25, `${m.energy} ${c.energy}`);
  assert.ok(h.confidence > 0.6);
  assert.equal(estimateMood(t('x')).confidence, 0);
});

test('cada humor aceita a faixa certa e rejeita a oposta', () => {
  const cases: [string, MoodTrack, MoodTrack][] = [
    ['feliz', happy('1'), sad('2')],
    ['triste', sad('3'), happy('4', { tags: ['party', 'happy'] })],
    ['relaxado', calm('5'), metal('6')],
    ['energetico', t('7', { tags: ['energetic'], genres: ['edm'], speed: 'veryhigh', bpm: 128 }), calm('8')],
    ['romantico', t('9', { tags: ['romantic', 'love song'], genres: ['soul'], speed: 'low' }), metal('10')],
    ['zangado', metal('11'), calm('12', { tags: ['lullaby', 'calm'] })],
    ['sonhador', t('13', { tags: ['dreamy', 'ethereal'], genres: ['dreampop'], speed: 'low' }), t('14', { tags: ['party', 'workout'], genres: ['edm'], speed: 'veryhigh' })],
  ];
  for (const [mood, good, bad] of cases) {
    const g = moodScore(good, { mood: mood as any }), b = moodScore(bad, { mood: mood as any });
    assert.ok(g.accepted, `${mood} devia aceitar (${g.score})`);
    assert.equal(b.accepted, false, `${mood} devia rejeitar (${b.score})`);
  }
});

test('faixa sem pistas de humor não entra', () => {
  assert.equal(moodScore(t('nada'), { mood: 'feliz' }).accepted, false);
});

test('nostálgico prefere música antiga', () => {
  const old = t('o', { tags: ['retro'], genres: ['pop'], year: 1986 });
  const recent = t('n', { tags: ['retro'], genres: ['pop'], year: 2026 });
  assert.ok(moodScore(old, { mood: 'nostalgico' }, 2026).score > moodScore(recent, { mood: 'nostalgico' }, 2026).score);
});

test('nome da playlist (tag playlist:...) e título contam como pistas', () => {
  const fromPl = t('p', { source: 'deezer', tags: ['playlist:Sad Songs to Cry To'] });
  assert.ok(moodScore(fromPl, { mood: 'triste' }).accepted);
  assert.equal(moodScore(fromPl, { mood: 'feliz' }).accepted, false);
  const titled = t('l', { title: 'Meu Amor', genres: ['rnb'], speed: 'low' });
  assert.ok(moodScore(titled, { mood: 'romantico' }).score > moodScore(titled, { mood: 'zangado' }).score);
});

test('previews e explícitas respeitam as opções', () => {
  const p = happy('p', { isPreview: true, tags: ['happy'], genres: [] });
  assert.ok(moodScore(p, { mood: 'feliz' }).accepted);
  assert.ok(moodScore(p, { mood: 'feliz' }).score < moodScore(happy('q', { tags: ['happy'], genres: [] }), { mood: 'feliz' }).score);
  assert.equal(moodScore(p, { mood: 'feliz', allowPreviews: false }).accepted, false);
  assert.equal(moodScore(happy('e', { explicit: true }), { mood: 'feliz', noExplicit: true }).accepted, false);
});

test('filterForMood ordena do melhor para o pior', () => {
  const r = filterForMood([sad('s'), happy('h1'), happy('h2', { tags: ['happy'] }), metal('m')], { mood: 'feliz' });
  assert.deepEqual(r.map((x) => x.track.id), ['h1', 'h2']);
});

test('blendPoint vai do humor de partida ao alvo', () => {
  const a = MOODS.triste, b = MOODS.feliz;
  assert.equal(blendPoint(a, b, 0).valence, a.valence);
  assert.equal(blendPoint(a, b, 1).valence, b.valence);
  const mid = blendPoint(a, b, 0.5).valence;
  assert.ok(mid > a.valence && mid < b.valence);
});

const mixed = () => [
  ...Array.from({ length: 12 }, (_, i) => sad(`s${i}`)),
  ...Array.from({ length: 12 }, (_, i) => t(`m${i}`, { tags: ['emotional', 'mellow'], genres: ['acoustic'], speed: 'medium' })),
  ...Array.from({ length: 12 }, (_, i) => happy(`h${i}`)),
  ...Array.from({ length: 6 }, (_, i) => metal(`x${i}`)),
];

test('fila sem alvo: só faixas do humor, sem repetir artistas seguidos', () => {
  const q = buildMoodQueue({ candidates: mixed(), history: [], limit: 10, options: { mood: 'triste' }, random: () => 0 });
  assert.equal(q.length, 10);
  assert.ok(q.every((p) => p.trackId.startsWith('s') || p.trackId.startsWith('m')), q.map((p) => p.trackId).join());
  assert.ok(q.every((p) => p.progress === 1));
});

test('fila com alvo: começa triste e acaba feliz, aos poucos', () => {
  const q = buildMoodQueue({ candidates: mixed(), history: [], limit: 12, options: { mood: 'triste', target: 'feliz' }, transitionLength: 8, random: () => 0 });
  assert.ok(q.length >= 10);
  const vals = q.map((p) => estimateMood(p.track).valence);
  assert.ok(vals[0] < 0.3, `início ${vals[0]}`);
  assert.ok(vals[vals.length - 1] > 0.7, `fim ${vals[vals.length - 1]}`);
  const firstHalf = vals.slice(0, 4).reduce((a, b) => a + b) / 4;
  const secondHalf = vals.slice(-4).reduce((a, b) => a + b) / 4;
  assert.ok(secondHalf > firstHalf);
  assert.match(q[1].reason, /A caminho de Feliz/);
  assert.ok(q.every((p) => !p.trackId.startsWith('x')), 'metal nunca entra');
  // progressos não descem
  for (let i = 1; i < q.length; i++) assert.ok(q[i].progress >= q[i - 1].progress);
});

test('continuação (startIndex) e exclude não repetem faixas', () => {
  const opts = { mood: 'triste' as const, target: 'feliz' as const };
  const a = buildMoodQueue({ candidates: mixed(), history: [], limit: 6, options: opts, random: () => 0 });
  const b = buildMoodQueue({ candidates: mixed(), history: [], limit: 6, options: opts, startIndex: 6, exclude: a.map((p) => p.trackId), random: () => 0 });
  assert.equal(new Set([...a, ...b].map((p) => p.trackId)).size, a.length + b.length);
  assert.ok(b[0].progress > a[a.length - 1].progress - 1e-9);
});

test('motor de recomendação: o gosto desempata dentro do humor', () => {
  const cands = Array.from({ length: 8 }, (_, i) => happy(`h${i}`, { artist: i < 4 ? 'Gostado' : `Outro${i}`, genres: i < 4 ? ['pop', 'funk'] : ['pop'] }));
  const now = Date.UTC(2026, 11, 15);
  const history = [0, 1, 2, 3].flatMap((i) => [
    { trackId: `h${i}`, type: 'complete' as const, at: now - 3600e3 * (i + 1), positionSec: 200, durationSec: 200 },
    { trackId: `h${i}`, type: 'like' as const, at: now - 3600e3 * (i + 1), positionSec: 200, durationSec: 200 },
  ]);
  const rec = createRecommender();
  const q = buildMoodQueue({ candidates: cands, history, recommender: rec, limit: 4, options: { mood: 'feliz' }, now, random: () => 0.5 });
  assert.equal(q.length, 4);
  assert.ok(q.slice(0, 2).some((p) => p.track.artist === 'Gostado'), q.map((p) => p.track.artist).join());
});

test('dedupe por ISRC prefere a versão completa', () => {
  const q = buildMoodQueue({
    candidates: [happy('d', { source: 'deezer', isPreview: true, isrc: 'X1' }), happy('j', { isrc: 'X1' })],
    history: [], limit: 5, options: { mood: 'feliz' },
  });
  assert.deepEqual(q.map((p) => p.trackId), ['j']);
});

test('gatherMoodCandidates usa o host, aguenta falhas e marca previews', async () => {
  const calls: string[] = [];
  const host = {
    fullLengthDeezer: false,
    catalog: [happy('cat')],
    jamendo: async (p: Record<string, string>) => { calls.push('j:' + p.fuzzytags); throw new Error('sem client id'); },
    deezerPlaylists: async (q: string) => { calls.push('d:' + q); return [t(`dz-${q}`, { source: 'deezer' })]; },
  };
  const r = await gatherMoodCandidates(host as any, { mood: 'triste', target: 'feliz' });
  assert.ok(calls.some((c) => c.startsWith('j:sad')) && calls.some((c) => c.startsWith('j:happy')));
  assert.ok(r.some((x) => x.id === 'cat'));
  const dz = r.filter((x) => x.source === 'deezer');
  assert.ok(dz.length >= 2 && dz.every((x) => x.isPreview && x.fromPlaylist));
  assert.deepEqual(jamendoParams('relaxado').speed, 'verylow low medium');
});

test('todos os humores têm dados completos', () => {
  assert.equal(MOOD_LIST.length, 8);
  for (const m of MOOD_LIST) {
    assert.ok(m.tags.length && m.jamendoTags.length && m.playlistQueries.length && m.jamendoSpeed.length, m.id);
    assert.ok(m.valence >= 0 && m.valence <= 1 && m.energy >= 0 && m.energy <= 1);
  }
});

test('sessão: regista o refill no host, continua a transição e limpa ao parar', async () => {
  const { startMoodSession, stopMoodSession, getMoodSession } = await import('./session');
  let refill: ((np: any) => any) | null = null;
  const played: string[] = [];
  const pool = [...mixed(), ...Array.from({ length: 30 }, (_, i) => happy(`hh${i}`))];
  const host: any = {
    fullLengthDeezer: true, catalog: pool, history: [], recommender: undefined, nowPlaying: null, remaining: 0,
    jamendo: async () => [], deezerPlaylists: async () => [],
    playQueue: (items: any[]) => items.forEach((i) => played.push(i.track.id)),
    setRefill: (fn: any) => { refill = fn; },
  };
  const n = await startMoodSession(host, { mood: 'triste', target: 'feliz' });
  assert.ok(n > 0 && refill, 'tocou e registou refill');
  const firstLast = getMoodSession()!.picks.get(played[played.length - 1])!.progress;
  const more: any[] = await (refill as unknown as (np: unknown) => Promise<any[]>)(null);
  assert.ok(more.length > 0, 'refill devolve mais faixas');
  assert.ok(more.every((i) => !played.includes(i.track.id)), 'sem repetir');
  assert.ok(getMoodSession()!.picks.get(more[0].track.id)!.progress >= firstLast);
  stopMoodSession();
  assert.equal(refill, null);
  assert.equal(getMoodSession(), null);
});

test('sessão: sem músicas não começa nem regista refill', async () => {
  const { startMoodSession } = await import('./session');
  let called = false;
  const host: any = {
    fullLengthDeezer: true, catalog: [t('nada')], history: [], nowPlaying: null, remaining: 0,
    jamendo: async () => [], deezerPlaylists: async () => [],
    playQueue: () => { called = true; }, setRefill: () => { called = true; },
  };
  assert.equal(await startMoodSession(host, { mood: 'feliz' }), 0);
  assert.equal(called, false);
});
