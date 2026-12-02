// recipes.js — the order-ticket recipes: what a word-dish must satisfy,
// how to check a word against one, and how to explain a miss to the player.
import { WORDS } from './words.js';

export const VOWELS = 'AEIOU';

export function countVowels(word) {
  let n = 0;
  for (const ch of word) if (VOWELS.includes(ch)) n++;
  return n;
}

export function hasDoubleLetter(word) {
  for (let i = 1; i < word.length; i++) if (word[i] === word[i - 1]) return true;
  return false;
}

// A recipe: { text, level, test(word), explain(word) }.
// explain returns null when the word satisfies the recipe, else a short reason.
export function makeRecipe(kind, params) {
  if (kind === 'len') return {
    text: `${params.n} letters`, level: params.n <= 5 ? 'easy' : 'medium',
    test: (w) => w.length === params.n,
    explain: (w) => w.length === params.n ? null : `Needs ${params.n} letters — yours has ${w.length}`,
  };
  if (kind === 'lenVowels') return {
    text: `${params.n} letters, ${params.v}+ vowels`, level: 'easy',
    test: (w) => w.length === params.n && countVowels(w) >= params.v,
    explain: (w) => {
      if (w.length !== params.n) return `Needs ${params.n} letters — yours has ${w.length}`;
      if (countVowels(w) < params.v) return `Needs ${params.v}+ vowels — yours has ${countVowels(w)}`;
      return null;
    },
  };
  if (kind === 'starts') return {
    text: `Starts with ${params.letter}`, level: 'easy',
    test: (w) => w.startsWith(params.letter),
    explain: (w) => w.startsWith(params.letter) ? null : `Must start with ${params.letter} — yours starts with ${w[0]}`,
  };
  if (kind === 'ends') return {
    text: `Ends in -${params.suffix}`, level: 'medium',
    test: (w) => w.endsWith(params.suffix),
    explain: (w) => w.endsWith(params.suffix) ? null : `Must end in -${params.suffix}`,
  };
  if (kind === 'contains') return {
    text: `Contains ${params.sub}`, level: 'medium',
    test: (w) => w.includes(params.sub),
    explain: (w) => w.includes(params.sub) ? null : `Must contain ${params.sub}`,
  };
  if (kind === 'noLetter') return {
    text: `${params.n} letters, no ${params.letter}`, level: 'hard',
    test: (w) => w.length === params.n && !w.includes(params.letter),
    explain: (w) => {
      if (w.length !== params.n) return `Needs ${params.n} letters — yours has ${w.length}`;
      if (w.includes(params.letter)) return `Must not contain ${params.letter}`;
      return null;
    },
  };
  if (kind === 'double') return {
    text: 'A word with a double letter', level: 'medium',
    test: (w) => hasDoubleLetter(w),
    explain: (w) => hasDoubleLetter(w) ? null : 'Needs a double letter, like OO or LL',
  };
  if (kind === 'startsEnds') return {
    text: `${params.n} letters, starts with ${params.a}, ends with ${params.b}`, level: 'hard',
    test: (w) => w.length === params.n && w.startsWith(params.a) && w.endsWith(params.b),
    explain: (w) => {
      if (w.length !== params.n) return `Needs ${params.n} letters — yours has ${w.length}`;
      if (!w.startsWith(params.a)) return `Must start with ${params.a}`;
      if (!w.endsWith(params.b)) return `Must end with ${params.b}`;
      return null;
    },
  };
  throw new Error('unknown recipe kind ' + kind);
}

const COMMON_STARTS = ['B', 'C', 'S', 'T', 'M', 'P', 'F', 'H', 'L', 'R'];

// Pick a recipe for the current shift phase: 0 = first minute, 1 = second, 2 = last.
export function pickRecipe(phase, rnd) {
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  if (phase === 0) {
    return pick([
      () => makeRecipe('len', { n: 4 }),
      () => makeRecipe('len', { n: 5 }),
      () => makeRecipe('lenVowels', { n: 5, v: 2 }),
      () => makeRecipe('starts', { letter: pick(COMMON_STARTS) }),
      () => makeRecipe('lenVowels', { n: 4, v: 2 }),
    ])();
  }
  if (phase === 1) {
    return pick([
      () => makeRecipe('len', { n: 6 }),
      () => makeRecipe('lenVowels', { n: 6, v: 2 }),
      () => makeRecipe('ends', { suffix: 'ING' }),
      () => makeRecipe('contains', { sub: 'QU' }),
      () => makeRecipe('double', {}),
      () => makeRecipe('startsEnds', { n: 5, a: 'S', b: 'T' }),
      () => makeRecipe('starts', { letter: pick(COMMON_STARTS) }),
    ])();
  }
  return pick([
    () => makeRecipe('len', { n: 7 }),
    () => makeRecipe('noLetter', { n: 7, letter: 'E' }),
    () => makeRecipe('lenVowels', { n: 7, v: 3 }),
    () => makeRecipe('startsEnds', { n: 6, a: 'C', b: 'E' }),
    () => makeRecipe('ends', { suffix: 'ION' }),
    () => makeRecipe('contains', { sub: 'TH' }),
    () => makeRecipe('double', {}),
  ])();
}

// Can any dictionary word satisfying this recipe be built from these letters?
export function recipeCookable(recipe, letters) {
  const have = {};
  for (const l of letters) have[l] = (have[l] || 0) + 1;
  for (const word of WORDS) {
    const w = word.toUpperCase();
    if (!recipe.test(w)) continue;
    const need = {};
    let ok = true;
    for (const ch of w) {
      need[ch] = (need[ch] || 0) + 1;
      if (need[ch] > (have[ch] || 0)) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

// First dictionary word satisfying the recipe that the pantry can build.
export function findCookableWord(recipe, letters) {
  const have = {};
  for (const l of letters) have[l] = (have[l] || 0) + 1;
  for (const word of WORDS) {
    const w = word.toUpperCase();
    if (!recipe.test(w)) continue;
    const need = {};
    let ok = true;
    for (const ch of w) {
      need[ch] = (need[ch] || 0) + 1;
      if (need[ch] > (have[ch] || 0)) { ok = false; break; }
    }
    if (ok) return w;
  }
  return null;
}
