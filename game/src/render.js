// render.js — draws the kitchen state into the DOM: order rail, pantry,
// plate, HUD, feedback, and the start / end overlays. No game logic here.
import { rankFor, plateWord, SWAP_COST, SWAP_COUNT } from './game.js';
import { payRange, speedTip } from './recipes.js';

let lastTipKey = 0;

function el(id) { return document.getElementById(id); }

function fmtClock(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function patienceColor(frac) {
  if (frac > 0.5) return '#2e933c';
  if (frac > 0.25) return '#d4a017';
  return '#e4572e';
}

export function render(state) {
  el('coinNum').textContent = state.coins;
  el('clock').textContent = fmtClock(state.timeLeft);
  el('timerFill').style.width = `${(state.timeLeft / 180) * 100}%`;
  el('timerFill').style.background = state.timeLeft < 30 ? '#e4572e' : '#2e933c';

  const combo = el('combo');
  if (state.onFire) {
    combo.textContent = `🔥 ON FIRE x2 · ${state.combo} in a row`;
    combo.classList.add('on');
  } else if (state.combo >= 2) {
    combo.textContent = `Combo x${state.combo} — one more for ON FIRE!`;
    combo.classList.remove('on');
  } else {
    combo.textContent = '';
    combo.classList.remove('on');
  }

  // Order rail.
  const rail = el('orders');
  rail.innerHTML = '';
  for (const order of state.orders) {
    const frac = order.patience / order.maxPatience;
    const range = payRange(order.recipe);
    const angry = order.angryUntil && order.angryUntil > state.elapsed;
    const tipNow = speedTip(frac, state.onFire);
    const card = document.createElement('div');
    card.className = 'ticket' + (state.shakeOrderId === order.id ? ' shake' : '') + (angry ? ' angry' : '');
    card.innerHTML =
      `<div class="num">TICKET #${order.id}</div>` +
      (angry ? '<div class="angryBadge" title="Angry customer — patience draining fast!">!</div>' : '') +
      `<div class="recipe">${order.recipe.text}</div>` +
      `<div class="pay">Pays ${range.min}–${range.max} coins + speed tip</div>` +
      `<div class="pbar"><div class="pfill" style="width:${Math.round(frac * 100)}%;background:${patienceColor(frac)}"></div></div>` +
      `<div class="ptext">${Math.ceil(order.patience)}s left · Tip now +${tipNow}${angry ? ' · 😠 ANGRY — draining 1.5x!' : ''}</div>`;
    rail.appendChild(card);
  }
  if (state.orders.length === 0) {
    rail.innerHTML = '<div class="ticket"><div class="recipe">No orders right now…</div><div class="ptext">The next customer is on their way.</div></div>';
  }

  // Plate.
  const plate = el('plate');
  plate.innerHTML = '';
  const word = plateWord(state);
  if (word === '') {
    plate.innerHTML = '<span class="empty">Plate your word here…</span>';
  } else {
    for (const tileId of state.plate) {
      const tile = state.pantry.find((t) => t.id === tileId);
      const span = document.createElement('span');
      span.className = 'tile';
      span.textContent = tile.letter;
      span.dataset.tileId = tile.id;
      span.dataset.where = 'plate';
      plate.appendChild(span);
    }
  }

  // Pantry: only tiles not currently plated.
  const pantry = el('pantry');
  pantry.innerHTML = '';
  for (const tile of state.pantry) {
    if (state.plate.includes(tile.id)) continue;
    const span = document.createElement('span');
    span.className = 'tile';
    span.textContent = tile.letter;
    span.dataset.tileId = tile.id;
    span.dataset.where = 'pantry';
    pantry.appendChild(span);
  }

  // Swap button: costs 5 coins, free once per shift when broke. SWAP replaces
  // 3 loose (unplated) pantry tiles, so it needs at least 3 of them to run.
  const swapBtn = el('swapBtn');
  const freeSwap = state.coins < SWAP_COST && !state.freeSwapUsed;
  const loose = state.pantry.filter((t) => !state.plate.includes(t.id)).length;
  const canSwap = state.screen === 'play' && loose >= SWAP_COUNT && (freeSwap || state.coins >= SWAP_COST);
  swapBtn.disabled = !canSwap;
  swapBtn.textContent = freeSwap
    ? `SWAP ${3} LETTERS (FREE!)`
    : `SWAP ${3} LETTERS (−${SWAP_COST})`;
  el('pantryNote').textContent = state.restockNote || '';

  // Feedback + tip banner (animate only when a new tip lands).
  const fb = el('feedback');
  fb.textContent = state.feedback.text;
  fb.className = state.feedback.kind === 'good' ? 'good' : state.feedback.kind === 'bad' ? 'bad' : '';
  const tip = el('tipBanner');
  if (state.tip.key !== lastTipKey) {
    lastTipKey = state.tip.key;
    tip.textContent = state.tip.text;
    tip.classList.remove('pop');
    void tip.offsetWidth; // restart the rise animation
    tip.classList.add('pop');
  } else if (!state.tip.text) {
    tip.textContent = '';
  }

  // Overlays.
  el('startScreen').classList.toggle('hidden', state.screen !== 'start');
  el('endScreen').classList.toggle('hidden', state.screen !== 'end');
  if (state.screen === 'end') {
    el('endCoins').textContent = `${state.coins} coins`;
    el('endRank').textContent = `Rank: ${rankFor(state.coins)}`;
    el('endServed').textContent = `Dishes served: ${state.served} · Customers lost: ${state.missed}`;
    el('endBest').textContent = state.bestDish
      ? `Best dish: “${state.bestDish.word}” for +${state.bestDish.pay} coins`
      : 'Best dish: none yet — the kitchen awaits!';
    el('endMissed').textContent = state.coins >= 200
      ? 'The regulars are already asking for you by name.'
      : 'Tip: serve fast — patience pays the biggest tips.';
  }
}
