// Estima o "humor" de uma faixa (valência × energia) a partir de tags, andamento, BPM, título,
// playlist de origem e ano, e mede quanto encaixa num humor. Puro e determinístico.
import { MOODS } from './moods';
import type { Mood, MoodOptions, MoodPoint, MoodTrack, MoodVerdict } from './types';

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
  'lo fi': 'lofi', 'lofi hip hop': 'lofi', 'chill out': 'chillout', chill: 'chillout', 'hip hop': 'hiphop',
  'rap/hip hop': 'hiphop', 'r&b': 'rnb', 'r and b': 'rnb', 'drum and bass': 'dnb', 'drum & bass': 'dnb',
  'heavy metal': 'metal', 'hard rock': 'rock', 'bossa nova': 'bossanova', 'new age': 'newage', 'dream pop': 'dreampop',
  'feelgood': 'feel good', 'love songs': 'love song', 'melancholy': 'melancholic', 'melancolico': 'melancholic',
  'melancolia': 'melancholic', triste: 'sad', tristeza: 'sad', feliz: 'happy', alegre: 'happy', alegria: 'happy',
  relaxante: 'relaxing', relax: 'relaxing', calmo: 'calm', romantico: 'romantic', romantica: 'romantic', amor: 'love',
  energia: 'energetic', energy: 'energetic', energico: 'energetic', energetico: 'energetic', raiva: 'angry', rage: 'angry',
  nostalgia: 'nostalgic', nostalgico: 'nostalgic', saudades: 'saudade', '80s': '80s', 'eighties': '80s', 'nineties': '90s',
  electronic: 'electro', electronica: 'electro', 'soul & funk': 'soul', 'dance pop': 'dance', 'easy': 'easy listening',
  'post rock': 'post rock', postrock: 'post rock', sonhador: 'dreamy', dream: 'dreamy', sleep: 'calm',
};
export const canon = (t: string) => { const n = norm(t); return ALIASES[n] ?? n; };

