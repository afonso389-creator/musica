// Avalia faixas para conduzir: animadas (energia) e conhecidas (familiaridade). Puro e determinístico.
import { PRESETS } from './presets';
import type { DriveListenEvent, DriveOptions, DriveTrack, DriveVerdict } from './types';

export function norm(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ALIASES: Record<string, string> = {
  'hip hop': 'hiphop', rap: 'hiphop', 'rap/hip hop': 'hiphop', electronica: 'electronic', eletronica: 'electronic', electro: 'electronic',
  'drum and bass': 'dnb', 'drum n bass': 'dnb', 'drum & bass': 'dnb', 'heavy metal': 'metal', 'hard rock': 'rock',
  'lo fi': 'lofi', 'chill out': 'chillout', chill: 'chillout', 'new age': 'newage', classica: 'classical',
  'k pop': 'kpop', 'r&b': 'rnb', 'r and b': 'rnb', 'synth pop': 'synthpop', 'road trip': 'roadtrip', '1980s': '80s', '1990s': '90s', '1970s': '70s',
  'musica portuguesa': 'portuguese', portugues: 'portuguese', 'pop portugues': 'portuguese', portugal: 'portuguese',
};
export const canon = (t: string) => { const n = norm(t); return ALIASES[n] ?? n; };

// Positivos = animado e bom para a estrada; negativos = adormece ou não encaixa.
const TAG_WEIGHTS: Record<string, number> = {
  pop: 0.25, rock: 0.25, dance: 0.3, electronic: 0.2, house: 0.25, edm: 0.25, funk: 0.3, disco: 0.3, synthwave: 0.3,
  synthpop: 0.25, electropop: 0.25, 'indie rock': 0.2, 'pop rock': 0.25, 'classic rock': 0.25, indie: 0.1, punk: 0.15,
  hiphop: 0.15, reggaeton: 0.2, latin: 0.2, kizomba: 0.1, kpop: 0.2, soul: 0.1, rnb: 0.05, country: 0.1, ska: 0.2,
  '80s': 0.15, '90s': 0.15, '70s': 0.1, retro: 0.1, groove: 0.2, upbeat: 0.35, energetic: 0.35, happy: 0.25, party: 0.25,
  summer: 0.25, roadtrip: 0.4, driving: 0.4, drive: 0.3, motivational: 0.2, uplifting: 0.25, catchy: 0.2, fun: 0.2,
  // não encaixam
  ambient: -0.5, sleep: -0.8, meditation: -0.7, relaxing: -0.4, calm: -0.4, peaceful: -0.4, lofi: -0.3, newage: -0.5,
  classical: -0.35, 'solo piano': -0.4, piano: -0.2, drone: -0.6, sad: -0.35, melancholic: -0.35, dark: -0.15,
  lullaby: -0.8, chillout: -0.2, downtempo: -0.3, soundscape: -0.5, nature: -0.4, study: -0.4, focus: -0.3,
  ballad: -0.2, acoustic: -0.1, fado: -0.15, podcast: -1, comedy: -1, spoken: -0.8, audiobook: -1, asmr: -1,
};

const SPEED_SCORE: Record<NonNullable<DriveTrack['speed']>, number> = {
  verylow: -0.35, low: -0.2, medium: 0.05, high: 0.2, veryhigh: 0.15,
};

const SLOW_TITLE = /\b(lullaby|sleep|meditation|ambient|nocturne|adagio|largo|interlude|intro|outro|skit|acoustic version|piano version)\b/i;
const UPBEAT_TITLE = /\b(remix|radio edit|club mix|extended mix|dance)\b/i;

function tagSet(t: DriveTrack): Set<string> {
  const out = new Set<string>();
  const add = (raw: string) => {
    // tags do host podem vir como "playlist:<nome>"
    const s = raw.startsWith('playlist:') ? raw.slice(9) : raw;
    for (const piece of s.split(/\s*[\/,;|]\s*/)) {
      const c = canon(piece);
      if (!c) continue;
      out.add(c);
      // palavras soltas de nomes de playlist ("Road Trip Hits") também contam
      if (raw.startsWith('playlist:')) {
        for (const w of Object.keys(TAG_WEIGHTS)) if (` ${c} `.includes(` ${w} `)) out.add(w);
        for (const [alias, key] of Object.entries(ALIASES)) if (` ${c} `.includes(` ${alias} `)) out.add(key);
        for (const w of c.split(' ')) out.add(canon(w));
      }
    }
  };
  t.genres.forEach(add);
  t.tags.forEach(add);
  return out;
}

// ---------- Familiaridade ----------

export interface FamiliarityIndex {
  track: Map<string, number>;
  artist: Map<string, number>;
  disliked: Set<string>;
  /** faixas saltadas várias vezes sem nunca as ouvir até ao fim */
  oftenSkipped: Set<string>;
}

const HALF_LIFE_DAYS = 90; // gosto "de sempre" decai devagar: a música conhecida é a que ouviste há meses também

/**
 * Índice de familiaridade a partir do histórico. artistOf liga trackId → artista
 * (o histórico só tem ids; passa o catálogo da app).
 */
export function buildFamiliarity(history: DriveListenEvent[], artistOf: (trackId: string) => string | undefined, now = Date.now()): FamiliarityIndex {
  const track = new Map<string, number>();
  const artist = new Map<string, number>();
  const disliked = new Set<string>();
  const skips = new Map<string, number>();
  const completes = new Map<string, number>();
  const liked = new Set<string>();
  const sorted = [...history].sort((a, b) => a.at - b.at);
  for (const e of sorted) {
    const age = Math.max(0, now - e.at) / 86_400_000;
    const w = Math.pow(0.5, age / HALF_LIFE_DAYS);
    let v = 0;
    switch (e.type) {
      case 'complete': v = 1; completes.set(e.trackId, (completes.get(e.trackId) ?? 0) + 1); break;
      case 'play': v = 0.3; break;
      case 'like': v = 2; liked.add(e.trackId); disliked.delete(e.trackId); break;
      case 'unlike': liked.delete(e.trackId); break;
      case 'dislike': disliked.add(e.trackId); liked.delete(e.trackId); break;
      case 'skip': skips.set(e.trackId, (skips.get(e.trackId) ?? 0) + 1); break;
    }
    if (v) {
      track.set(e.trackId, (track.get(e.trackId) ?? 0) + v * w);
      const a = artistOf(e.trackId);
      if (a) artist.set(norm(a), (artist.get(norm(a)) ?? 0) + v * w);
    }
  }
  for (const id of liked) track.set(id, Math.max(track.get(id) ?? 0, 3));
  const oftenSkipped = new Set<string>();
  for (const [id, n] of skips) if (n >= 2 && !completes.get(id) && !liked.has(id)) oftenSkipped.add(id);
  return { track, artist, disliked, oftenSkipped };
}

/** 0..1: quanto a faixa é conhecida. Junta o teu histórico, a tua biblioteca e popularidade geral. */
export function familiarity(t: DriveTrack, idx?: FamiliarityIndex): number {
  const own = idx ? 1 - Math.exp(-(idx.track.get(t.id) ?? 0) / 1.5) : 0;
  const art = idx ? 0.7 * (1 - Math.exp(-(primaryArtists(t.artist).reduce((m, a) => Math.max(m, idx.artist.get(a) ?? 0), 0)) / 3)) : 0;
  const lib = t.inUserLibrary ? 0.85 : 0;
  const pop = Math.min(1, Math.max(0, t.popularity ?? 0)) * 0.65 + (t.fromChart ? 0.2 : 0);
  return Math.min(1, Math.max(own, art, lib, Math.min(0.75, pop)));
}

function primaryArtists(a: string): string[] {
  return a.split(/\s*(?:,|&| feat\.? | ft\.? | x | e | and )\s*/i).map(norm).filter(Boolean);
}

// ---------- Veredicto ----------

/**
 * Avalia uma faixa para conduzir. energy parte de 0.5 e sobe/desce com tags, andamento, duração e estilo.
 * Rejeita sempre: "Não gosto", previews (a menos que allowPreviews), explícitas em modo família,
 * e (com onlyFamiliar) faixas desconhecidas.
 */
export function driveScore(t: DriveTrack, opts: DriveOptions = {}, idx?: FamiliarityIndex): DriveVerdict {
  const minScore = opts.minScore ?? 0.5;
  const preset = PRESETS[opts.preset ?? 'misto'];
  const reasons: string[] = [];
  const tags = tagSet(t);
  let e = 0.5;
  let reject = false;

  // 1) Estilo.
  const pos: number[] = [];
  let neg = 0;
  for (const tag of tags) {
    const w = TAG_WEIGHTS[tag];
    if (w === undefined) continue;
    if (w > 0) pos.push(w); else neg += w;
  }
  pos.sort((a, b) => b - a);
  const posSum = pos.reduce((s, w, i) => s + w * Math.pow(0.5, i), 0);
  e += Math.min(posSum, 0.45) * 0.7 + Math.max(neg, -1) * 0.6;
  if (posSum >= 0.25) reasons.push('Animada');
  if (neg <= -0.3) reasons.push('Calma demais');

  // 2) Andamento.
  if (t.speed) e += SPEED_SCORE[t.speed];
  if (t.bpm) {
    if (t.bpm >= 100 && t.bpm <= 145) e += 0.15;
    else if (t.bpm < 80) { e -= 0.2; reasons.push('Ritmo lento'); }
    else if (t.bpm > 175) e -= 0.05;
  }
  if (SLOW_TITLE.test(t.title)) e -= 0.2;
  else if (UPBEAT_TITLE.test(t.title)) e += 0.05;
  // Cantar ao volante: voz é bom.
  if (t.vocalInstrumental === 'vocal') e += 0.05;
  else if (t.vocalInstrumental === 'instrumental') e -= 0.05;

  // 3) Duração e previews.
  if (t.isPreview && !opts.allowPreviews) { reject = true; reasons.push('Só pré-visualização de 30 s'); }
  if (!t.isPreview && t.durationSec > 0 && t.durationSec < 90) e -= 0.15;
  if (t.durationSec > 480) e -= 0.15; // 8 min+: mixes longos

  // 4) Estilo escolhido.
  if (preset.tags.length) {
    const match = preset.tags.some((p) => tags.has(canon(p)));
    const yearOk = preset.yearRange && t.year ? t.year >= preset.yearRange[0] && t.year <= preset.yearRange[1] : false;
    if (match || yearOk) { e += 0.1; reasons.push(`Encaixa em ${preset.label}`); }
    else e -= 0.4;
  }

  // 5) Filtros duros.
  if (t.explicit && opts.familyFriendly) { reject = true; reasons.push('Letra explícita'); }
  if (idx?.disliked.has(t.id)) { reject = true; reasons.push('Marcaste "Não gosto"'); }
  if (idx?.oftenSkipped.has(t.id)) { e -= 0.3; reasons.push('Costumas saltar'); }

  const fam = familiarity(t, idx);
  if (fam >= 0.5) reasons.push('Conheces bem');
  if (opts.onlyFamiliar && fam < 0.4) { reject = true; reasons.push('Desconhecida'); }

  const energy = Math.max(0, Math.min(1, e));
  return { trackId: t.id, energy, familiarity: fam, accepted: !reject && energy >= minScore, reasons };
}

/** Filtra e ordena (melhor primeiro: 60% energia + 40% familiaridade). */
export function filterForDriving<T extends DriveTrack>(tracks: T[], opts: DriveOptions = {}, idx?: FamiliarityIndex) {
  return tracks
    .map((track) => ({ track, verdict: driveScore(track, opts, idx) }))
    .filter((x) => x.verdict.accepted)
    .sort((a, b) => (0.6 * b.verdict.energy + 0.4 * b.verdict.familiarity) - (0.6 * a.verdict.energy + 0.4 * a.verdict.familiarity));
}
