// Note and chord naming: spelling follows the key (Bb in F major, A# in B major).

const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const COMMON = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

// Key tonics written with sharps / flats (pitch classes).
const SHARP_MAJOR = new Set([7, 2, 9, 4, 11, 6]); // G D A E B F#
const FLAT_MAJOR = new Set([5, 10, 3, 8, 1]); // F Bb Eb Ab Db
const SHARP_MINOR = new Set([4, 11, 6, 1, 8]); // Em Bm F#m C#m G#m
const FLAT_MINOR = new Set([2, 7, 0, 5, 10, 3]); // Dm Gm Cm Fm Bbm Ebm

export const SUFFIX = { maj: '', min: 'm', '7': '7', maj7: 'maj7', m7: 'm7', sus4: 'sus4', dim: 'dim', aug: 'aug' };

const mod12 = (x) => ((x % 12) + 12) % 12;

/** Spelling table for a key ({tonic, mode}); C major / A minor use common spellings. */
export function spelling(key) {
  if (!key) return COMMON;
  const t = mod12(key.tonic);
  if (key.mode === 'minor') return SHARP_MINOR.has(t) ? SHARP : FLAT_MINOR.has(t) ? FLAT : COMMON;
  return SHARP_MAJOR.has(t) ? SHARP : FLAT_MAJOR.has(t) ? FLAT : COMMON;
}

/** Name of a key's tonic as conventionally written (Db major, not C# major; Ebm, not D#m). */
export function keyName(key) {
  if (!key) return '';
  const t = mod12(key.tonic);
  const names = key.mode === 'minor'
    ? ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B']
    : ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  return names[t] + (key.mode === 'minor' ? 'm' : '');
}

export function keyLabelKo(key) {
  if (!key) return '';
  return `${keyName(key).replace(/m$/, '')} ${key.mode === 'minor' ? '단조' : '장조'}`;
}

/** Chord label; root -1 is "no chord". */
export function chordName(root, quality, key) {
  if (root < 0 || quality === 'N') return 'N.C.';
  return spelling(key)[mod12(root)] + (SUFFIX[quality] ?? quality);
}

const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const QUALITY_OF = Object.fromEntries(Object.entries(SUFFIX).map(([q, s]) => [s, q]));

/** Parses "C", "F#m", "Bbmaj7", "N.C." into {root, quality}. */
export function parseChord(name) {
  if (/^(N|N\.C\.)$/i.test(name)) return { root: -1, quality: 'N' };
  const m = /^([A-G])([#b]?)(.*)$/.exec(name);
  if (!m || !(m[3] in QUALITY_OF)) throw new Error(`Unknown chord: ${name}`);
  return { root: mod12(LETTER[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0)), quality: QUALITY_OF[m[3]] };
}

export function transposeKey(key, semitones) {
  return key ? { ...key, tonic: mod12(key.tonic + semitones) } : key;
}

export function transposeRoot(root, semitones) {
  return root < 0 ? root : mod12(root + semitones);
}
