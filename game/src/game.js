// game.js — Word Kitchen state machine: shift timer, order rail, pantry,
// serving, combo, difficulty ramp, and the end-of-shift result.
// Pure logic: no DOM here, render.js draws this state.
import { WORD_SET, WORDS } from './words.js';
import { pickRecipe, recipeCookable, findCookableWord, makeRecipe } from './recipes.js';

export const SHIFT_SECONDS = 180;
export const PANTRY_SIZE = 12;
export const MAX_ORDERS = 3;
export const MIN_PATIENCE = 25;
export const WRONG_SERVE_PENALTY = 8;
export const EXPIRE_PENALTY = 10;

// Weighted letter bag, roughly English frequency (Scrabble-like).
const LETTER_BAG = 'AAAAAAAAABBCCDDDDEEEEEEEEEEEEFFGGHHIIIIIIIIIJKLLLLMMNNNNNNOOOOOOOOPPQRRRRRRSSSSTTTTTTUUUUVVWWXYYZ';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rankFor(coins) {
  if (coins >= 350) return 'Word Chef Legend';
  if (coins >= 200) return 'Head Chef';
  if (coins >= 100) return 'Sous Chef';
  return 'Line Cook';
}

let nextTileId = 1;
let nextOrderId = 1;

export function drawLetter(rnd) {
  return LETTER_BAG[Math.floor(rnd() * LETTER_BAG.length)];
}

export function newPantry(rnd, count) {
  const tiles = [];
  for (let i = 0; i < count; i++) tiles.push({ id: nextTileId++, letter: drawLetter(rnd) });
  return tiles;
}

export function createKitchen(seed) {
  const rnd = mulberry32(seed);
  return {
    seed, rnd,
    screen: 'start', // start | play | end
    coins: 0, combo: 0, onFire: false,
    served: 0, missed: 0,
    bestDish: null, // { word, pay }
    orders: [],
    pantry: newPantry(rnd, PANTRY_SIZE),
    plate: [], // tile ids, in plated order
    timeLeft: SHIFT_SECONDS,
    elapsed: 0,
    sinceOrder: 0, // seconds since last order arrived
    feedback: { text: '', kind: '' },
    tip: { text: '', key: 0 },
    restockNote: '',
    shakeOrderId: 0,
  };
}

export function pantryLetters(state) {
  return state.pantry.map((t) => t.letter);
}

export function plateWord(state) {
  return state.plate.map((id) => state.pantry.find((t) => t.id === id).letter).join('');
}

// Minutes 0-1 easy, 1-2 medium, 2-3 hard.
export function shiftPhase(state) {
  if (state.elapsed < 60) return 0;
  if (state.elapsed < 120) return 1;
  return 2;
}

export function patienceFor(state) {
  // ~45s early, ~30s late, never below the 25s floor.
  const base = state.elapsed < 60 ? 45 : state.elapsed < 120 ? 36 : 30;
  return Math.max(MIN_PATIENCE, base);
}

export function orderInterval(state) {
  return state.elapsed < 120 ? 18 : 14;
}

export function spawnOrder(state) {
  if (state.orders.length >= MAX_ORDERS) return null;
  const recipe = pickRecipe(shiftPhase(state), state.rnd);
  const patience = patienceFor(state);
  const order = { id: nextOrderId++, recipe, patience, maxPatience: patience };
  state.orders.push(order);
  state.sinceOrder = 0;
  return order;
}

export function refillPantry(state) {
  while (state.pantry.length < PANTRY_SIZE) {
    state.pantry.push({ id: nextTileId++, letter: drawLetter(state.rnd) });
  }
}

