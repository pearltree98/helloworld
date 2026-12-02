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

// ---------- learning aids: what a chord is made of, and an easier stand-in ----------

// Each chord tone as [letter steps above the root, semitones above the root],
// so tones are spelled from the root (D major = D F# A, even in a flat key).
const TONES = {
  maj: [[0, 0], [2, 4], [4, 7]],
  min: [[0, 0], [2, 3], [4, 7]],
  '7': [[0, 0], [2, 4], [4, 7], [6, 10]],
  maj7: [[0, 0], [2, 4], [4, 7], [6, 11]],
  m7: [[0, 0], [2, 3], [4, 7], [6, 10]],
  sus4: [[0, 0], [3, 5], [4, 7]],
  dim: [[0, 0], [2, 3], [4, 6]],
  aug: [[0, 0], [2, 4], [4, 8]],
};
const LETTERS = 'CDEFGAB';
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const ACC = { '-2': 'bb', '-1': 'b', 0: '', 1: '#', 2: '##' };

/** Korean name, how it sounds, and the triad to play instead (null: none). */
export const QUALITY_INFO = {
  maj: { ko: '메이저', sound: '밝고 안정된 소리', easy: null },
  min: { ko: '마이너', sound: '어둡고 차분한 소리', easy: null },
  '7': { ko: '세븐', sound: '메이저에 단7도를 더해, 다음 코드로 넘어가고 싶은 긴장감이 있는 소리', easy: 'maj' },
  maj7: { ko: '메이저 세븐', sound: '메이저에 장7도를 더한 부드럽고 몽환적인 소리', easy: 'maj' },
  m7: { ko: '마이너 세븐', sound: '마이너에 단7도를 더한, 마이너보다 부드럽고 세련된 소리', easy: 'min' },
  sus4: { ko: '서스 포', sound: '3음 대신 4음을 써서 떠 있는 소리. 보통 곧 메이저로 풀립니다', easy: 'maj' },
  dim: { ko: '디미니시', sound: '단3도를 두 번 쌓은 불안한 소리. 지나가는 코드로 자주 씁니다', easy: null },
  aug: { ko: '오그먼트', sound: '장3도를 두 번 쌓은 들뜬 소리. 지나가는 코드로 자주 씁니다', easy: 'maj' },
};

/**
 * Note names of a chord, spelled from its root (the root itself as the key
 * spells it): Am7 → A C E G, D → D F# A, Bbmaj7 → Bb D F A, Caug → C E G#.
 */
export function chordTones(root, quality, key) {
  const rootName = spelling(key)[mod12(root)];
  const letter = LETTERS.indexOf(rootName[0]);
  return (TONES[quality] || []).map(([steps, semis]) => {
    const l = (letter + steps) % 7;
    const diff = mod12(root + semis - NATURAL[l] + 6) - 6;
    return LETTERS[l] + ACC[diff];
  });
}

/**
 * How to play a richer chord with a basic one, in words:
 * Am7 → { easy: 'Am', how: 'Am에 G를 더하면 Am7' }, Csus4 → { easy: 'C', how: 'C의 E 대신 F' }.
 * Returns null for chords that are already basic; dim gets advice without a stand-in.
 */
export function easyVersion(root, quality, key) {
  const info = QUALITY_INFO[quality];
  if (!info || quality === 'maj' || quality === 'min' || root < 0) return null;
  if (!info.easy) return { easy: null, how: '앞 코드를 이어서 쳐도 흐름이 크게 깨지지 않습니다' };
  const easy = chordName(root, info.easy, key);
  const full = chordName(root, quality, key);
  const mine = chordTones(root, quality, key);
  const base = chordTones(root, info.easy, key);
  const added = mine.filter((n) => !base.includes(n));
  const replaced = base.filter((n) => !mine.includes(n));
  // Object particle: 'G를' but 'Bb을'/'F#을' (read 플랫/샵).
  const obj = (notes) => notes.join('·') + (/[#b]$/.test(notes[notes.length - 1]) ? '을' : '를');
  const how = replaced.length
    ? `${easy}의 ${replaced.join('·')} 대신 ${obj(added)} 치면 ${full}`
    : `${easy}에 ${obj(added)} 더하면 ${full}`;
  return { easy, how };
}
