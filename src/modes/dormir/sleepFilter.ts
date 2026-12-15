// Diz se uma faixa serve para adormecer. Pura e determinística.
// Mais exigente que o estudo: o que conta é ser lento, suave e sem surpresas.
import { PRESETS } from './presets';
import type { SleepOptions, SleepTrack, SleepVerdict } from './types';

export function norm(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Variantes -> chave única.
const ALIASES: Record<string, string> = {
  'new age': 'newage', 'chill out': 'chillout', chill: 'chillout', 'lo fi': 'lofi', 'lofi hip hop': 'lofi',
  classica: 'classical', 'musica classica': 'classical', 'neo classical': 'neoclassical', 'modern classical': 'neoclassical',
  'field recordings': 'field recording', fieldrecording: 'field recording', 'nature sounds': 'nature', natureza: 'nature',
  chuva: 'rain', 'rain sounds': 'rain', mar: 'ocean', sea: 'ocean', ondas: 'waves', floresta: 'forest',
  sono: 'sleep', dormir: 'sleep', sleeping: 'sleep', 'deep sleep': 'sleep', relax: 'relaxing', relaxation: 'relaxing',
  relaxante: 'relaxing', 'canção de embalar': 'lullaby', 'cancao de embalar': 'lullaby', lullabies: 'lullaby',
  'white noise': 'noise', 'pink noise': 'noise', 'brown noise': 'noise', 'solo piano': 'piano',
  'hip hop': 'hiphop', rap: 'hiphop', 'drum and bass': 'dnb', 'drum & bass': 'dnb', 'heavy metal': 'metal', 'hard rock': 'rock',
  'film score': 'soundtrack', score: 'soundtrack',
};
const canon = (t: string) => { const n = norm(t); return ALIASES[n] ?? n; };

// Positivos = ajudam a adormecer; negativos = acordam.
const TAG_WEIGHTS: Record<string, number> = {
  sleep: 0.45, lullaby: 0.4, ambient: 0.35, drone: 0.35, soundscape: 0.3, atmospheric: 0.25, meditation: 0.35,
  newage: 0.3, relaxing: 0.3, calm: 0.3, peaceful: 0.3, piano: 0.3, nature: 0.3, rain: 0.35, ocean: 0.3, waves: 0.3,
  forest: 0.2, water: 0.2, 'field recording': 0.2, noise: 0.2, space: 0.15, minimal: 0.15, neoclassical: 0.25,
  classical: 0.15, strings: 0.15, harp: 0.25, chamber: 0.1, acoustic: 0.1, guitar: 0.05, chillout: 0.1, downtempo: 0.05,
  // acordam
  metal: -0.8, hardcore: -0.8, punk: -0.7, hiphop: -0.5, trap: -0.8, dubstep: -0.8, dnb: -0.7, hardstyle: -0.9,
  techno: -0.6, edm: -0.7, house: -0.5, dance: -0.6, party: -0.7, workout: -0.7, gym: -0.7, reggaeton: -0.8,
  kizomba: -0.6, funk: -0.5, rock: -0.5, pop: -0.35, 'k pop': -0.6, rnb: -0.3, grunge: -0.6, screamo: -1,
  club: -0.6, karaoke: -0.7, comedy: -1, podcast: -1, epic: -0.4, trailer: -0.5, orchestral: -0.1, symphonic: -0.15,
  jazz: -0.05, lofi: 0, soundtrack: 0,
};

const USUALLY_INSTRUMENTAL = new Set(['ambient', 'drone', 'soundscape', 'meditation', 'newage', 'piano', 'nature', 'rain',
  'ocean', 'waves', 'forest', 'field recording', 'noise', 'classical', 'neoclassical', 'strings', 'harp']);

const VOCAL_TITLE = /\b(feat\.?|ft\.?|featuring|vocal mix|lyric|lyrics|karaoke|remix|radio edit|club mix)\b/i;
const CALM_TITLE = /\b(sleep|dormir|lullaby|berceuse|nocturne|night|noite|dream|sonho|rain|chuva|ocean|waves|calm|adagio|largo|lento|gymnop[eé]die|reverie|rêverie|moonlight|lua|drift|slumber|quiet)\b/i;
const LOUD_TITLE = /\b(remix|club mix|bass boosted|hype|party|workout|epic)\b/i;

const SPEED_SCORE: Record<NonNullable<SleepTrack['speed']>, number> = {
  verylow: 0.25, low: 0.15, medium: -0.1, high: -0.4, veryhigh: -0.6,
};

function tagSet(t: SleepTrack): Set<string> {
  const out = new Set<string>();
  const add = (raw: string) => {
    for (const piece of raw.split(/\s*[\/,;|]\s*/)) {
      const c = canon(piece);
      if (c) out.add(c);
    }
  };
  t.genres.forEach(add);
  const playlists: string[] = t.fromPlaylist ? [t.fromPlaylist] : [];
  for (const tag of t.tags) {
    // O host marca faixas de playlists Deezer com a tag `playlist:<nome>`.
    if (/^playlist:/i.test(tag)) playlists.push(tag.slice(9)); else add(tag);
  }
  for (const name of playlists) {
    const p = norm(name);
    for (const key of Object.keys(TAG_WEIGHTS)) if (TAG_WEIGHTS[key] > 0 && new RegExp(`\\b${key}\\b`).test(p)) out.add(key);
    for (const [alias, key] of Object.entries(ALIASES)) if (new RegExp(`\\b${alias}\\b`).test(p) && (TAG_WEIGHTS[key] ?? 0) > 0) out.add(key);
  }
  return out;
}

export function sleepScore(t: SleepTrack, opts: SleepOptions = {}): SleepVerdict {
  const minScore = opts.minScore ?? 0.55;
  const preset = PRESETS[opts.preset ?? 'misto'];
  const reasons: string[] = [];
  const tags = tagSet(t);
  let score = 0.45;
  let hardReject = false;

  // 1) Géneros e tags: positivos com rendimento decrescente; negativos contam todos.
  const pos: number[] = [];
  let neg = 0;
  for (const tag of tags) {
    const w = TAG_WEIGHTS[tag];
    if (w === undefined) continue;
    if (w > 0) pos.push(w); else neg += w;
  }
  pos.sort((a, b) => b - a);
  const posSum = pos.reduce((s, w, i) => s + w * Math.pow(0.5, i), 0);
  score += Math.min(posSum, 0.5) * 0.8 + neg * 0.7;
  if (pos.length) reasons.push('Estilo calmo');
  if (neg <= -0.5) { reasons.push('Estilo agitado'); if (neg <= -0.7) hardReject = true; }

  // 2) Voz. Canções de embalar com voz suave só com allowVocals.
  const usuallyInstrumental = [...tags].some((x) => USUALLY_INSTRUMENTAL.has(x));
  if (t.vocalInstrumental === 'instrumental') {
    score += 0.15; reasons.push('Instrumental');
  } else if (t.vocalInstrumental === 'vocal') {
    if (opts.allowVocals) score -= 0.1;
    else { hardReject = true; reasons.push('Tem voz'); }
  } else if (VOCAL_TITLE.test(t.title) && !usuallyInstrumental) {
    score -= 0.25; reasons.push('Provavelmente tem voz');
  } else if (!usuallyInstrumental && !opts.allowVocals) {
    score -= 0.1;
  }
  if (t.explicit) { hardReject = true; reasons.push('Letra explícita'); }

  // 3) Título.
  if (CALM_TITLE.test(t.title)) { score += 0.1; reasons.push('Título calmo'); }
  if (LOUD_TITLE.test(t.title)) score -= 0.25;

  // 4) Andamento: o que mais pesa para dormir.
  if (t.speed) {
    score += SPEED_SCORE[t.speed];
    if (t.speed === 'verylow' || t.speed === 'low') reasons.push('Ritmo lento');
    if (t.speed === 'high' || t.speed === 'veryhigh') { hardReject = true; reasons.push('Ritmo rápido'); }
  }
  if (t.bpm) {
    if (t.bpm <= 80) { score += 0.1; reasons.push('Ritmo lento'); }
    else if (t.bpm > 110) { score -= Math.min(0.4, (t.bpm - 110) / 80); reasons.push('Ritmo rápido'); }
  }

  // 5) Duração: faixas longas são boas (menos transições). Muito curtas acordam.
  if (t.isPreview && !opts.allowPreviews) { hardReject = true; reasons.push('Só pré-visualização de 30 s'); }
  if (!t.isPreview && t.durationSec > 0 && t.durationSec < 90) score -= 0.1;
  if (t.durationSec >= 300) score += 0.05;

  // 6) Estilo escolhido.
  if (preset.tags.length) {
    if (preset.tags.some((p) => tags.has(canon(p)))) { score += 0.1; reasons.push(`Encaixa em ${preset.label}`); }
    else score -= 0.25;
  }

  score = Math.max(0, Math.min(1, score));
  return { trackId: t.id, score, accepted: !hardReject && score >= minScore, reasons: [...new Set(reasons)] };
}

export function filterForSleep<T extends SleepTrack>(tracks: T[], opts: SleepOptions = {}): Array<{ track: T; verdict: SleepVerdict }> {
  return tracks
    .map((track) => ({ track, verdict: sleepScore(track, opts) }))
    .filter((x) => x.verdict.accepted)
    .sort((a, b) => b.verdict.score - a.verdict.score);
}