// After every serve/reject: at least one open order must be cookable from the
// pantry. If none is, force the pantry to hold the letters of a real word
// that satisfies the first open order (announced to the player), so the
// kitchen can never soft-lock into an uncookable set of tickets.
export function ensureCookable(state) {
  if (state.orders.length === 0) return;
  const letters = pantryLetters(state);
  const anyCookable = state.orders.some((o) => recipeCookable(o.recipe, letters));
  if (anyCookable) return;
  const word = anyWordFor(state.orders[0].recipe);
  if (word) {
    const spots = [...state.pantry.keys()];
    for (const ch of word) {
      const pick = spots.splice(Math.floor(state.rnd() * spots.length), 1)[0];
      state.pantry[pick] = { id: nextTileId++, letter: ch };
    }
  } else {
    for (let i = 0; i < 3 && state.pantry.length > 0; i++) {
      const idx = Math.floor(state.rnd() * state.pantry.length);
      state.pantry[idx] = { id: nextTileId++, letter: drawLetter(state.rnd) };
    }
  }
  state.restockNote = 'Pantry restocked!';
  state.feedback = { text: 'Pantry restocked — fresh letters!', kind: 'good' };
}

// Any dictionary word satisfying a recipe, regardless of the pantry.
function anyWordFor(recipe) {
  for (const word of WORDS) {
    if (recipe.test(word.toUpperCase())) return word.toUpperCase();
  }
  return null;
}

export function startShift(state) {
  state.screen = 'play';
  state.coins = 0; state.combo = 0; state.onFire = false;
  state.served = 0; state.missed = 0; state.bestDish = null;
  state.orders = []; state.plate = [];
  state.timeLeft = SHIFT_SECONDS; state.elapsed = 0; state.sinceOrder = 0;
  state.feedback = { text: '', kind: '' }; state.tip = { text: '', key: 0 };
  state.restockNote = '';
  state.pantry = newPantry(state.rnd, PANTRY_SIZE);
  spawnOrder(state); spawnOrder(state);
  ensureCookable(state);
}

export function plateTile(state, tileId) {
  if (state.screen !== 'play') return false;
  if (state.plate.includes(tileId)) return false;
  if (!state.pantry.some((t) => t.id === tileId)) return false;
  state.plate.push(tileId);
  return true;
}

export function unplateTile(state, tileId) {
  const i = state.plate.indexOf(tileId);
  if (i >= 0) state.plate.splice(i, 1);
}

export function unplateLast(state) {
  state.plate.pop();
}

export function clearPlate(state) {
  state.plate = [];
}

export function plateLetter(state, letter) {
  const tile = state.pantry.find((t) => t.letter === letter && !state.plate.includes(t.id));
  if (tile) plateTile(state, tile.id);
}

// Serve the plated word. Returns { ok, ... } and mutates state.
export function serveWord(state) {
  if (state.screen !== 'play') return { ok: false, reason: 'not playing' };
  const word = plateWord(state);
  if (word.length < 3) {
    state.feedback = { text: 'Plate at least 3 letters!', kind: 'bad' };
    return { ok: false, reason: 'too short' };
  }
  if (!WORD_SET.has(word.toLowerCase())) {
    return rejectServe(state, `“${word}” is not a real word!`);
  }
  const order = state.orders.find((o) => o.recipe.test(word));
  if (!order) {
    const first = state.orders[0];
    const why = first ? first.recipe.explain(word) : 'No open order';
    return rejectServe(state, `No ticket wants “${word}”. ${why || ''}`);
  }
  const base = 10 + 5 * word.length;
  const tip = Math.round(15 * (order.patience / order.maxPatience));
  const mult = state.onFire ? 2 : 1;
  const pay = base + tip * mult;
  state.coins += pay;
  state.served++;
  state.combo++;
  if (state.combo >= 3) state.onFire = true;
  if (!state.bestDish || pay > state.bestDish.pay) state.bestDish = { word, pay };
  state.tip = { text: `+${pay} coins${mult > 1 ? '  ON FIRE x2!' : ''}`, key: state.tip.key + 1 };
  state.feedback = { text: `Served “${word}” — delicious!`, kind: 'good' };
  // Used letters leave the kitchen for good; the plate clears.
  const used = new Set(state.plate);
  state.pantry = state.pantry.filter((t) => !used.has(t.id));
  state.plate = [];
  refillPantry(state);
  state.orders = state.orders.filter((o) => o.id !== order.id);
  spawnOrder(state);
  ensureCookable(state);
  return { ok: true, word, pay, orderId: order.id };
}

