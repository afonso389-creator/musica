import { PRESETS } from './presets';
import type { StudyOptions, StudyTrack, StudyVerdict } from './types';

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
  'lo fi': 'lofi', 'lofi hip hop': 'lofi', 'lo fi hip hop': 'lofi', 'lofi beats': 'lofi', 'chill hop': 'chillhop',
  'jazz hop': 'jazzhop', 'chill out': 'chillout', chill: 'chillout', 'new age': 'newage', classica: 'classical',
  'musica classica': 'classical', classique: 'classical', klassik: 'classical', 'neo classical': 'neoclassical',
  'modern classical': 'neoclassical', 'bossa nova': 'bossanova', 'smoothjazz': 'smooth jazz', 'film score': 'soundtrack',
  'films/games': 'soundtrack', 'trilha sonora': 'soundtrack', score: 'soundtrack', 'hip hop': 'hiphop', rap: 'hiphop',
  'drum and bass': 'dnb', "drum n bass": 'dnb', 'drum & bass': 'dnb', 'heavy metal': 'metal', 'hard rock': 'rock',
};

const canon = (t: string) => { const n = norm(t); return ALIASES[n] ?? n; };

// Pesos: positivos = bom para estudar; negativos = distrai.
const TAG_WEIGHTS: Record<string, number> = {
  lofi: 0.35, chillhop: 0.35, jazzhop: 0.3, study: 0.35, focus: 0.35, concentration: 0.3,
  ambient: 0.3, classical: 0.3, neoclassical: 0.3, baroque: 0.3, piano: 0.3, 'solo piano': 0.3,
  instrumental: 0.3, newage: 0.25, meditation: 0.2, relaxing: 0.2, calm: 0.2, peaceful: 0.2,
  downtempo: 0.2, chillout: 0.2, soundtrack: 0.15, cinematic: 0.15, orchestral: 0.15, strings: 0.15,
  acoustic: 0.1, guitar: 0.1, 'smooth jazz': 0.15, bossanova: 0.1, jazz: 0.1, minimal: 0.15,
  atmospheric: 0.2, drone: 0.15, soundscape: 0.2, nature: 0.15, chamber: 0.2, symphonic: 0.1,
  // distraem
  metal: -0.6, hardcore: -0.6, punk: -0.5, hiphop: -0.35, trap: -0.6, dubstep: -0.6, dnb: -0.5,
  hardstyle: -0.7, techno: -0.35, edm: -0.5, house: -0.25, dance: -0.4, party: -0.5, workout: -0.5,
  reggaeton: -0.6, kizomba: -0.5, funk: -0.3, rock: -0.35, pop: -0.3, 'k pop': -0.5, rnb: -0.3,
  grunge: -0.5, screamo: -0.8, gym: -0.5, club: -0.4, karaoke: -0.6, comedy: -0.8, podcast: -1,
};

// Estilos que costumam ser instrumentais (dão a "voz" como improvável).
const USUALLY_INSTRUMENTAL = new Set(['lofi', 'chillhop', 'jazzhop', 'ambient', 'classical', 'neoclassical', 'baroque',
  'piano', 'solo piano', 'instrumental', 'soundtrack', 'drone', 'newage', 'orchestral', 'soundscape']);

const VOCAL_TITLE = /\b(feat\.?|ft\.?|featuring|vocal mix|lyric|lyrics|karaoke|remix)\b/i;
const INSTRUMENTAL_TITLE = /\b(instrumental|piano version|lo[- ]?fi|ambient|nocturne|sonata|etude|étude|prelude|prélude|concerto|symphony|adagio|andante|largo|suite)\b/i;

const SPEED_SCORE: Record<NonNullable<StudyTrack['speed']>, number> = {
  verylow: 0.15, low: 0.15, medium: 0.05, high: -0.25, veryhigh: -0.45,
};

function tagSet(t: StudyTrack): Set<string> {
  const out = new Set<string>();
  const add = (raw: string) => {
    for (const piece of raw.split(/\s*[\/,;|]\s*/)) {
      const c = canon(piece);
      if (c) out.add(c);
    }
  };
  const playlistNames: string[] = t.fromPlaylist ? [t.fromPlaylist] : [];
  t.genres.forEach(add);
  for (const tag of t.tags) {
    // O host marca faixas de playlists Deezer com a tag "playlist:<nome>".
    if (/^playlist:/i.test(tag)) playlistNames.push(tag.slice(9));
    else add(tag);
  }
  // Palavras da playlist de origem também contam (ex.: "Lofi Study Beats").
  for (const name of playlistNames) {
    const p = norm(name);
    for (const key of Object.keys(TAG_WEIGHTS)) if (TAG_WEIGHTS[key] > 0 && p.includes(key)) out.add(key);
    for (const [alias, key] of Object.entries(ALIASES)) if (p.includes(alias)) out.add(key);
    if (/\b(estudar|estudo|studying|study)\b/.test(p)) out.add('study');
  }
  return out;
}

