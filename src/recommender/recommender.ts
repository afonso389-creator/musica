import type { ListenEvent, Recommendation, RecommendInput, Recommender, RecommenderOptions, Track } from './types';
import { addScaled, canonicalTags, dot, l2normalize, labels, mass, norm, primaryArtist, topSharedKey, trackFeatures, type SparseVec } from './features';
import { buildSignals, compress, currentSession, type TrackSignal } from './signals';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

interface Scored {
  t: Track;
  f: SparseVec;
  score: number;
  ctxSim: number;
  direct: number;
  novel: boolean;
  discovery?: boolean;
}

function gaussian(rng: () => number): number {
  const u = Math.max(rng(), 1e-12);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

interface Profile {
  pos: SparseVec;
  neg: SparseVec;
  has: boolean;
  /** 1 = sem histórico nenhum, -> 0 à medida que o histórico cresce. */
  coldness: number;
}

function buildProfile(
  signals: Map<string, TrackSignal>,
  known: Map<string, Track>,
  prefs: RecommendInput['preferences'],
): Profile {
  const pos: SparseVec = new Map();
  const neg: SparseVec = new Map();
  let historyMass = 0;
  for (const [id, s] of signals) {
    const t = known.get(id);
    if (!t) continue;
    const a = compress(s.affinity);
    const f = trackFeatures(t);
    if (a > 0) {
      addScaled(pos, f, a);
      historyMass += a;
    } else if (a < 0) addScaled(neg, f, -a);
  }
  // Preferências do onboarding: pesam muito no início e vão desaparecendo.
  const pv: SparseVec = new Map();
  for (const g of prefs?.genres ?? []) {
    for (const c of canonicalTags(g)) {
      const k = 'tag:' + c;
      pv.set(k, 1);
      if (!labels.has(k)) labels.set(k, g);
    }
  }
  for (const a of prefs?.artists ?? []) {
    const k = 'artist:' + norm(a);
    pv.set(k, 1);
    if (!labels.has(k)) labels.set(k, a);
  }
  if (pv.size) addScaled(pos, l2normalize(pv), 2 / (1 + historyMass / 5));
  const coldness = 1 / (1 + historyMass / 3);
  return { pos: l2normalize(pos), neg: l2normalize(neg), has: mass(pos) > 0, coldness };
}

export function createRecommender(options: RecommenderOptions = {}): Recommender {
  const o = {
    halfLifeDays: 30,
    explorationRate: 0.15,
    relevanceWeight: 0.75,
    maxPerArtist: 2,
    noRepeatMinutes: 120,
    ...options,
  };
  // Faixas já vistas em chamadas anteriores: o histórico pode referir faixas que já não são candidatas.
  const known = new Map<string, Track>();

  function recommend(input: RecommendInput): Recommendation[] {
    const limit = Math.max(0, Math.floor(input.limit));
    if (!limit || !input.candidates?.length) return [];
    const now = input.now ?? Date.now();
    const rng = input.random ?? Math.random;
    const history: ListenEvent[] = input.history ?? [];
    for (const c of input.candidates) known.set(c.id, c);

    const seedIds = new Set(input.seedTrackIds ?? []);
    const seeds = [...seedIds].map((id) => known.get(id)).filter((t): t is Track => !!t);
    const mode = input.mode ?? (seedIds.size ? 'autoplay' : 'forYou');
    const autoplay = mode === 'autoplay';

    const signals = buildSignals(history, now, o.halfLifeDays, (id) => known.get(id), input.modeContext ?? input.activity ?? (input.studyMode ? 'study' : undefined));
    const session = currentSession(history, now);
    const profile = buildProfile(signals, known, input.preferences);

    // Contexto de curto prazo: faixa(s) semente + o que acabou de ser ouvido até ao fim.
    const ctx: SparseVec = new Map();
    seeds.forEach((t, i) => addScaled(ctx, trackFeatures(t), i === 0 ? 1 : 0.5));
    session.completedIds
      .slice(-5)
      .reverse()
      .forEach((id, k) => {
        const t = known.get(id);
        if (t) addScaled(ctx, trackFeatures(t), 0.4 * Math.pow(0.7, k));
      });
    l2normalize(ctx);
    const hasCtx = ctx.size > 0;

    const skipped = session.skippedIds
      .slice(-5)
      .map((id) => known.get(id))
      .filter((t): t is Track => !!t)
      .map(trackFeatures);

    const lastTrack = seeds[0] ?? known.get(session.playedIds[session.playedIds.length - 1] ?? '');
    const recentArtists = new Map<string, number>();
    for (const id of session.playedIds.slice(-6)) {
      const t = known.get(id);
      if (t) recentArtists.set(primaryArtist(t), (recentArtists.get(primaryArtist(t)) ?? 0) + 1);
    }

    // Muitos skips seguidos => explora menos e joga pelo seguro.
    const explore = o.explorationRate * (1 - 0.7 * session.recentSkipRate);
    const noRepeatMs = (autoplay ? o.noRepeatMinutes : 30) * 60_000;

    // A mesma música pode vir de várias fontes: fica só uma (preferindo a faixa completa).
    const songKey = (t: Track) => (t.isrc ? 'isrc:' + t.isrc.toUpperCase() : 'song:' + primaryArtist(t) + '|' + norm(t.title));
    const bestBySong = new Map<string, Track>();
    for (const c of input.candidates) {
      const k = songKey(c);
      const cur = bestBySong.get(k);
      if (!cur || (cur.isPreview && !c.isPreview)) bestBySong.set(k, c);
    }
    const heardSongs = new Set<string>();
    for (const t of seeds) heardSongs.add(songKey(t));
    const seen = new Set<string>();
    const scored: Scored[] = [];
    for (const c of input.candidates) {
      if (seen.has(c.id) || seedIds.has(c.id) || bestBySong.get(songKey(c)) !== c || heardSongs.has(songKey(c))) continue;
      seen.add(c.id);
      const s = signals.get(c.id);
      if (s?.disliked) continue;
      const sinceLast = s?.lastPlayedAt ? now - s.lastPlayedAt : Infinity;
      if (sinceLast < noRepeatMs) continue;

      const f = trackFeatures(c);
      const content = profile.has ? dot(f, profile.pos) - 0.6 * dot(f, profile.neg) : 0;
      const direct = s ? Math.tanh(s.affinity / 2) : 0;
      const novel = !s || s.completes + s.skips === 0;
      const pop = c.popularity ?? 0.3;
      let sessNeg = 0;
      for (const v of skipped) sessNeg = Math.max(sessNeg, dot(f, v));
      let ctxSim = 0;
      let score: number;

      if (autoplay) {
        ctxSim = hasCtx ? dot(f, ctx) : 0;
        const recency = Math.exp(-sinceLast / (6 * HOUR));
        score = 0.45 * ctxSim + 0.3 * content + 0.2 * direct - 0.5 * recency - 0.5 * sessNeg;
        if (lastTrack) {
          if (primaryArtist(c) === primaryArtist(lastTrack)) score -= 0.12;
          if (lastTrack.bpm && c.bpm) score -= 0.1 * Math.min(1, Math.abs(lastTrack.bpm - c.bpm) / 40);
        }
        // Previews de 30 s quebram a imersão no autoplay: ligeira preferência por faixas completas.
        if (c.isPreview) score -= 0.05;
        const n = recentArtists.get(primaryArtist(c)) ?? 0;
        if (n >= 2) score -= 0.1 * n;
      } else {
        const recency = Math.exp(-sinceLast / (2 * DAY));
        score = 0.6 * content + 0.35 * direct - 0.4 * recency - 0.3 * sessNeg;
      }
      score += (0.05 + 0.35 * profile.coldness) * pop;
      score += explore * (novel ? 1 : 0.3) * 0.5 * gaussian(rng);
      scored.push({ t: c, f, score, ctxSim, direct, novel });
    }
    if (!scored.length) return [];
    scored.sort((a, b) => b.score - a.score);

    // Lugares reservados para descobertas na lista "Para ti".
    const nDisc = !autoplay && limit >= 4 && explore > 0 ? Math.max(1, Math.round(limit * explore)) : 0;
    const nMain = Math.min(limit - nDisc, scored.length);

    // Re-ordenação MMR: relevância vs diversidade, com limite por artista.
    const pool = scored.slice(0, Math.max(limit * 5, 50));
    const cap = autoplay ? (limit <= 10 ? 1 : o.maxPerArtist) : o.maxPerArtist;
    const lambda = o.relevanceWeight;
    const picked: Scored[] = [];
    const perArtist = new Map<string, number>();
    // No autoplay, o artista que está a tocar conta como já usado (evita o mesmo artista seguido).
    if (autoplay && lastTrack) perArtist.set(primaryArtist(lastTrack), cap);
    for (let relax = 0; relax < 2 && picked.length < nMain; relax++) {
      while (picked.length < nMain) {
        let best = -1;
        let bestVal = -Infinity;
        for (let i = 0; i < pool.length; i++) {
          const c = pool[i];
          if (relax === 0 && (perArtist.get(primaryArtist(c.t)) ?? 0) >= cap) continue;
          let maxSim = 0;
          for (const p of picked) maxSim = Math.max(maxSim, dot(c.f, p.f));
          const val = lambda * c.score - (1 - lambda) * maxSim;
          if (val > bestVal) {
            bestVal = val;
            best = i;
          }
        }
        if (best < 0) break;
        const [c] = pool.splice(best, 1);
        picked.push(c);
        const a = primaryArtist(c.t);
        perArtist.set(a, (perArtist.get(a) ?? 0) + 1);
      }
    }

    // Descobertas: faixas nunca ouvidas, que não se parecem com o que rejeitas,
    // fora do topo habitual. Escolha aleatória ponderada pela popularidade.
    if (nDisc) {
      const used = new Set(picked.map((p) => p.t.id));
      const cands = scored.filter(
        (s) => !used.has(s.t.id) && s.novel && (!profile.neg.size || dot(s.f, profile.neg) < 0.3) && dot(s.f, profile.pos) < 0.5,
      );
      const disc: Scored[] = [];
      while (disc.length < nDisc && cands.length) {
        let total = 0;
        const w = cands.map((s) => {
          const x = 0.2 + (s.t.popularity ?? 0.3) + 0.5 * Math.max(0, dot(s.f, profile.pos));
          total += x;
          return x;
        });
        let r = rng() * total;
        let i = 0;
        while (i < w.length - 1 && r >= w[i]) r -= w[i++];
        const [d] = cands.splice(i, 1);
        if (perArtist.has(primaryArtist(d.t)) && cands.length > nDisc) continue;
        d.discovery = true;
        disc.push(d);
      }
      // Espalha as descobertas pela lista (nunca na 1.ª posição).
      const step = Math.max(2, Math.floor((picked.length + disc.length) / (disc.length + 1)));
      disc.forEach((d, k) => picked.splice(Math.min(picked.length, step * (k + 1) - 1 + k), 0, d));
      // Se faltarem faixas (poucas descobertas possíveis), completa com as melhores restantes.
      const ids = new Set(picked.map((p) => p.t.id));
      for (const s of scored) {
        if (picked.length >= limit) break;
        if (!ids.has(s.t.id)) picked.push(s);
      }
    }

    const reason = (c: Scored): string => {
      if (c.discovery) return 'Uma descoberta fora do habitual';
      const s = signals.get(c.t.id);
      if (s?.liked) return 'Uma das tuas favoritas';
      if (autoplay && seeds[0] && c.ctxSim > 0.25) {
        const k = topSharedKey(c.f, trackFeatures(seeds[0]), ['artist:']);
        if (k) return `Mais de ${labels.get(k) ?? c.t.artist}`;
        return `Porque ouviste «${seeds[0].title}»`;
      }
      if (s && s.completes >= 3 && c.direct > 0.4) return 'Ouves esta muitas vezes';
      if (s && c.direct > 0.3) return 'Já ouviste e gostaste';
      if (profile.has) {
        const k = topSharedKey(c.f, profile.pos, ['tag:', 'artist:', 'decade:']);
        if (k) {
          const l = labels.get(k) ?? k.split(':')[1];
          if (k.startsWith('artist:')) return `Porque ouves ${l}`;
          if (k.startsWith('decade:')) return `Porque gostas de música dos ${l}`;
          return `Porque gostas de ${l}`;
        }
      }
      if (profile.coldness > 0.8 && (c.t.popularity ?? 0) > 0.6) return 'Popular agora';
      return 'Para descobrires algo novo';
    };

    return picked.slice(0, limit).map((c) => ({
      trackId: c.t.id,
      score: Math.round(c.score * 1000) / 1000,
      reason: reason(c),
    }));
  }

  return { recommend };
}

/**
 * Tags para pedir mais faixas à Jamendo (parâmetro `tags`/`fuzzytags`):
 * as tags de que o utilizador mais gosta + algumas "vizinhas" que aparecem junto delas
 * no catálogo mas que ele ainda não ouviu (exploração).
 */
export function jamendoTagsToExplore(
  history: ListenEvent[],
  tracks: Track[],
  opts: { now?: number; limit?: number; halfLifeDays?: number; preferences?: RecommendInput['preferences'] } = {},
): string[] {
  const limit = opts.limit ?? 6;
  const known = new Map(tracks.map((t) => [t.id, t]));
  const signals = buildSignals(history, opts.now ?? Date.now(), opts.halfLifeDays ?? 30, (id) => known.get(id));
  const { pos } = buildProfile(signals, known, opts.preferences);
  const liked = [...pos]
    .filter(([k, w]) => k.startsWith('tag:') && w > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k.slice(4));
  if (!liked.length) return ['pop', 'rock', 'electronic', 'hiphop', 'jazz', 'lounge'].slice(0, limit);
  const top = liked.slice(0, Math.max(1, limit - 2));
  const topSet = new Set(liked);
  const co = new Map<string, number>();
  for (const t of tracks) {
    const keys = [...trackFeatures(t).keys()].filter((k) => k.startsWith('tag:')).map((k) => k.slice(4));
    if (!keys.some((k) => top.includes(k))) continue;
    for (const k of keys) if (!topSet.has(k)) co.set(k, (co.get(k) ?? 0) + 1);
  }
  const adjacent = [...co].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  return [...top, ...adjacent].slice(0, limit);
}