function rejectServe(state, message) {
  // Wrong dish costs patience, never letters: the plate returns to the pantry.
  state.plate = [];
  state.combo = 0; state.onFire = false;
  if (state.orders.length > 0) {
    const order = state.orders[0];
    order.patience = Math.max(1, order.patience - WRONG_SERVE_PENALTY);
    state.shakeOrderId = order.id;
  }
  state.feedback = { text: message + ' Try again!', kind: 'bad' };
  ensureCookable(state);
  return { ok: false, reason: 'rejected' };
}

// Advance the clock by dt seconds. Returns 'ended' when the shift finishes.
export function tick(state, dt) {
  if (state.screen !== 'play') return null;
  state.elapsed += dt;
  state.timeLeft = Math.max(0, SHIFT_SECONDS - state.elapsed);
  state.sinceOrder += dt;
  for (const order of state.orders) order.patience = Math.max(0, order.patience - dt);
  const expired = state.orders.filter((o) => o.patience <= 0);
  for (const order of expired) {
    state.orders = state.orders.filter((o) => o.id !== order.id);
    state.coins = Math.max(0, state.coins - EXPIRE_PENALTY);
    state.combo = 0; state.onFire = false; state.missed++;
    state.feedback = { text: `A customer walked out — −${EXPIRE_PENALTY} coins.`, kind: 'bad' };
    spawnOrder(state);
  }
  if (state.orders.length < MAX_ORDERS && state.sinceOrder >= orderInterval(state)) {
    spawnOrder(state);
  }
  // Orders that arrive or replace expired ones must stay cookable too.
  ensureCookable(state);
  if (state.timeLeft <= 0) {
    state.screen = 'end';
    state.plate = [];
    return 'ended';
  }
  return null;
}

// Deterministic showcase states for screenshots (?shot=start|play|end&seed=1).
export function buildShotState(shot, seed) {
  const state = createKitchen(seed || 1);
  if (shot === 'start') {
    state.screen = 'start';
    return state;
  }
  if (shot === 'play') {
    state.screen = 'play';
    state.coins = 86; state.combo = 3; state.onFire = true; state.served = 4;
    state.timeLeft = 97; state.elapsed = 83;
    state.bestDish = { word: 'BAKING', pay: 48 };
    state.orders = [
      { id: 101, recipe: makeRecipeLenVowels(), patience: 31, maxPatience: 36 },
      { id: 102, recipe: makeRecipeEndsIng(), patience: 18, maxPatience: 36 },
      { id: 103, recipe: makeRecipeStartsB(), patience: 24, maxPatience: 36 },
    ];
    const letters = ['B', 'A', 'K', 'I', 'N', 'G', 'E', 'R', 'S', 'T', 'O', 'L'];
    state.pantry = letters.map((letter, i) => ({ id: 1000 + i, letter }));
    state.plate = [1000, 1001, 1002, 1003, 1004, 1005]; // B A K I N G
    state.tip = { text: '+32 coins', key: 1 };
    state.feedback = { text: 'Served “BAKING” — delicious!', kind: 'good' };
    return state;
  }
  // end
  state.screen = 'end';
  state.coins = 214; state.served = 7; state.missed = 1;
  state.bestDish = { word: 'BAKING', pay: 48 };
  state.timeLeft = 0; state.elapsed = SHIFT_SECONDS;
  return state;
}

function makeRecipeLenVowels() { return makeRecipe('lenVowels', { n: 5, v: 2 }); }
function makeRecipeEndsIng() { return makeRecipe('ends', { suffix: 'ING' }); }
function makeRecipeStartsB() { return makeRecipe('starts', { letter: 'B' }); }

// Test helper: a real dictionary word the pantry can build but no open
// order accepts (for the no-match rejection path).
export function firstNonMatchingWord(state) {
  const letters = pantryLetters(state);
  const have = {};
  for (const l of letters) have[l] = (have[l] || 0) + 1;
  for (const word of WORDS) {
    const w = word.toUpperCase();
    if (state.orders.some((o) => o.recipe.test(w))) continue;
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

// Test helper: a word the first open order accepts, buildable from the pantry.
export function firstServableWord(state) {
  const letters = pantryLetters(state);
  for (const order of state.orders) {
    const word = findCookableWord(order.recipe, letters);
    if (word) return { word, orderId: order.id };
  }
  return null;
}