/**
 * Avalia uma faixa para o modo de estudo. Pura e determinística.
 * score parte de 0.5 e sobe/desce conforme tags, voz, andamento, duração e fonte.
 */
export function studyScore(t: StudyTrack, opts: StudyOptions = {}): StudyVerdict {
  const minScore = opts.minScore ?? 0.5;
  const preset = PRESETS[opts.preset ?? 'misto'];
  const reasons: string[] = [];
  const tags = tagSet(t);
  let score = 0.5;
  let hardReject = false;

  // 1) Géneros e tags (positivos com rendimento decrescente; negativos contam todos).
  const pos: number[] = [];
  let neg = 0;
  for (const tag of tags) {
    const w = TAG_WEIGHTS[tag];
    if (w === undefined) continue;
    if (w > 0) pos.push(w); else neg += w;
  }
  // "hip hop" com lofi/chillhop é lo-fi instrumental, não rap.
  if (tags.has('hiphop') && (tags.has('lofi') || tags.has('chillhop') || tags.has('jazzhop') || tags.has('instrumental'))) {
    neg -= TAG_WEIGHTS.hiphop;
  }
  pos.sort((a, b) => b - a);
  const posSum = pos.reduce((s, w, i) => s + w * Math.pow(0.5, i), 0);
  score += Math.min(posSum, 0.45) * 0.8 + neg * 0.6;
  if (pos.length) reasons.push('Estilo calmo');
  if (neg < -0.3) reasons.push('Estilo agitado');

  // 2) Voz.
  const usuallyInstrumental = [...tags].some((x) => USUALLY_INSTRUMENTAL.has(x));
  if (t.vocalInstrumental === 'instrumental') {
    score += 0.2; reasons.push('Instrumental');
  } else if (t.vocalInstrumental === 'vocal') {
    if (opts.allowVocals) score -= 0.1;
    else { hardReject = true; reasons.push('Tem voz'); }
  } else if (INSTRUMENTAL_TITLE.test(t.title)) {
    score += 0.1;
  } else if (VOCAL_TITLE.test(t.title) && !usuallyInstrumental) {
    score -= opts.allowVocals ? 0.05 : 0.2; reasons.push('Provavelmente tem voz');
  } else if (!usuallyInstrumental && !opts.allowVocals) {
    // Sem informação nenhuma sobre voz: ligeira desconfiança.
    score -= 0.1;
  }
  if (t.explicit) { score -= 0.3; reasons.push('Letra explícita'); }

  // 3) Andamento.
  if (t.speed) score += SPEED_SCORE[t.speed];
  if (t.bpm) {
    if (t.bpm >= 50 && t.bpm <= 100) score += 0.08;
    else if (t.bpm > 130) { score -= Math.min(0.3, (t.bpm - 130) / 100); reasons.push('Ritmo rápido'); }
  }

  // 4) Duração e previews.
  if (t.isPreview && !opts.allowPreviews) { hardReject = true; reasons.push('Só pré-visualização de 30 s'); }
  if (!t.isPreview && t.durationSec > 0 && t.durationSec < 75) score -= 0.1;
  if (t.durationSec > 1800) score -= 0.05; // mixes de horas fazem o "saltar" inútil

  // 5) Estilo escolhido: tem de encaixar.
  if (preset.tags.length) {
    const match = preset.tags.some((p) => tags.has(canon(p)));
    if (match) { score += 0.1; reasons.push(`Encaixa em ${preset.label}`); }
    else score -= 0.25;
  }

  score = Math.max(0, Math.min(1, score));
  return { trackId: t.id, score, accepted: !hardReject && score >= minScore, reasons };
}

/** Filtra e ordena candidatos pela pontuação de estudo (melhor primeiro). */
export function filterForStudy<T extends StudyTrack>(tracks: T[], opts: StudyOptions = {}): Array<{ track: T; verdict: StudyVerdict }> {
  return tracks
    .map((track) => ({ track, verdict: studyScore(track, opts) }))
    .filter((x) => x.verdict.accepted)
    .sort((a, b) => b.verdict.score - a.verdict.score);
}
