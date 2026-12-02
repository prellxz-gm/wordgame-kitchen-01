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

// A recipe: { text, level, minLen, test(word), explain(word) }.
// explain returns null when the word satisfies the recipe, else a short reason.
// minLen = the shortest word that can satisfy the recipe; the dish base pay
// is computed from it (10 + 5*minLen + level bonus), never a fixed string.
export function makeRecipe(kind, params) {
  if (kind === 'len') return {
    text: `${params.n} letters`, level: params.n <= 5 ? 'easy' : 'medium', minLen: params.n,
    test: (w) => w.length === params.n,
    explain: (w) => w.length === params.n ? null : `Needs ${params.n} letters — yours has ${w.length}`,
  };
  if (kind === 'lenVowels') return {
    text: `${params.n} letters, ${params.v}+ vowels`, level: 'easy', minLen: params.n,
    test: (w) => w.length === params.n && countVowels(w) >= params.v,
    explain: (w) => {
      if (w.length !== params.n) return `Needs ${params.n} letters — yours has ${w.length}`;
      if (countVowels(w) < params.v) return `Needs ${params.v}+ vowels — yours has ${countVowels(w)}`;
      return null;
    },
  };
  if (kind === 'starts') return {
    text: `Starts with ${params.letter}`, level: 'easy', minLen: 3,
    test: (w) => w.startsWith(params.letter),
    explain: (w) => w.startsWith(params.letter) ? null : `Must start with ${params.letter} — yours starts with ${w[0]}`,
  };
  if (kind === 'ends') return {
    text: `Ends in -${params.suffix}`, level: 'medium', minLen: Math.max(3, params.suffix.length),
    test: (w) => w.endsWith(params.suffix),
    explain: (w) => w.endsWith(params.suffix) ? null : `Must end in -${params.suffix}`,
  };
  if (kind === 'contains') return {
    text: `Contains ${params.sub}`, level: 'medium', minLen: Math.max(3, params.sub.length),
    test: (w) => w.includes(params.sub),
    explain: (w) => w.includes(params.sub) ? null : `Must contain ${params.sub}`,
  };
  if (kind === 'noLetter') return {
    text: `${params.n} letters, no ${params.letter}`, level: 'hard', minLen: params.n,
    test: (w) => w.length === params.n && !w.includes(params.letter),
    explain: (w) => {
      if (w.length !== params.n) return `Needs ${params.n} letters — yours has ${w.length}`;
      if (w.includes(params.letter)) return `Must not contain ${params.letter}`;
      return null;
    },
  };
  if (kind === 'double') return {
    text: 'A word with a double letter', level: 'medium', minLen: 3,
    test: (w) => hasDoubleLetter(w),
    explain: (w) => hasDoubleLetter(w) ? null : 'Needs a double letter, like OO or LL',
  };
  if (kind === 'startsEnds') return {
    text: `${params.n} letters, starts with ${params.a}, ends with ${params.b}`, level: 'hard', minLen: params.n,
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

// --- Word-quality pay -------------------------------------------------------
// Serve pay scales with the WORD, not just the ticket:
//   pay = dish + length bonus + rare-letter bonus + speed tip (x2 when ON FIRE)
//   dish   = 10 + 5 * recipe minLen + level bonus (easy 0, medium 5, hard 10)
//   length = +5 per letter over 5
//   rare   = Q/Z/J/X +4 each, K/V/W/Y +2 each
//   tip    = round(15 * remaining patience fraction), doubled when ON FIRE
// The ticket's displayed "Pays X–Y" range is computed from this same formula:
//   min/max = the lowest/highest total of payParts(recipe, word, 0, false)
//   over every dictionary word satisfying the recipe (tip 0 in the scan;
//   the live speed tip is extra, hence "+ speed tip" on the line).
// Every serve is floored at the displayed minimum, so a ticket can never pay
// less than it promises.

export const RARE4 = 'QZJX'; // +4 each
export const RARE2 = 'KVWY'; // +2 each

export function rareBonus(word) {
  let n = 0;
  for (const ch of word) {
    if (RARE4.includes(ch)) n += 4;
    else if (RARE2.includes(ch)) n += 2;
  }
  return n;
}

export function recipeBase(recipe) {
  const levelBonus = recipe.level === 'hard' ? 10 : recipe.level === 'medium' ? 5 : 0;
  return 10 + 5 * recipe.minLen + levelBonus;
}

export function lengthBonus(word) {
  return 5 * Math.max(0, word.length - 5);
}

export function speedTip(patienceFrac, onFire) {
  const raw = Math.round(15 * Math.max(0, Math.min(1, patienceFrac)));
  return onFire ? raw * 2 : raw;
}

// Full pay breakdown for serving `word` on `recipe`.
export function payParts(recipe, word, patienceFrac, onFire) {
  const dish = recipeBase(recipe);
  const length = lengthBonus(word);
  const rare = rareBonus(word);
  const tip = speedTip(patienceFrac, onFire);
  return { dish, length, rare, tip, total: dish + length + rare + tip };
}

export function payBreakdownText(word, parts) {
  const segs = [`dish ${parts.dish}`];
  if (parts.length > 0) segs.push(`length ${parts.length}`);
  if (parts.rare > 0) segs.push(`rare ${parts.rare}`);
  segs.push(`tip ${parts.tip}`);
  return `${word} +${parts.total}: ${segs.join(' + ')}`;
}

const rangeCache = new Map();

// { min, max } pay range for a recipe: the true min/max totals, found by
// scanning payParts(recipe, word, 0, false) over every dictionary word
// satisfying the recipe (tip 0 in the scan — the live tip is extra).
export function payRange(recipe) {
  const key = recipe.text;
  if (rangeCache.has(key)) return rangeCache.get(key);
  let min = Infinity;
  let max = -Infinity;
  for (const w of WORDS) {
    const word = w.toUpperCase();
    if (!recipe.test(word)) continue;
    const total = payParts(recipe, word, 0, false).total;
    if (total < min) min = total;
    if (total > max) max = total;
  }
  if (max < 0) { min = recipeBase(recipe); max = min; } // no satisfying word
  const range = { min, max };
  rangeCache.set(key, range);
  return range;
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
