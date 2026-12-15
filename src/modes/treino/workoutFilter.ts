import { PRESETS } from './presets';
import type { WorkoutOptions, WorkoutTrack, WorkoutVerdict } from './types';

export function norm(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Variantes -> chave única (as fontes escrevem o mesmo género de muitas formas).
const ALIASES: Record<string, string> = {
  'hip hop': 'hiphop', rap: 'hiphop', 'rap/hip hop': 'hiphop', 'drum and bass': 'dnb', 'drum n bass': 'dnb',
  'drum & bass': 'dnb', drumnbass: 'dnb', 'heavy metal': 'metal', 'nu metal': 'metal', 'hard rock': 'rock',
  'alternative rock': 'rock', 'punk rock': 'punk', 'pop punk': 'punk', 'electronica': 'electronic', electro: 'electronic',
  dance: 'dance', 'electronic dance music': 'edm', 'big room': 'edm', 'progressive house': 'house', 'deep house': 'house',
  'tech house': 'house', 'hard techno': 'techno', 'drift phonk': 'phonk', 'gym phonk': 'phonk', fitness: 'workout',
  treino: 'workout', ginasio: 'gym', 'work out': 'workout', corrida: 'running', correr: 'running', run: 'running',
  'lo fi': 'lofi', 'lofi hip hop': 'lofi', 'chill out': 'chillout', chill: 'chillout', 'new age': 'newage',
  classica: 'classical', 'musica classica': 'classical', 'neo classical': 'neoclassical', 'bossa nova': 'bossanova',
  'r&b': 'rnb', 'k pop': 'kpop', 'dance pop': 'pop', 'synth pop': 'pop', 'latin pop': 'reggaeton', energico: 'energetic',
  energia: 'energetic', 'high energy': 'energetic', motivacao: 'motivation', motivational: 'motivation',
};

const canon = (t: string) => { const n = norm(t); return ALIASES[n] ?? n; };

// Energia por tag: positivos = puxam pelo treino; negativos = acalmam.
const TAG_ENERGY: Record<string, number> = {
  workout: 0.45, gym: 0.45, running: 0.4, cardio: 0.4, hiit: 0.45, motivation: 0.3, energetic: 0.4, power: 0.25,
  edm: 0.35, electronic: 0.2, house: 0.25, techno: 0.3, trance: 0.3, dnb: 0.4, dubstep: 0.35, hardstyle: 0.45,
  phonk: 0.4, trap: 0.3, hiphop: 0.2, metal: 0.35, rock: 0.25, punk: 0.35, hardcore: 0.35, dance: 0.3, pop: 0.1,
  funk: 0.15, disco: 0.2, reggaeton: 0.25, afrobeat: 0.15, kpop: 0.2, indie: 0.05, party: 0.3, club: 0.3, upbeat: 0.3,
  breakbeat: 0.3, electropop: 0.2, grime: 0.25, drill: 0.25, uplifting: 0.2, epic: 0.15,
  // acalmam
  ambient: -0.5, lofi: -0.4, chillout: -0.35, chillhop: -0.4, sleep: -0.7, meditation: -0.6, relaxing: -0.5,
  calm: -0.45, peaceful: -0.45, piano: -0.35, 'solo piano': -0.45, classical: -0.3, neoclassical: -0.35,
  newage: -0.45, acoustic: -0.2, folk: -0.2, ballad: -0.4, jazz: -0.2, 'smooth jazz': -0.35, bossanova: -0.25,
  downtempo: -0.35, drone: -0.5, soundscape: -0.45, study: -0.4, focus: -0.3, lullaby: -0.7, sad: -0.3,
  romantic: -0.2, soundtrack: -0.05, podcast: -1, comedy: -1, spoken: -0.8,
};

const SPEED_ENERGY: Record<NonNullable<WorkoutTrack['speed']>, number> = {
  verylow: -0.3, low: -0.15, medium: 0, high: 0.12, veryhigh: 0.18,
};

const CALM_TITLE = /\b(acoustic|unplugged|piano version|lullaby|sleep|ambient|slowed|reverb|lo[- ]?fi|interlude|intro)\b/i;
const HYPE_TITLE = /\b(remix|edit|club mix|extended mix|bass boosted|sped up|workout|gym|power|run)\b/i;

function tagSet(t: WorkoutTrack): Set<string> {
  const out = new Set<string>();
  const add = (raw: string) => {
    for (const piece of raw.split(/\s*[\/,;|]\s*/)) {
      const c = canon(piece);
      if (c) out.add(c);
    }
    // "rap/hip hop" da Deezer junto
    const whole = canon(raw);
    if (whole) out.add(whole);
  };
  t.genres.forEach(add);
  const playlists: string[] = t.fromPlaylist ? [t.fromPlaylist] : [];
  for (const tag of t.tags) {
    // O host marca as faixas de playlists Deezer com `playlist:<nome>`.
    if (/^playlist:/i.test(tag)) playlists.push(tag.slice(9));
    else add(tag);
  }
  // Palavras da playlist de origem também contam (ex.: "Beast Mode Gym").
  for (const name of playlists) {
    const p = ` ${norm(name)} `;
    for (const key of Object.keys(TAG_ENERGY)) if (p.includes(` ${key} `)) out.add(key);
    for (const [alias, key] of Object.entries(ALIASES)) if (p.includes(` ${alias} `)) out.add(key);
    if (/\b(treinar|treino|workout|gym|ginasio|beast mode|cardio|fitness)\b/.test(p)) out.add('workout');
    if (/\b(correr|corrida|running|run)\b/.test(p)) out.add('running');
  }
  return out;
}

/** Distância (em BPM) de um valor a um intervalo; 0 se estiver dentro. */
const distTo = (v: number, [lo, hi]: [number, number]) => (v < lo ? lo - v : v > hi ? v - hi : 0);

/**
 * BPM efetivo: o próprio, metade ou dobro, o que ficar mais perto do intervalo alvo.
 * Ex.: 85 BPM serve para correr a 170 passos/min (um passo por batida e meia... ou dois por batida).
 */
export function effectiveBpm(bpm: number, range: [number, number]): number {
  const options = [bpm, bpm * 2, bpm / 2];
  return options.reduce((best, v) => (distTo(v, range) < distTo(best, range) ? v : best), bpm);
}

/** Intervalo de BPM alvo, a partir do treino ou da cadência escolhida. */
export function targetBpm(opts: WorkoutOptions = {}): [number, number] {
  if (opts.cadence && opts.cadence > 0) return [opts.cadence - 6, opts.cadence + 6];
  return PRESETS[opts.preset ?? 'misto'].bpm;
}

/** Estima a energia (0..1) de uma faixa a partir de tags, andamento, BPM e título. */
export function estimateEnergy(t: WorkoutTrack, tags: Set<string> = tagSet(t)): number {
  let e = 0.5;
  const pos: number[] = [];
  let neg = 0;
  for (const tag of tags) {
    const w = TAG_ENERGY[tag];
    if (w === undefined) continue;
    if (w > 0) pos.push(w); else neg += w;
  }
  // "lofi hip hop" é calmo, não é rap de ginásio.
  if (tags.has('hiphop') && (tags.has('lofi') || tags.has('chillhop'))) pos.splice(pos.indexOf(TAG_ENERGY.hiphop), 1);
  pos.sort((a, b) => b - a);
  const posSum = pos.reduce((s, w, i) => s + w * Math.pow(0.5, i), 0);
  e += Math.min(posSum, 0.45) * 0.8 + Math.max(neg, -1) * 0.6;
  if (t.speed) e += SPEED_ENERGY[t.speed];
  if (t.bpm) {
    if (t.bpm >= 120 && t.bpm <= 190) e += 0.08;
    else if (t.bpm < 90) e -= 0.08;
  }
  if (CALM_TITLE.test(t.title)) e -= 0.15;
  else if (HYPE_TITLE.test(t.title)) e += 0.05;
  return Math.max(0, Math.min(1, e));
}

/**
 * Avalia uma faixa para o modo de treino. Pura e determinística.
 * Conta sobretudo a energia; depois o BPM perto do alvo e o estilo do treino escolhido.
 */
export function workoutScore(t: WorkoutTrack, opts: WorkoutOptions = {}): WorkoutVerdict {
  const minScore = opts.minScore ?? 0.55;
  const preset = PRESETS[opts.preset ?? 'misto'];
  const range = targetBpm(opts);
  const reasons: string[] = [];
  const tags = tagSet(t);
  const energy = estimateEnergy(t, tags);
  let hardReject = false;
  let score = 0.25 + 0.6 * energy;
  if (energy >= 0.75) reasons.push('Muita energia');
  else if (energy < 0.45) reasons.push('Demasiado calma');

  // BPM perto do alvo (com meio tempo/dobro).
  let eff: number | undefined;
  if (t.bpm && t.bpm > 0) {
    eff = effectiveBpm(t.bpm, range);
    const d = distTo(eff, range);
    if (d === 0) { score += 0.15; reasons.push(`Ritmo certo (${Math.round(eff)} BPM)`); }
    else if (d <= 10) score += 0.05;
    else if (d > 25) { score -= Math.min(0.25, d / 150); reasons.push('Ritmo fora do alvo'); }
  } else if (opts.cadence) {
    // Com cadência escolhida, faixas sem BPM conhecido ficam atrás das que acertam no ritmo.
    score -= 0.05;
  }

  const known = tags.size > 0 || !!t.speed || !!t.bpm;
  if (!known) { score -= 0.08; reasons.push('Sem informação de estilo'); }

  // Estilo do treino.
  if (preset.tags.length) {
    if (preset.tags.some((p) => tags.has(canon(p)))) { score += 0.08; reasons.push(`Encaixa em ${preset.label}`); }
    else score -= 0.06;
  }

  // Duração e previews.
  if (t.isPreview && !opts.allowPreviews) { hardReject = true; reasons.push('Só pré-visualização de 30 s'); }
  if (!t.isPreview && t.durationSec > 0 && t.durationSec < 90) score -= 0.1;
  if (t.durationSec > 900) score -= 0.05; // mixes de uma hora tornam o "saltar" inútil
  if (opts.avoidExplicit && t.explicit) { hardReject = true; reasons.push('Letra explícita'); }

  score = Math.max(0, Math.min(1, score));
  return {
    trackId: t.id, score, energy, effectiveBpm: eff,
    accepted: !hardReject && energy >= 0.45 && score >= minScore, reasons,
  };
}

/** Filtra e ordena candidatos pela pontuação de treino (melhor primeiro). */
export function filterForWorkout<T extends WorkoutTrack>(tracks: T[], opts: WorkoutOptions = {}): Array<{ track: T; verdict: WorkoutVerdict }> {
  return tracks
    .map((track) => ({ track, verdict: workoutScore(track, opts) }))
    .filter((x) => x.verdict.accepted)
    .sort((a, b) => b.verdict.score - a.verdict.score);
}
