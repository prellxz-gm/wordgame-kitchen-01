// main.js — boots Word Kitchen: wires clicks + keyboard, runs the shift
// clock, and renders deterministic showcase states for ?shot= screenshots.
import {
  createKitchen, startShift, plateTile, unplateTile, unplateLast,
  clearPlate, plateLetter, serveWord, tick, buildShotState, swapPantry,
  firstServableWord, firstNonMatchingWord,
} from './game.js';
import { payParts, payRange, rareBonus } from './recipes.js';
import { WORDS } from './words.js';
import { render } from './render.js';

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const seed = Number(params.get('seed') || '1') || 1;

const state = shot ? buildShotState(shot, seed) : createKitchen((Date.now() % 100000) | 0);
if (shot) document.body.classList.add('shot');
render(state);

// Test hook: the scripted playtest drives the game through this handle.
// Exposed only when ?test=1 is in the URL, so players never see it.
if (params.has('test')) {
  window.__kitchen = { state, serveWord, swapPantry, payParts, payRange, rareBonus, WORDS, render, createKitchen, firstServableWord, firstNonMatchingWord, startShift, tick };
}

// --- input: click a tile to plate it, click a plated tile to return it ---
document.getElementById('pantry').addEventListener('click', (e) => {
  const tile = e.target.closest('[data-tile-id]');
  if (!tile) return;
  if (plateTile(state, Number(tile.dataset.tileId))) render(state);
});
document.getElementById('plate').addEventListener('click', (e) => {
  const tile = e.target.closest('[data-tile-id]');
  if (!tile) return;
  unplateTile(state, Number(tile.dataset.tileId));
  render(state);
});
document.getElementById('serveBtn').addEventListener('click', () => {
  serveWord(state);
  render(state);
});
document.getElementById('clearBtn').addEventListener('click', () => {
  clearPlate(state);
  render(state);
});
document.getElementById('swapBtn').addEventListener('click', () => {
  swapPantry(state);
  render(state);
});
document.getElementById('startBtn').addEventListener('click', () => {
  startShift(state);
  render(state);
});
document.getElementById('againBtn').addEventListener('click', () => {
  startShift(state);
  render(state);
});

// --- keyboard: type letters to plate, Backspace removes, Enter serves ---
document.addEventListener('keydown', (e) => {
  if (state.screen === 'start' && (e.key === 'Enter' || e.key === ' ')) {
    startShift(state); render(state); return;
  }
  if (state.screen === 'end' && (e.key === 'r' || e.key === 'R' || e.key === 'Enter')) {
    startShift(state); render(state); return;
  }
  if (state.screen !== 'play') return;
  if (e.key === 'R') {
    // Capital R (Shift+R) restarts the shift; lowercase r types the letter R.
    startShift(state);
    render(state);
  } else if (/^[a-zA-Z]$/.test(e.key)) {
    plateLetter(state, e.key.toUpperCase());
    render(state);
  } else if (e.key === 'Backspace') {
    unplateLast(state);
    render(state);
  } else if (e.key === 'Enter') {
    serveWord(state);
    render(state);
  }
});

// --- shift clock: 4 ticks a second while playing (not in ?shot= mode) ---
if (!shot) {
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    if (state.screen === 'play') tick(state, dt);
    render(state); // always render: the tick that ends the shift must draw the end screen
  }, 250);
}
