// Decide se uma faixa serve para festa e estima a sua energia.
import { PRESETS } from './presets';
import type { PartyOptions, PartyTrack, PartyVerdict } from './types';

/** "Hip-Hop", "rap/hip hop", "R&B" → "hiphop", "rap", "rnb". */
export function norm(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/r&b/g, 'rnb').replace(/[^a-z0-9]+/g, '');
}

/** Nome da playlist de onde a faixa veio: campo fromPlaylist ou tag `playlist:<nome>` do host. */
export function playlistOf(t: PartyTrack): string | undefined {
  return t.fromPlaylist ?? t.tags.find((x) => x.startsWith('playlist:'))?.slice(9);
}

function tokens(t: PartyTrack): Set<string> {
  const out = new Set<string>();
  for (const raw of [...t.genres, ...t.tags]) {
    if (raw.startsWith('playlist:')) continue;
    for (const part of raw.split(/[\/,;]/)) {
      const n = norm(part);
      if (n) out.add(n);
    }
  }
  return out;
}

const PARTY_TAGS = ['dance', 'party', 'edm', 'house', 'electronic', 'disco', 'funk', 'pop', 'reggaeton', 'latin',
  'hiphop', 'rap', 'trap', 'rnb', 'kizomba', 'kuduro', 'afrobeats', 'afrohouse', 'eurodance', 'club', 'techno',
  'dancepop', 'electropop', 'salsa', 'cumbia', 'bachata', 'dembow', 'pimba', 'happy', 'energetic', 'upbeat', 'summer'];
const CALM_TAGS = ['ambient', 'classical', 'lofi', 'sleep', 'meditation', 'newage', 'piano', 'acoustic', 'chillout',
  'chill', 'relax', 'relaxing', 'calm', 'study', 'soundtrack', 'drone', 'fado', 'folk', 'sad', 'ballad', 'jazz', 'blues', 'opera'];
const HEAVY_TAGS = ['metal', 'deathmetal', 'blackmetal', 'grindcore', 'noise', 'hardcore', 'doom'];

const PARTY_PLAYLIST = /party|festa|hits|dance|club|summer|ver[aã]o|baile|top|reggaeton|kizomba|funk/i;
const CALM_PLAYLIST = /sleep|dormir|study|estudo|chill|relax|calm|lofi|piano|ambient|focus/i;
const BAD_TITLE = /\b(acoustic|ac[uú]stic[oa]|piano version|sleep|lullaby|interlude|intro|skit|outro)\b/i;
const GOOD_TITLE = /\b(remix|club mix|edit|radio edit|extended mix)\b/i;

const SPEED_ENERGY: Record<NonNullable<PartyTrack['speed']>, number> = { verylow: 0.1, low: 0.3, medium: 0.55, high: 0.8, veryhigh: 0.95 };

/** Energia 0..1 a partir de BPM, andamento Jamendo, tags e título. */
export function estimateEnergy(t: PartyTrack): number {
  const parts: number[] = [];
  if (t.bpm && t.bpm > 0) {
    // Meio-tempo: 65 BPM numa faixa de dança costuma ser 130 contado a metade.
    const b = t.bpm < 80 && tokens(t).has('dance') ? t.bpm * 2 : t.bpm;
    parts.push(b < 80 ? 0.2 : b < 100 ? 0.45 : b < 115 ? 0.65 : b <= 135 ? 0.9 : b <= 160 ? 0.8 : 0.6);
  }
  if (t.speed) parts.push(SPEED_ENERGY[t.speed]);
  const tk = tokens(t);
  if (['edm', 'techno', 'house', 'kuduro', 'trance', 'eurodance', 'drill', 'dembow'].some((x) => tk.has(x))) parts.push(0.9);
  else if (PARTY_TAGS.some((x) => tk.has(x))) parts.push(0.7);
  if (CALM_TAGS.some((x) => tk.has(x))) parts.push(0.2);
  if (!parts.length) parts.push(0.55);
  let e = parts.reduce((a, b) => a + b, 0) / parts.length;
  if (GOOD_TITLE.test(t.title)) e += 0.05;
  return Math.max(0, Math.min(1, e));
}