// Léxico: tag -> [valência, energia, peso]. Peso 1 = pista forte de humor; 0.5 = género (pista fraca).
const LEX: Record<string, [number, number, number]> = {
  // humores explícitos
  happy: [0.9, 0.65, 1], upbeat: [0.8, 0.75, 1], cheerful: [0.9, 0.6, 1], joyful: [0.9, 0.6, 1], fun: [0.85, 0.7, 0.9],
  'feel good': [0.85, 0.6, 1], positive: [0.8, 0.55, 0.9], uplifting: [0.8, 0.7, 0.9], summer: [0.8, 0.65, 0.7], sunny: [0.85, 0.6, 0.7],
  sad: [0.1, 0.3, 1], melancholic: [0.2, 0.3, 1], heartbreak: [0.15, 0.35, 1], lonely: [0.15, 0.25, 1], tears: [0.1, 0.25, 0.9],
  depressive: [0.05, 0.25, 1], emotional: [0.3, 0.4, 0.7], dark: [0.2, 0.55, 0.8], gloomy: [0.15, 0.3, 0.9], rain: [0.3, 0.25, 0.6],
  calm: [0.6, 0.15, 1], relaxing: [0.65, 0.15, 1], peaceful: [0.7, 0.12, 1], soft: [0.6, 0.2, 0.8], mellow: [0.6, 0.25, 0.8],
  chillout: [0.65, 0.25, 0.8], meditation: [0.6, 0.05, 0.9], lullaby: [0.6, 0.05, 1],
  energetic: [0.7, 0.9, 1], powerful: [0.6, 0.85, 0.9], hype: [0.75, 0.95, 1], intense: [0.35, 0.9, 0.9], party: [0.85, 0.9, 1],
  workout: [0.7, 0.9, 0.9], drive: [0.6, 0.75, 0.6],
  angry: [0.1, 0.95, 1], aggressive: [0.15, 0.95, 1], heavy: [0.25, 0.9, 0.8],
  romantic: [0.75, 0.35, 1], love: [0.75, 0.4, 0.8], 'love song': [0.75, 0.35, 1], sensual: [0.7, 0.4, 0.9], tender: [0.7, 0.25, 0.9],
  nostalgic: [0.45, 0.4, 1], saudade: [0.3, 0.3, 1], retro: [0.6, 0.55, 0.7], vintage: [0.55, 0.4, 0.7], oldies: [0.65, 0.5, 0.7],
  memories: [0.45, 0.35, 0.8],
  dreamy: [0.55, 0.25, 1], ethereal: [0.55, 0.2, 1], atmospheric: [0.5, 0.25, 0.8], space: [0.5, 0.3, 0.6], night: [0.45, 0.3, 0.5],
  epic: [0.6, 0.8, 0.8], cinematic: [0.5, 0.45, 0.5],
  // géneros (pistas fracas)
  pop: [0.7, 0.6, 0.4], dance: [0.8, 0.85, 0.6], disco: [0.85, 0.75, 0.6], funk: [0.8, 0.7, 0.5], reggae: [0.75, 0.45, 0.5],
  ska: [0.8, 0.75, 0.5], edm: [0.7, 0.9, 0.6], electro: [0.6, 0.75, 0.4], house: [0.7, 0.8, 0.5], techno: [0.45, 0.85, 0.5],
  dnb: [0.5, 0.95, 0.6], hardstyle: [0.4, 1, 0.7], dubstep: [0.35, 0.9, 0.6], trap: [0.35, 0.75, 0.5],
  rock: [0.5, 0.75, 0.4], 'classic rock': [0.6, 0.7, 0.4], punk: [0.4, 0.9, 0.6], metal: [0.25, 0.95, 0.7], hardcore: [0.2, 0.95, 0.7],
  grunge: [0.25, 0.75, 0.6], industrial: [0.2, 0.85, 0.6], hiphop: [0.5, 0.7, 0.35], rap: [0.45, 0.7, 0.35],
  rnb: [0.6, 0.45, 0.4], soul: [0.6, 0.45, 0.4], blues: [0.3, 0.4, 0.5], fado: [0.2, 0.3, 0.7], ballad: [0.35, 0.25, 0.7],
  jazz: [0.6, 0.4, 0.3], 'smooth jazz': [0.65, 0.3, 0.5], bossanova: [0.7, 0.3, 0.5], kizomba: [0.7, 0.45, 0.5],
  acoustic: [0.6, 0.3, 0.4], folk: [0.55, 0.35, 0.3], 'easy listening': [0.7, 0.25, 0.5], lofi: [0.55, 0.25, 0.5],
  ambient: [0.5, 0.1, 0.6], newage: [0.6, 0.12, 0.6], downtempo: [0.55, 0.25, 0.5], classical: [0.5, 0.3, 0.3],
  piano: [0.5, 0.2, 0.4], dreampop: [0.55, 0.35, 0.8], shoegaze: [0.45, 0.5, 0.7], chillwave: [0.6, 0.35, 0.7],
  'post rock': [0.45, 0.5, 0.6], synthwave: [0.6, 0.6, 0.7], slowcore: [0.2, 0.15, 0.8], gothic: [0.15, 0.5, 0.7],
  soundscape: [0.5, 0.1, 0.6], latin: [0.8, 0.75, 0.5], reggaeton: [0.75, 0.8, 0.5], country: [0.6, 0.5, 0.3],
};

const SPEED_ENERGY: Record<NonNullable<MoodTrack['speed']>, number> = {
  verylow: 0.1, low: 0.3, medium: 0.5, high: 0.75, veryhigh: 0.95,
};

