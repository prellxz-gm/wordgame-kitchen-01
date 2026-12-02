// game.js — Word Kitchen state machine: shift timer, order rail, pantry,
// serving, combo, difficulty ramp, and the end-of-shift result.
// Pure logic: no DOM here, render.js draws this state.
import { WORD_SET, WORDS } from './words.js';
import { pickRecipe, recipeCookable, findCookableWord, makeRecipe, payParts, payRange, payBreakdownText, speedTip } from './recipes.js';

export const SHIFT_SECONDS = 180;
export const PANTRY_SIZE = 12;
export const MAX_ORDERS = 3;
export const MIN_PATIENCE = 25;
export const WRONG_SERVE_PENALTY = 8;
export const EXPIRE_PENALTY = 10;
export const SWAP_COST = 5;
export const SWAP_COUNT = 3;
export const ANGER_SECONDS = 5;
export const ANGER_DRAIN = 1.5;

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
    angryOrderId: 0,
    freeSwapUsed: false,
    swaps: 0,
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
  state.angryOrderId = 0; state.freeSwapUsed = false; state.swaps = 0;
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
  // Word-quality pay: the dish scales with the WORD (length + rare letters),
  // not just the ticket. ON FIRE doubles the speed tip only. The serve is
  // floored at the ticket's displayed minimum, so the promise can never lie.
  const wasOnFire = state.onFire;
  const parts = payParts(order.recipe, word, order.patience / order.maxPatience, wasOnFire);
  const floor = payRange(order.recipe).min;
  // Defensive assertion only: the total is ≥ dish by construction, so this floor never changes a real pay.
  const pay = Math.max(parts.total, floor);
  const breakdown = payBreakdownText(word, { ...parts, total: pay });
  state.coins += pay;
  state.served++;
  state.combo++;
  if (state.combo >= 3) state.onFire = true;
  if (!state.bestDish || pay > state.bestDish.pay) state.bestDish = { word, pay };
  state.tip = { text: `+${pay} coins${wasOnFire ? '  ON FIRE x2!' : ''}`, key: state.tip.key + 1 };
  // Used letters leave the kitchen for good; the plate clears.
  const used = new Set(state.plate);
  state.pantry = state.pantry.filter((t) => !used.has(t.id));
  state.plate = [];
  refillPantry(state);
  state.restockNote = 'Pantry refilled with fresh letters!';
  state.orders = state.orders.filter((o) => o.id !== order.id);
  spawnOrder(state);
  ensureCookable(state);
  // The serve breakdown is the feedback the player just earned, so say it
  // last — even when ensureCookable had to restock the pantry (its note
  // still shows in the pantry line below the tiles).
  state.feedback = { text: `Served ${breakdown} — delicious!`, kind: 'good' };
  return { ok: true, word, pay, parts, orderId: order.id };
}

function rejectServe(state, message) {
  // Wrong dish costs patience, never letters: the plate returns to the pantry.
  // The customer is visibly ANGRY: the ticket flashes red and its patience
  // drains 1.5x for 5 seconds — the start-screen rule made literally true.
  state.plate = [];
  state.combo = 0; state.onFire = false;
  if (state.orders.length > 0) {
    const order = state.orders[0];
    order.patience = Math.max(1, order.patience - WRONG_SERVE_PENALTY);
    order.angryUntil = state.elapsed + ANGER_SECONDS;
    state.shakeOrderId = order.id;
    state.angryOrderId = order.id;
  }
  ensureCookable(state);
  // Feedback last — same reorder as serveWord: a restock must not
  // overwrite the rejection the player just earned.
  state.feedback = { text: message + ' Try again!', kind: 'bad' };
  return { ok: false, reason: 'rejected' };
}

