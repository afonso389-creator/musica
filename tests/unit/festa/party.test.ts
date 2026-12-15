import { test } from 'vitest';
import assert from 'node:assert/strict';
import { partyScore, filterForParty, estimateEnergy, playlistOf } from '../../../src/modes/festa/partyFilter';
import { partyQueue, energyTarget, recentlyPlayedIds } from '../../../src/modes/festa/partyQueue';
import { gatherPartyCandidates } from '../../../src/modes/festa/gather';
import type { PartyTrack } from '../../../src/modes/festa/types';

const t = (id: string, x: Partial<PartyTrack> = {}): PartyTrack =>
  ({ id, source: 'deezer', title: `Song ${id}`, artist: `A${id}`, genres: [], tags: [], durationSec: 200, ...x });

test('êxito dançável é aceite com nota alta', () => {
  const v = partyScore(t('1', { genres: ['Dance'], popularity: 0.9, bpm: 124, fromChart: true }));
  assert.ok(v.accepted); assert.ok(v.score > 0.85, String(v.score)); assert.ok(v.energy > 0.75);
});

test('música calma, clássica e metal ficam de fora', () => {
  for (const g of ['ambient', 'classical', 'lofi', 'metal']) {
    assert.equal(partyScore(t(g, { genres: [g], popularity: 0.5 })).accepted, false, g);
  }
});

test('versões acústicas e faixas demasiado longas ou curtas descem', () => {
  const base = partyScore(t('a', { genres: ['pop'], popularity: 0.7 })).score;
  assert.ok(partyScore(t('b', { genres: ['pop'], popularity: 0.7, title: 'Hit (Acoustic)' })).score < base);
  assert.ok(partyScore(t('c', { genres: ['pop'], popularity: 0.7, durationSec: 600 })).score < base);
  assert.ok(partyScore(t('d', { genres: ['pop'], popularity: 0.7, durationSec: 45 })).score < base);
});

test('excertos de 30 s só entram se permitidos; letra explícita sai em modo família', () => {
  const p = t('p', { genres: ['pop'], popularity: 0.9, isPreview: true, durationSec: 30 });
  assert.equal(partyScore(p).accepted, false);
  assert.ok(partyScore(p, { allowPreviews: true }).accepted);
  const e = t('e', { genres: ['hiphop'], popularity: 0.9, explicit: true });
  assert.ok(partyScore(e).accepted);
  assert.equal(partyScore(e, { cleanOnly: true }).accepted, false);
});

test('a tag playlist:<nome> do host conta como pista', () => {
  const s = t('s', { tags: ['playlist:Party Hits 2026'], popularity: 0.6 });
  assert.equal(playlistOf(s), 'Party Hits 2026');
  assert.ok(partyScore(s).accepted);
  assert.equal(partyScore(t('s2', { tags: ['playlist:Sleep sounds'], popularity: 0.6 })).accepted, false);
});

test('estilo escolhido filtra (Latino não deixa entrar techno) e Retro respeita a época', () => {
  const r = filterForParty([t('l', { genres: ['reggaeton'], popularity: 0.8 }), t('x', { genres: ['techno'], popularity: 0.8 })], { preset: 'latino', minScore: 0.7 });
  assert.deepEqual(r.map((x) => x.track.id), ['l']);
  assert.ok(partyScore(t('r', { genres: ['disco'], year: 1984, popularity: 0.7 }), { preset: 'retro' }).score
    > partyScore(t('n', { genres: ['disco'], year: 2024, popularity: 0.7 }), { preset: 'retro' }).score);
});

test('duplicados por ISRC ficam só uma vez, preferindo a faixa completa', () => {
  const r = filterForParty([
    t('dz', { isrc: 'X1', genres: ['pop'], popularity: 0.9, isPreview: true, durationSec: 30 }),
    t('jm', { source: 'jamendo', isrc: 'X1', genres: ['pop'], popularity: 0.9 }),
  ], { allowPreviews: true });
  assert.deepEqual(r.map((x) => x.track.id), ['jm']);
});

test('energia: BPM de dança e andamento rápido sobem, calma desce', () => {
  assert.ok(estimateEnergy(t('a', { bpm: 128 })) > estimateEnergy(t('b', { bpm: 85 })));
  assert.ok(estimateEnergy(t('c', { speed: 'veryhigh' })) > estimateEnergy(t('d', { speed: 'low' })));
  assert.ok(estimateEnergy(t('e', { genres: ['ambient'] })) < 0.4);
});

