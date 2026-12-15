import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createRecommender, jamendoTagsToExplore, type ListenEvent, type Track } from '../../../src/recommender/index';
import { canonicalTags } from '../../../src/recommender/features';

const NOW = Date.UTC(2026, 11, 15, 12);
const MIN = 60_000;
const DAY = 86_400_000;

function rng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

let n = 0;
function tr(artist: string, genres: string[], extra: Partial<Track> = {}): Track {
  n++;
  return { id: `t${n}`, source: 'jamendo', title: `Song ${n}`, artist, genres, tags: [], durationSec: 200, ...extra };
}

function catalog(): Track[] {
  n = 0;
  const out: Track[] = [];
  const genres: Record<string, string[]> = {
    rock: ['Rock A', 'Rock B', 'Rock C', 'Rock D'],
    jazz: ['Jazz A', 'Jazz B', 'Jazz C', 'Jazz D'],
    electronic: ['Elec A', 'Elec B', 'Elec C', 'Elec D'],
    classical: ['Class A', 'Class B', 'Class C', 'Class D'],
  };
  for (const [g, artists] of Object.entries(genres))
    for (const a of artists) for (let i = 0; i < 5; i++) out.push(tr(a, [g], { popularity: 0.2 + 0.1 * i }));
  return out;
}

const ev = (trackId: string, type: ListenEvent['type'], at: number, positionSec = 200, extra: Partial<ListenEvent> = {}): ListenEvent => ({
  trackId, type, at, positionSec, durationSec: 200, context: 'radio', ...extra,
});

function listenAll(tracks: Track[], type: 'complete' | 'skip', start: number): ListenEvent[] {
  return tracks.map((t, i) => ev(t.id, type, start + i * 4 * MIN, type === 'skip' ? 8 : 200));
}

const genreOf = (cat: Track[], id: string) => cat.find((t) => t.id === id)!.genres[0];

test('Para ti favorece o género que o utilizador ouve até ao fim e evita o que salta', () => {
  const cat = catalog();
  const rock = cat.filter((t) => t.genres[0] === 'rock').slice(0, 8);
  const jazz = cat.filter((t) => t.genres[0] === 'jazz').slice(0, 8);
  const history = [...listenAll(rock, 'complete', NOW - 3 * DAY), ...listenAll(jazz, 'skip', NOW - 2 * DAY)];
  const r = createRecommender({ explorationRate: 0 }).recommend({ candidates: cat, history, limit: 10, now: NOW, random: rng() });
  assert.equal(r.length, 10);
  const genres = r.map((x) => genreOf(cat, x.trackId));
  assert.ok(genres.filter((g) => g === 'rock').length >= 6, genres.join(','));
  assert.equal(genres.filter((g) => g === 'jazz').length, 0, genres.join(','));
});

test('dislike exclui a faixa para sempre; like faz voltar uma favorita', () => {
  const cat = catalog();
  const [a, b] = cat;
  const history = [ev(a.id, 'dislike', NOW - DAY), ev(b.id, 'complete', NOW - 5 * DAY), ev(b.id, 'like', NOW - 5 * DAY)];
  const r = createRecommender({ explorationRate: 0 }).recommend({ candidates: cat, history, limit: 20, now: NOW, random: rng() });
  assert.ok(!r.some((x) => x.trackId === a.id));
  const fav = r.find((x) => x.trackId === b.id);
  assert.ok(fav, 'favorita devia aparecer');
  assert.equal(fav!.reason, 'Uma das tuas favoritas');
});

test('autoplay segue a faixa atual, não repete e não põe o mesmo artista seguido', () => {
  const cat = catalog();
  const seed = cat.find((t) => t.genres[0] === 'electronic')!;
  const recent = cat.filter((t) => t.genres[0] === 'electronic' && t.id !== seed.id)[0];
  const history = [ev(recent.id, 'complete', NOW - 10 * MIN), ev(seed.id, 'play', NOW - MIN)];
  const r = createRecommender().recommend({ candidates: cat, history, seedTrackIds: [seed.id], limit: 5, now: NOW, random: rng() });
  assert.equal(genreOf(cat, r[0].trackId), 'electronic');
  assert.ok(!r.some((x) => x.trackId === seed.id || x.trackId === recent.id));
  const first = cat.find((t) => t.id === r[0].trackId)!;
  assert.notEqual(first.artist, seed.artist);
  assert.match(r[0].reason!, /Porque ouviste|Mais de/);
});