// SWAP 3 LETTERS: replace 3 random unplated pantry tiles with fresh ones.
// Costs 5 coins; one free swap per shift when the player has fewer than 5
// coins, so the player is never stuck. Returns { ok, free, cost }.
export function swapPantry(state) {
  if (state.screen !== 'play') return { ok: false, reason: 'not playing' };
  const free = state.coins < SWAP_COST && !state.freeSwapUsed;
  if (!free && state.coins < SWAP_COST) return { ok: false, reason: 'not enough coins' };
  const loose = state.pantry.filter((t) => !state.plate.includes(t.id));
  const count = Math.min(SWAP_COUNT, loose.length);
  for (let i = 0; i < count; i++) {
    const pick = loose.splice(Math.floor(state.rnd() * loose.length), 1)[0];
    const idx = state.pantry.findIndex((t) => t.id === pick.id);
    state.pantry[idx] = { id: nextTileId++, letter: drawLetter(state.rnd) };
  }
  const cost = free ? 0 : SWAP_COST;
  if (free) state.freeSwapUsed = true;
  else state.coins -= SWAP_COST;
  state.swaps++;
  state.restockNote = free
    ? 'Free swap used — 3 fresh letters!'
    : `Swapped 3 letters (−${SWAP_COST} coins) — pantry refilled!`;
  ensureCookable(state);
  return { ok: true, free, cost, swapped: count };
}

// Advance the clock by dt seconds. Returns 'ended' when the shift finishes.
export function tick(state, dt) {
  if (state.screen !== 'play') return null;
  state.elapsed += dt;
  state.timeLeft = Math.max(0, SHIFT_SECONDS - state.elapsed);
  state.sinceOrder += dt;
  for (const order of state.orders) {
    // An angry customer drains patience 1.5x for 5 seconds after a wrong dish.
    const drain = order.angryUntil && order.angryUntil > state.elapsed ? ANGER_DRAIN : 1;
    order.patience = Math.max(0, order.patience - dt * drain);
  }
  const expired = state.orders.filter((o) => o.patience <= 0);
  for (const order of expired) {
    state.orders = state.orders.filter((o) => o.id !== order.id);
    state.coins = Math.max(0, state.coins - EXPIRE_PENALTY);
    state.combo = 0; state.onFire = false; state.missed++;
    spawnOrder(state);
  }
  if (state.orders.length < MAX_ORDERS && state.sinceOrder >= orderInterval(state)) {
    spawnOrder(state);
  }
  // Orders that arrive or replace expired ones must stay cookable too.
  ensureCookable(state);
  // Feedback last — same reorder as serveWord: a restock must not
  // overwrite the walk-out the player just saw.
  if (expired.length > 0) {
    state.feedback = { text: `A customer walked out — −${EXPIRE_PENALTY} coins.`, kind: 'bad' };
  }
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
    state.bestDish = { word: 'BAKING', pay: 59 };
    // Staged composite: the plate shows BAKING ready to serve on the
    // ends-ING ticket while the feedback/banner show the serve result.
    // Every number checks out under the pay formula: dish 30 is the
    // ends-ING base (also the ticket's displayed minimum) + length 5 (6
    // letters) + rare 2 (K) + tip 22, where tip 22 = round(15*26/36) = 11
    // x2 ON FIRE; total 59. The ticket's live "Tip now +22" agrees, from
    // the same 26/36 patience.
    state.orders = [
      { id: 101, recipe: makeRecipeLenVowels(), patience: 31, maxPatience: 36 },
      { id: 102, recipe: makeRecipeEndsIng(), patience: 26, maxPatience: 36 },
      { id: 103, recipe: makeRecipeStartsB(), patience: 24, maxPatience: 36 },
    ];
    const letters = ['B', 'A', 'K', 'I', 'N', 'G', 'E', 'R', 'S', 'T', 'O', 'L'];
    state.pantry = letters.map((letter, i) => ({ id: 1000 + i, letter }));
    state.plate = [1000, 1001, 1002, 1003, 1004, 1005]; // B A K I N G
    state.tip = { text: '+59 coins', key: 1 };
    state.feedback = { text: 'Served BAKING +59: dish 30 + length 5 + rare 2 + tip 22 — delicious!', kind: 'good' };
    return state;
  }
  // end
  state.screen = 'end';
  state.coins = 214; state.served = 7; state.missed = 1;
  state.bestDish = { word: 'BAKING', pay: 59 };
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