// Palavras do título que dão pista de humor -> tag do léxico.
const TITLE_HINTS: [RegExp, string][] = [
  [/\b(love|amor|amour|corazon|coracao|baby|kiss|beijo)\b/, 'love'],
  [/\b(sad|tears|lagrimas|cry|crying|chorar|goodbye|adeus|alone|sozinho|lonely|broken)\b/, 'sad'],
  [/\b(happy|feliz|sunshine|sol|smile|sorriso|good day|celebrate|festa)\b/, 'happy'],
  [/\b(rage|angry|fight|war|guerra|kill|hate|odio|burn)\b/, 'angry'],
  [/\b(dream|sonho|stars|estrelas|moon|lua|cloud|nuvens|float|space)\b/, 'dreamy'],
  [/\b(remember|memories|memorias|yesterday|ontem|saudade|old days)\b/, 'nostalgic'],
  [/\b(calm|calma|breathe|peace|paz|slow|rest)\b/, 'calm'],
];

/** Todas as tags normalizadas da faixa, incluindo palavras do título e da playlist de origem. */
export function tagSet(t: MoodTrack): { tags: Set<string>; hinted: Set<string> } {
  const tags = new Set<string>();
  const hinted = new Set<string>(); // pistas indiretas (título, playlist): pesam menos
  let playlist = t.fromPlaylist ?? '';
  const add = (raw: string) => {
    if (/^playlist:/i.test(raw)) { playlist += ' ' + raw.slice(9); return; }
    for (const piece of raw.split(/\s*[\/,;|]\s*/)) { const c = canon(piece); if (c) tags.add(c); }
    const whole = canon(raw); if (whole) tags.add(whole);
  };
  t.genres.forEach(add);
  t.tags.forEach(add);
  const scanText = (text: string) => {
    const p = ` ${norm(text)} `;
    for (const key of [...Object.keys(LEX), ...Object.keys(ALIASES)]) {
      if (key.length >= 3 && p.includes(` ${key} `)) hinted.add(ALIASES[key] ?? key);
    }
    for (const [re, tag] of TITLE_HINTS) if (re.test(p)) hinted.add(tag);
  };
  if (playlist.trim()) scanText(playlist);
  for (const [re, tag] of TITLE_HINTS) if (re.test(norm(t.title))) hinted.add(tag);
  for (const x of tags) hinted.delete(x);
  return { tags, hinted };
}

/** Estima valência/energia (0..1) e a confiança (0..1). Sem pistas: (0.5, 0.5, 0). */
export function estimateMood(t: MoodTrack): { valence: number; energy: number; confidence: number } {
  const { tags, hinted } = tagSet(t);
  let vs = 0, vw = 0, es = 0, ew = 0;
  const vote = (tag: string, scale: number) => {
    const l = LEX[tag]; if (!l) return;
    const w = l[2] * scale;
    vs += l[0] * w; vw += w; es += l[1] * w; ew += w;
  };
  tags.forEach((x) => vote(x, 1));
  hinted.forEach((x) => vote(x, 0.6));
  if (t.speed) { es += SPEED_ENERGY[t.speed] * 1.2; ew += 1.2; }
  if (t.bpm && t.bpm > 30) { es += Math.max(0, Math.min(1, (t.bpm - 60) / 110)) * 0.7; ew += 0.7; }
  const valence = vw ? vs / vw : 0.5;
  const energy = ew ? es / ew : 0.5;
  // Confiança: a valência é o mais difícil de adivinhar, por isso conta mais.
  const confidence = Math.min(1, vw * 0.45 + ew * 0.15);
  return { valence, energy, confidence };
}

export function moodPoint(m: Mood): MoodPoint {
  return { valence: m.valence, energy: m.energy, tags: m.tags, avoidTags: m.avoidTags, likesOld: m.id === 'nostalgico' };
}

/** Ponto a uma fração t (0..1) do caminho entre dois humores. */
export function blendPoint(from: Mood, to: Mood, t: number): MoodPoint {
  if (from.id === to.id || t <= 0) return moodPoint(from);
  if (t >= 1) return moodPoint(to);
  const lerp = (a: number, b: number) => a + (b - a) * t;
  const tags = [...new Set([...(t < 0.7 ? from.tags : []), ...(t > 0.3 ? to.tags : [])])];
  const avoid = (t < 0.5 ? from.avoidTags : to.avoidTags).filter((x) => !tags.includes(x));
  return {
    valence: lerp(from.valence, to.valence), energy: lerp(from.energy, to.energy), tags, avoidTags: avoid,
    likesOld: (from.id === 'nostalgico' && t < 0.5) || (to.id === 'nostalgico' && t >= 0.5),
  };
}