/** Pontuação 0..1 de "serve para festa", com motivos em PT-PT. */
export function partyScore(t: PartyTrack, opts: PartyOptions = {}): PartyVerdict {
  const reasons: string[] = [];
  const preset = PRESETS[opts.preset ?? 'misto'];
  const tk = tokens(t);
  const energy = estimateEnergy(t);
  let s = 0.35;
  let hardReject = false;

  // Popularidade é o sinal principal: "êxitos" de festa.
  if (t.popularity !== undefined) {
    s += 0.35 * t.popularity - 0.08;
    if (t.popularity >= 0.6) reasons.push('Êxito popular');
  }
  if (t.fromChart) { s += 0.12; reasons.push('Está nas tabelas'); }

  if (PARTY_TAGS.some((x) => tk.has(x))) { s += 0.15; reasons.push('Estilo de festa'); }
  if (CALM_TAGS.some((x) => tk.has(x))) { s -= 0.3; reasons.push('Demasiado calma'); }
  if (HEAVY_TAGS.some((x) => tk.has(x))) { s -= 0.3; reasons.push('Pesada demais para pista'); }

  const pl = playlistOf(t);
  if (pl) {
    if (PARTY_PLAYLIST.test(pl)) { s += 0.12; reasons.push(`Da playlist "${pl}"`); }
    if (CALM_PLAYLIST.test(pl)) s -= 0.25;
  }

  s += 0.3 * (energy - 0.5);
  if (energy >= 0.75) reasons.push('Muita energia');
  if (t.vocalInstrumental === 'vocal') s += 0.04;
  if (BAD_TITLE.test(t.title)) { s -= 0.2; reasons.push('Versão calma/intro'); }

  // Estilo escolhido (o Misto aceita tudo o que é de festa).
  if (preset.id !== 'misto') {
    const plNorm = pl ? norm(pl) : '';
    const inPreset = preset.tags.some((x) => tk.has(x) || (plNorm && plNorm.includes(x)))
      || (!!plNorm && preset.playlistQueries.some((q) => plNorm.includes(norm(q.split(' ')[0]))));
    if (inPreset) s += 0.12;
    else if (tk.size || pl) { s -= 0.2; reasons.push(`Não é ${preset.label}`); }
  }
  if (preset.years && t.year) {
    if (t.year < preset.years[0] || t.year > preset.years[1]) { s -= 0.3; reasons.push('Fora da época'); }
    else s += 0.1;
  }

  // Duração: intros curtas e faixas de 10 min quebram a pista.
  if (t.durationSec < 90 && !t.isPreview) { s -= 0.25; reasons.push('Muito curta'); }
  if (t.durationSec > 480) { s -= 0.25; reasons.push('Muito longa'); }

  if (t.isPreview && !opts.allowPreviews) { hardReject = true; reasons.push('Só há excerto de 30 s'); }
  if (t.explicit && opts.cleanOnly) { hardReject = true; reasons.push('Letra explícita'); }

  const score = Math.max(0, Math.min(1, s));
  return { trackId: t.id, score, energy, accepted: !hardReject && score >= (opts.minScore ?? 0.5), reasons };
}

/** Filtra e ordena por pontuação (melhores primeiro). Junta duplicados por ISRC, preferindo faixas completas. */
export function filterForParty<T extends PartyTrack>(tracks: T[], opts: PartyOptions = {}): { track: T; verdict: PartyVerdict }[] {
  const byKey = new Map<string, T>();
  for (const t of tracks) {
    const key = t.isrc ? `isrc:${t.isrc}` : `${norm(t.artist)}|${norm(t.title)}`;
    const prev = byKey.get(key);
    if (!prev || (prev.isPreview && !t.isPreview)) byKey.set(key, t);
  }
  return [...byKey.values()]
    .map((track) => ({ track, verdict: partyScore(track, opts) }))
    .filter((x) => x.verdict.accepted)
    .sort((a, b) => b.verdict.score - a.verdict.score);
}