test('skips na sessão afastam o autoplay desse estilo', () => {
  const cat = catalog();
  const seed = cat.find((t) => t.genres[0] === 'rock')!;
  const skippedElec = cat.filter((t) => t.genres[0] === 'electronic').slice(0, 3);
  const history = [
    ...skippedElec.map((t, i) => ev(t.id, 'skip', NOW - (10 - i) * MIN, 5)),
    ev(seed.id, 'play', NOW - MIN),
  ];
  const r = createRecommender().recommend({ candidates: cat, history, seedTrackIds: [seed.id], limit: 8, now: NOW, random: rng(7) });
  assert.ok(!r.some((x) => genreOf(cat, x.trackId) === 'electronic'));
});

test('diversidade: no máximo 2 faixas por artista e vários artistas no topo', () => {
  const cat = catalog();
  const rock = cat.filter((t) => t.genres[0] === 'rock');
  const history = listenAll(rock.slice(0, 5), 'complete', NOW - DAY); // tudo do mesmo artista
  const r = createRecommender().recommend({ candidates: cat, history, limit: 12, now: NOW, random: rng() });
  const counts = new Map<string, number>();
  for (const x of r) {
    const a = cat.find((t) => t.id === x.trackId)!.artist;
    counts.set(a, (counts.get(a) ?? 0) + 1);
  }
  assert.ok(Math.max(...counts.values()) <= 2);
  assert.ok(counts.size >= 6);
});

test('exploração: a lista "Para ti" inclui descobertas fora do habitual', () => {
  const cat = catalog();
  const rock = cat.filter((t) => t.genres[0] === 'rock').slice(0, 10);
  const r = createRecommender({ explorationRate: 0.2 }).recommend({
    candidates: cat, history: listenAll(rock, 'complete', NOW - DAY), limit: 10, now: NOW, random: rng(3),
  });
  assert.ok(r.some((x) => x.reason === 'Uma descoberta fora do habitual'));
  assert.notEqual(r[0].reason, 'Uma descoberta fora do habitual');
});

test('arranque a frio: usa as preferências do onboarding e, sem nada, popularidade com variedade', () => {
  const cat = catalog();
  const rec = createRecommender({ explorationRate: 0 });
  const withPrefs = rec.recommend({ candidates: cat, history: [], limit: 6, now: NOW, preferences: { genres: ['Jazz'] }, random: rng() });
  assert.ok(withPrefs.filter((x) => genreOf(cat, x.trackId) === 'jazz').length >= 4);
  assert.match(withPrefs[0].reason!, /jazz/i);

  const blank = rec.recommend({ candidates: cat, history: [], limit: 8, now: NOW, random: rng() });
  assert.equal(blank.length, 8);
  assert.ok(new Set(blank.map((x) => genreOf(cat, x.trackId))).size >= 3);
});

test('previews de 30 s: ouvir a preview até ao fim conta menos do que a faixa inteira', () => {
  n = 100;
  const full = tr('Big Artist', ['pop'], { source: 'deezer' });
  const prev = tr('Other Artist', ['funk'], { source: 'deezer', isPreview: true });
  const neutral = [tr('X', ['pop']), tr('Y', ['funk'])];
  const history = [
    ev(full.id, 'complete', NOW - DAY, 200),
    ev(prev.id, 'complete', NOW - DAY, 30, { isPreview: true }),
  ];
  const r = createRecommender({ explorationRate: 0 }).recommend({
    candidates: [full, prev, ...neutral], history, limit: 4, now: NOW, random: rng(),
  });
  const pos = (id: string) => r.findIndex((x) => x.trackId === id);
  assert.ok(pos(neutral[0].id) < pos(neutral[1].id), JSON.stringify(r));
});

test('a mesma música em duas fontes aparece uma só vez (prefere a completa)', () => {
  n = 200;
  const a = tr('Famous', ['pop'], { source: 'deezer', isPreview: true, isrc: 'USABC1234567', title: 'Hit' });
  const b = tr('Famous', ['pop'], { source: 'spotify', isrc: 'usabc1234567', title: 'Hit' });
  const c = tr('Someone', ['pop']);
  const r = createRecommender().recommend({ candidates: [a, b, c], history: [], limit: 3, now: NOW, random: rng() });
  const ids = r.map((x) => x.trackId);
  assert.ok(ids.includes(b.id) && !ids.includes(a.id));
});

test('géneros de fontes diferentes juntam-se (Deezer "Rap/Hip Hop" = Jamendo "hiphop")', () => {
  assert.deepEqual(canonicalTags('Rap/Hip Hop'), ['hiphop']);
  assert.deepEqual(canonicalTags('R&B'), ['rnb']);
  assert.deepEqual(canonicalTags('hip-hop'), ['hiphop']);
});