test('curva "aquecer" sobe nas primeiras faixas e mantém-se alta', () => {
  assert.ok(energyTarget('aquecer', 0) < energyTarget('aquecer', 5));
  assert.ok(energyTarget('aquecer', 12) >= 0.85);
  assert.equal(energyTarget('sempre-alto', 0), energyTarget('sempre-alto', 30));
});

const pool = (): PartyTrack[] => Array.from({ length: 40 }, (_, i) =>
  t(String(i), { artist: `Art${i % 8}`, genres: ['pop', 'dance'], popularity: 0.5 + (i % 5) / 10, bpm: 95 + (i % 9) * 5 }));

test('fila: sem o mesmo artista nas 4 faixas seguintes e sem repetir ids excluídos', () => {
  const q = partyQueue({ candidates: pool(), history: [], limit: 20, excludeIds: ['0', '1'] });
  assert.equal(q.length, 20);
  assert.ok(!q.some((p) => p.trackId === '0' || p.trackId === '1'));
  const artist = (id: string) => `Art${Number(id) % 8}`;
  for (let i = 1; i < q.length; i++) {
    const prev = q.slice(Math.max(0, i - 4), i).map((p) => artist(p.trackId));
    assert.ok(!prev.includes(artist(q[i].trackId)), `artista repetido na posição ${i}`);
  }
});

test('fila: a energia média do fim é maior que a do início com "aquecer"', () => {
  const q = partyQueue({ candidates: pool(), history: [], limit: 16, options: { energyCurve: 'aquecer' } });
  const avg = (xs: typeof q) => xs.reduce((a, b) => a + b.energy, 0) / xs.length;
  assert.ok(avg(q.slice(-4)) > avg(q.slice(0, 4)), `${avg(q.slice(0, 4))} -> ${avg(q.slice(-4))}`);
});

test('fila usa o motor de recomendação para o gosto', () => {
  const cands = pool();
  const liked = '17';
  const rec = { recommend: (i: { candidates: PartyTrack[] }) =>
    [...i.candidates].sort((a, b) => (a.id === liked ? -1 : b.id === liked ? 1 : 0)).map((c, k) => ({ trackId: c.id, score: 1 - k / 100, reason: 'Porque ouviste X' })) };
  const withTaste = partyQueue({ candidates: cands, history: [], recommender: rec, limit: 8, options: { tasteWeight: 0.9, energyCurve: 'sempre-alto' } });
  assert.ok(withTaste.some((p) => p.trackId === liked));
});

test('recentlyPlayedIds só apanha as últimas horas', () => {
  const now = 10 * 3600_000;
  const ids = recentlyPlayedIds([{ trackId: 'a', at: now - 3600_000 }, { trackId: 'b', at: now - 5 * 3600_000 }], now);
  assert.deepEqual([...ids], ['a']);
});

test('gather junta fontes, marca tabelas e sobrevive a uma fonte em falha', async () => {
  const host = {
    fullLengthDeezer: false,
    jamendo: async () => { throw new Error('sem client id'); },
    deezerPlaylists: async (q: string) => [t('pl-' + q, { tags: [`playlist:${q}`] })],
    deezerChart: async () => [t('c1'), t('c2')],
  };
  const out = await gatherPartyCandidates(host, 'misto');
  assert.ok(out.find((x) => x.id === 'c1')?.fromChart);
  assert.equal(out.filter((x) => x.id.startsWith('pl-')).length, 3);
});

import { PartySession } from '../../../src/modes/festa/partySession';

test('sessão continua a encher a fila sem o componente e põe os pedidos à frente', async () => {
  const tracks = pool();
  const host = {
    fullLengthDeezer: true, history: [] as { trackId: string; at: number }[],
    jamendo: async () => [], deezerPlaylists: async () => [], deezerChart: async () => tracks,
  };
  const s = new PartySession<PartyTrack, { trackId: string; at: number }>();
  s.setHost(host);
  const first = await s.start('misto', {});
  assert.equal(first.length, 10);
  const req = t('pedido', { artist: 'Convidado' });
  s.request(req);
  const next = await s.refill(null);
  assert.equal(next[0].track.id, 'pedido');
  assert.equal(next.length, 6);
  const seen = new Set([...first, ...next].map((i) => i.track.id));
  assert.equal(seen.size, 16);
  // Mesmo depois de esgotar o catálogo, nunca devolve vazio.
  for (let k = 0; k < 10; k++) assert.ok((await s.refill(null)).length > 0, `lote ${k}`);
  s.stop();
  assert.deepEqual(await s.refill(null), []);
});