/** Avalia uma faixa num ponto de humor. */
export function moodScoreAt(
  t: MoodTrack, point: MoodPoint, opts: Omit<MoodOptions, 'mood' | 'target'> = {}, nowYear = new Date().getFullYear(),
): MoodVerdict {
  const minScore = opts.minScore ?? 0.45;
  const est = estimateMood(t);
  const { tags, hinted } = tagSet(t);
  const reasons: string[] = [];
  let hardReject = false;

  // 1) Distância no plano valência × energia (máx. √2). Vale mais quanto maior a confiança.
  const dist = Math.hypot(est.valence - point.valence, est.energy - point.energy);
  const fit = Math.max(0, 1 - dist / 0.75); // 0..1
  let score = 0.5 + (fit - 0.5) * 0.7 * est.confidence;
  if (fit > 0.75 && est.confidence > 0.4) reasons.push('Ambiente certo');

  // 2) Tags que encaixam diretamente (rendimento decrescente) ou chocam.
  const want = new Set(point.tags.map(canon));
  let hits = 0;
  for (const x of tags) if (want.has(x)) hits += 1;
  for (const x of hinted) if (want.has(x)) hits += 0.6;
  score += Math.min(0.3, hits > 0 ? 0.14 + 0.08 * (hits - 1) : 0);
  if (hits >= 1) reasons.push('Tags do humor');
  const avoid = new Set(point.avoidTags.map(canon));
  let bad = 0;
  for (const x of tags) if (avoid.has(x)) bad += 1;
  for (const x of hinted) if (avoid.has(x)) bad += 0.5;
  if (bad) { score -= Math.min(0.5, 0.22 * bad); reasons.push('Não combina'); }

  // 3) Sem pistas nenhumas: não sabemos o humor, fica abaixo do mínimo.
  if (est.confidence < 0.2 && hits === 0) { score -= 0.12; reasons.push('Humor desconhecido'); }

  // 4) Música antiga ajuda no nostálgico.
  if (point.likesOld && t.year) {
    const age = nowYear - t.year;
    if (age >= 15) { score += Math.min(0.2, 0.08 + age / 250); reasons.push(`Dos anos ${Math.floor(t.year / 10) % 10}0`); }
    else if (age <= 3) score -= 0.08;
  }

  // 5) Previews, explícitas, duração.
  if (t.isPreview) {
    if (opts.allowPreviews === false) { hardReject = true; reasons.push('Só pré-visualização de 30 s'); }
    else score -= 0.06;
  }
  if (t.explicit && opts.noExplicit) { hardReject = true; reasons.push('Letra explícita'); }
  if (!t.isPreview && t.durationSec > 0 && t.durationSec < 60) score -= 0.1;
  if (t.durationSec > 1200) score -= 0.15; // mixes longos

  score = Math.max(0, Math.min(1, score));
  return {
    trackId: t.id, valence: est.valence, energy: est.energy, confidence: est.confidence,
    score, accepted: !hardReject && score >= minScore, reasons,
  };
}

/** Avalia uma faixa num humor. */
export function moodScore(t: MoodTrack, opts: MoodOptions, nowYear?: number): MoodVerdict {
  return moodScoreAt(t, moodPoint(MOODS[opts.mood]), opts, nowYear);
}

/** Filtra e ordena candidatos pelo encaixe no humor (melhor primeiro). */
export function filterForMood<T extends MoodTrack>(tracks: T[], opts: MoodOptions, nowYear?: number): Array<{ track: T; verdict: MoodVerdict }> {
  return tracks
    .map((track) => ({ track, verdict: moodScore(track, opts, nowYear) }))
    .filter((x) => x.verdict.accepted)
    .sort((a, b) => b.verdict.score - a.verdict.score);
}