test('jamendoTagsToExplore devolve gostos principais e tags vizinhas', () => {
  n = 300;
  const t1 = tr('A', ['rock'], { tags: ['indie'] });
  const t2 = tr('B', ['rock'], { tags: ['grunge'] });
  const t3 = tr('C', ['jazz']);
  const tags = jamendoTagsToExplore([ev(t1.id, 'complete', NOW - DAY), ev(t1.id, 'like', NOW - DAY)], [t1, t2, t3], { now: NOW, limit: 4 });
  assert.equal(tags[0], 'rock');
  assert.ok(tags.includes('grunge'));
  assert.ok(!tags.includes('jazz'));
});

test('casos limite: sem candidatos, limite 0, eventos de faixas desconhecidas', () => {
  const rec = createRecommender();
  assert.deepEqual(rec.recommend({ candidates: [], history: [], limit: 5 }), []);
  const cat = catalog();
  assert.deepEqual(rec.recommend({ candidates: cat, history: [], limit: 0 }), []);
  const r = rec.recommend({ candidates: cat, history: [ev('ghost', 'complete', NOW)], limit: 5, now: NOW });
  assert.equal(r.length, 5);
});

test('desempenho: 5000 candidatos e 20000 eventos em menos de 1 s', () => {
  n = 1000;
  const g = ['rock', 'pop', 'jazz', 'electronic', 'hiphop', 'fado', 'metal', 'classical'];
  const cat = Array.from({ length: 5000 }, (_, i) => tr(`Artist ${i % 700}`, [g[i % g.length]], { tags: [g[(i * 7) % g.length]], bpm: 80 + (i % 90), year: 1970 + (i % 55) }));
  const r0 = rng(9);
  const history = Array.from({ length: 20000 }, (_, i) => ev(cat[Math.floor(r0() * 5000)].id, r0() < 0.3 ? 'skip' : 'complete', NOW - i * 3 * MIN));
  const rec = createRecommender();
  const t0 = performance.now();
  rec.recommend({ candidates: cat, history, limit: 30, now: NOW });
  rec.recommend({ candidates: cat, history, seedTrackIds: [cat[0].id], limit: 5, now: NOW });
  const ms = performance.now() - t0;
  assert.ok(ms < 1000, `${ms} ms`);
});

test('modo de estudo: o que se ouve a estudar pesa pouco fora do modo de estudo', () => {
  const cat = catalog();
  const rock = cat.filter((t) => t.genres[0] === 'rock').slice(0, 3);
  const jazz = cat.filter((t) => t.genres[0] === 'jazz').slice(0, 10);
  const history = [
    ...listenAll(rock, 'complete', NOW - 2 * DAY),
    ...listenAll(jazz, 'complete', NOW - DAY).map((e) => ({ ...e, context: 'study' as const })),
  ];
  const rec = createRecommender({ explorationRate: 0 });
  const normal = rec.recommend({ candidates: cat, history, limit: 1, now: NOW, random: rng() });
  assert.equal(genreOf(cat, normal[0].trackId), 'rock');
  const study = rec.recommend({ candidates: cat, history, limit: 1, now: NOW, studyMode: true, random: rng() });
  assert.equal(genreOf(cat, study[0].trackId), 'jazz');
});

test("modo humor: skips com context 'mood' castigam metade", () => {
  const cat = catalog();
  const [a, b] = cat;
  const history = [ev(a.id, 'skip', NOW - DAY, 8), ev(b.id, 'skip', NOW - DAY, 8, { context: 'mood' })];
  const r = createRecommender({ explorationRate: 0 }).recommend({ candidates: [a, b], history, limit: 2, now: NOW, random: rng() });
  assert.equal(r[0].trackId, b.id);
});

test('activity: eventos de treino pesam por inteiro quando se recomenda para treino', () => {
  const cat = catalog();
  const rock = cat.filter((t) => t.genres[0] === 'rock').slice(0, 3);
  const elec = cat.filter((t) => t.genres[0] === 'electronic').slice(0, 6);
  const history = [
    ...listenAll(rock, 'complete', NOW - 2 * DAY),
    ...listenAll(elec, 'complete', NOW - DAY).map((e) => ({ ...e, context: 'workout' })),
  ];
  const rec = createRecommender({ explorationRate: 0 });
  const w = rec.recommend({ candidates: cat, history, limit: 1, now: NOW, modeContext: 'workout', random: rng() });
  assert.equal(genreOf(cat, w[0].trackId), 'electronic');
});
