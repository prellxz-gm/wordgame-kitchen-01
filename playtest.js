// playtest.js — scripted Playwright playthrough of Word Kitchen.
// Serves the game over HTTP, drives a full loop, and asserts the brief's
// review-focus behaviours. Run: node playtest.js [shot-seconds]
const { chromium } = require('/home/hatch/workspace/tools/makefun-tools/node_modules/playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const GAME_DIR = '/home/hatch/workspace/wordgame-kitchen-01/game';
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail: detail || '' });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

(async () => {
  const server = http.createServer((req, res) => {
    const p = path.join(GAME_DIR, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!p.startsWith(GAME_DIR) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
      res.writeHead(404); return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/index.html?test=1`;

  const browser = await chromium.launch({ executablePath: SHELL });
  const page = await browser.newPage({ viewport: { width: 1024, height: 640 } });
  const errors = [];
  const requests = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('request', (r) => requests.push(r.url()));

  // 0. window.__kitchen is exposed only with ?test=1.
  const plainPage = await browser.newPage();
  await plainPage.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'networkidle' });
  check('test hook hidden without ?test=1', await plainPage.evaluate(() => typeof window.__kitchen === 'undefined'));
  await plainPage.close();

  // 1. Load + start screen.
  await page.goto(base, { waitUntil: 'networkidle' });
  check('start screen visible', await page.locator('#startScreen:not(.hidden)').count() === 1);
  check('how-to-play rules present', (await page.locator('#startScreen ol li').count()) === 4);
  const controlsText = await page.locator('#startScreen .controls').textContent();
  check('controls line states typing', /Type letters/.test(controlsText), controlsText);
  const ranksText = await page.locator('#startScreen .ranks').textContent();
  check('rank targets on start screen', /Head Chef at 200/.test(ranksText) && /Word Chef Legend at 350/.test(ranksText), ranksText);
  await page.click('#startBtn');
  await page.waitForTimeout(500);
  check('shift starts, 2 orders on rail', (await page.locator('.ticket').count()) >= 2);
  check('pantry has 12 tiles', (await page.locator('#pantry .tile').count()) === 12);

  // 1b. Typing a pantry letter plates it (keyboard input works).
  const typed = await page.evaluate(() => {
    const k = window.__kitchen;
    return k.state.pantry.find((t) => !k.state.plate.includes(t.id)).letter;
  });
  await page.keyboard.press(typed.toLowerCase());
  await page.waitForTimeout(200);
  const plateAfterType = await page.evaluate(() => {
    const k = window.__kitchen;
    return { count: k.state.plate.length, word: k.state.plate.map((id) => k.state.pantry.find((t) => t.id === id).letter).join('') };
  });
  check('typing a letter plates it from the pantry', plateAfterType.count === 1 && plateAfterType.word === typed, JSON.stringify(plateAfterType));
  // Backspace removes it again.
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(200);
  check('Backspace removes the plated letter', (await page.evaluate(() => window.__kitchen.state.plate.length)) === 0);
  // Capital R (Shift+R) restarts the shift mid-play.
  await page.keyboard.press('R');
  await page.waitForTimeout(200);
  const afterR = await page.evaluate(() => {
    const k = window.__kitchen;
    return { screen: k.state.screen, coins: k.state.coins, elapsed: Math.round(k.state.elapsed) };
  });
  check('Shift+R restarts the shift', afterR.screen === 'play' && afterR.coins === 0 && afterR.elapsed === 0, JSON.stringify(afterR));

  // 1c. (c) Every ticket's displayed "Pays X–Y" range matches the formula.
  const ranges = await page.evaluate(() => {
    const k = window.__kitchen;
    return k.state.orders.map((o) => {
      const r = k.payRange(o.recipe);
      return { text: o.recipe.text, min: r.min, max: r.max };
    });
  });
  const payTexts = await page.locator('.ticket .pay').allTextContents();
  let rangeOk = payTexts.length === ranges.length;
  let rangeDetail = '';
  payTexts.forEach((t, i) => {
    const m = t.match(/Pays (\d+)–(\d+) coins/);
    if (!m || Number(m[1]) !== ranges[i].min || Number(m[2]) !== ranges[i].max) {
      rangeOk = false;
      rangeDetail += ` [${t} vs ${ranges[i].min}–${ranges[i].max}]`;
    }
  });
  check('ticket Pays range matches formula min/max', rangeOk, `${JSON.stringify(ranges)}${rangeDetail}`);
  check('ticket shows live Tip now value', (await page.locator('.ticket .ptext').first().textContent()).includes('Tip now +'), await page.locator('.ticket .ptext').first().textContent());

  // 2. Serve a correct order via keyboard, using the test hook to find a word.
  const served = await page.evaluate(() => {
    const k = window.__kitchen;
    const hit = k.firstServableWord(k.state);
    if (!hit) return null;
    for (const ch of hit.word) {
      const tile = k.state.pantry.find((t) => t.letter === ch && !k.state.plate.includes(t.id));
      if (!tile) return { word: hit.word, missing: ch };
      k.state.plate.push(tile.id);
    }
    const before = k.state.coins;
    const res = k.serveWord(k.state);
    k.render(k.state); // draw the breakdown feedback into the DOM
    return { word: hit.word, ok: res.ok, pay: res.pay, before, after: k.state.coins };
  });
  check('correct serve accepted', served && served.ok === true, JSON.stringify(served));
  check('coins increased by pay', served && served.after === served.before + served.pay, `${served.before} -> ${served.after} (+${served.pay})`);
  check('serve feedback shows the pay breakdown', (await page.locator('#feedback').textContent()).includes('dish '), await page.locator('#feedback').textContent());

  // 2b. (a) A rare-letter word pays strictly more than a common-letter word
  // of the same length on the same ticket (pure formula + one live serve).
  const rareVsCommon = await page.evaluate(() => {
    const k = window.__kitchen;
    const recipe = k.state.orders[0].recipe;
    const byLen = {};
    for (const w of k.WORDS) {
      const word = w.toUpperCase();
      if (!recipe.test(word)) continue;
      const rare = k.rareBonus(word) > 0;
      const bucket = byLen[word.length] || (byLen[word.length] = {});
      if (rare && !bucket.rare) bucket.rare = word;
      if (!rare && !bucket.common) bucket.common = word;
      if (bucket.rare && bucket.common) break;
    }
    const len = Object.keys(byLen).find((l) => byLen[l].rare && byLen[l].common);
    if (!len) return { found: false };
    const { rare, common } = byLen[len];
    const frac = 0.5;
    const pRare = k.payParts(recipe, rare, frac, false);
    const pCommon = k.payParts(recipe, common, frac, false);
    return { found: true, recipe: recipe.text, len: Number(len), rare, common, payRare: pRare.total, payCommon: pCommon.total, rareBonus: pRare.rare };
  });
  check('rare-letter word pays more than common word, same length/ticket',
    rareVsCommon.found && rareVsCommon.payRare > rareVsCommon.payCommon, JSON.stringify(rareVsCommon));
  // Live-serve the rare word on a forced pantry and check the exact pay.
  const liveRare = await page.evaluate((rareWord) => {
    const k = window.__kitchen;
    if (!rareWord) return { skipped: true };
    // Force the pantry to hold exactly the rare word's letters (+ fillers).
    const letters = [...rareWord];
    while (letters.length < 12) letters.push('E');
    k.state.pantry = letters.map((letter, i) => ({ id: 5000 + i, letter }));
    k.state.plate = [];
    const order = k.state.orders.find((o) => o.recipe.test(rareWord));
    if (!order) return { skipped: true, why: 'no order accepts ' + rareWord };
    const frac = order.patience / order.maxPatience;
    const expected = k.payParts(order.recipe, rareWord, frac, k.state.onFire);
    for (const ch of rareWord) {
      const tile = k.state.pantry.find((t) => t.letter === ch && !k.state.plate.includes(t.id));
      if (tile) k.state.plate.push(tile.id);
    }
    const before = k.state.coins;
    const res = k.serveWord(k.state);
    return { word: rareWord, ok: res.ok, pay: res.pay, expected: expected.total, min: k.payRange(order.recipe).min, before, after: k.state.coins };
  }, rareVsCommon.found ? rareVsCommon.rare : null);
  if (liveRare.skipped) {
    console.log('   live rare serve skipped:', liveRare.why || '');
  } else {
    check('live rare-word serve pays exactly the formula total', liveRare.ok && liveRare.pay === liveRare.expected, JSON.stringify(liveRare));
    check('live rare-word serve pays >= displayed minimum', liveRare.pay >= liveRare.min, `pay ${liveRare.pay} >= min ${liveRare.min}`);
  }

  // 3. Fake word rejected, letters return, order stays open, patience drops.
  const fake = await page.evaluate(() => {
    const k = window.__kitchen;
    const before = { pantry: k.state.pantry.length, orders: k.state.orders.length, patience: k.state.orders[0] ? k.state.orders[0].patience : 0 };
    // Plate letters spelling a non-word: ZXQ (letters may not exist; force-plate by id)
    const letters = k.state.pantry.filter((t) => !k.state.plate.includes(t.id)).slice(0, 4);
    for (const t of letters) k.state.plate.push(t.id);
    const word = letters.map((t) => t.letter).join('');
    const res = k.serveWord(k.state);
    const after = { pantry: k.state.pantry.length, plate: k.state.plate.length, orders: k.state.orders.length, patience: k.state.orders[0] ? k.state.orders[0].patience : 0 };
    return { word, res, before, after };
  });
  check('fake word rejected', fake.res && fake.res.ok === false, JSON.stringify(fake.word));
  check('letters return to pantry (plate empty)', fake.after.plate === 0);
  check('pantry count unchanged after reject', fake.after.pantry === fake.before.pantry, `${fake.before.pantry} -> ${fake.after.pantry}`);
  check('order stays open after reject', fake.after.orders === fake.before.orders);
  check('order loses patience on reject', fake.after.patience < fake.before.patience, `${fake.before.patience.toFixed(1)} -> ${fake.after.patience.toFixed(1)}`);

  // 3b. (e) Wrong dish shows a visible anger state: red flash + "!" badge,
  // and the ticket's patience drains 1.5x for 5 seconds, then back to 1x.
  await page.waitForTimeout(300); // let the render loop draw the anger state
  check('angry ticket gets the red anger class', (await page.locator('.ticket.angry').count()) >= 1);
  check('angry ticket shows the "!" badge', (await page.locator('.angryBadge').count()) >= 1);
  check('angry ticket text says ANGRY', (await page.locator('.ticket.angry .ptext').first().textContent()).includes('ANGRY'));
  const drain = await page.evaluate(() => {
    const k = window.__kitchen;
    const order = k.state.orders.find((o) => o.id === k.state.angryOrderId) || k.state.orders[0];
    if (!order) return { skipped: true };
    const p0 = order.patience;
    k.tick(k.state, 2); // 2s while angry -> ~3.0 drained
    const angryDrop = p0 - order.patience;
    k.tick(k.state, 5); // anger (5s window) expires during this
    const p1 = order.patience;
    k.tick(k.state, 1); // 1s calm -> ~1.0 drained
    const calmDrop = p1 - order.patience;
    return { angryDrop: +angryDrop.toFixed(2), calmDrop: +calmDrop.toFixed(2) };
  });
  check('angry patience drains 1.5x for 5s', drain.angryDrop >= 2.8 && drain.angryDrop <= 3.2, JSON.stringify(drain));
  check('patience drain returns to 1x after anger ends', drain.calmDrop >= 0.9 && drain.calmDrop <= 1.1, JSON.stringify(drain));

  // 3c. (d) SWAP 3 LETTERS replaces 3 tiles and charges 5 coins;
  // one free swap per shift when coins < 5.
  const swapFree = await page.evaluate(() => {
    const k = window.__kitchen;
    k.state.coins = 0; k.state.freeSwapUsed = false;
    k.render(k.state);
    return { coins: k.state.coins, disabled: document.getElementById('swapBtn').disabled, label: document.getElementById('swapBtn').textContent };
  });
  check('swap is FREE and enabled when broke (first swap)', !swapFree.disabled && /FREE/.test(swapFree.label), JSON.stringify(swapFree));
  const swapFreeRun = await page.evaluate(() => {
    const k = window.__kitchen;
    const beforeIds = new Set(k.state.pantry.map((t) => t.id));
    const beforeCoins = k.state.coins;
    const res = k.swapPantry(k.state);
    const afterIds = k.state.pantry.map((t) => t.id);
    const changed = afterIds.filter((id) => !beforeIds.has(id)).length;
    return { res, changed, coins: k.state.coins, beforeCoins, pantry: k.state.pantry.length, freeSwapUsed: k.state.freeSwapUsed, note: k.state.restockNote };
  });
  check('free swap replaces 3 letters, charges 0', swapFreeRun.res.ok && swapFreeRun.res.free && swapFreeRun.changed === 3 && swapFreeRun.coins === 0 && swapFreeRun.pantry === 12, JSON.stringify(swapFreeRun));
  const swapPaid = await page.evaluate(() => {
    const k = window.__kitchen;
    k.state.coins = 20;
    const beforeIds = new Set(k.state.pantry.map((t) => t.id));
    const res = k.swapPantry(k.state);
    const afterIds = k.state.pantry.map((t) => t.id);
    const changed = afterIds.filter((id) => !beforeIds.has(id)).length;
    return { res, changed, coins: k.state.coins, pantry: k.state.pantry.length };
  });
  check('paid swap replaces 3 letters and charges 5 coins', swapPaid.res.ok && !swapPaid.res.free && swapPaid.changed === 3 && swapPaid.coins === 15, JSON.stringify(swapPaid));
  const swapBroke = await page.evaluate(() => {
    const k = window.__kitchen;
    k.state.coins = 3; // free swap already used, < 5 coins
    k.render(k.state);
    return { disabled: document.getElementById('swapBtn').disabled, label: document.getElementById('swapBtn').textContent, res: k.swapPantry(k.state) };
  });
  check('swap disabled when broke after free swap used', swapBroke.disabled && swapBroke.res.ok === false, JSON.stringify(swapBroke));

  // 3d. SWAP is disabled unless >= 3 loose (unplated) pantry tiles exist.
  const swapGate = await page.evaluate(() => {
    const k = window.__kitchen;
    k.state.coins = 20; // affordable either way — only the loose count gates it
    k.state.plate = k.state.pantry.slice(0, 11).map((t) => t.id); // 11 plated, 1 loose
    k.render(k.state);
    const disabled11 = document.getElementById('swapBtn').disabled;
    k.state.plate = k.state.pantry.slice(0, 9).map((t) => t.id); // 9 plated, 3 loose
    k.render(k.state);
    const disabled9 = document.getElementById('swapBtn').disabled;
    k.state.plate = [];
    k.render(k.state);
    return { disabled11, disabled9 };
  });
  check('swap disabled with 11 plated (1 loose tile)', swapGate.disabled11 === true, JSON.stringify(swapGate));
  check('swap enabled with 9 plated (3 loose tiles)', swapGate.disabled9 === false, JSON.stringify(swapGate));

  // 4. Real word that matches no recipe: rejected with a reason, letters return.
  const nomatch = await page.evaluate(() => {
    const k = window.__kitchen;
    const word = k.firstNonMatchingWord(k.state);
    if (!word) return { skipped: true };
    for (const ch of word) {
      const tile = k.state.pantry.find((t) => t.letter === ch && !k.state.plate.includes(t.id));
      if (tile) k.state.plate.push(tile.id);
    }
    const before = k.state.pantry.length;
    const res = k.serveWord(k.state);
    return { word, ok: res.ok, feedback: k.state.feedback.text, plate: k.state.plate.length, pantry: k.state.pantry.length, before };
  });
  if (nomatch.skipped) {
    console.log('   no-match probe skipped (every buildable word matched an order)');
  } else {
    check('real word matching no recipe is rejected', nomatch.ok === false, `${nomatch.word} — ${nomatch.feedback}`);
    check('no-match rejection returns letters', nomatch.plate === 0 && nomatch.pantry === nomatch.before);
  }

  // 5. 60s simulated run: serve repeatedly, never stuck (an order always cookable).
  // (b) every serve pays >= the ticket's displayed minimum and equals the
  // formula total; (f) 0 stuck steps.
  const sim = await page.evaluate(() => {
    const k = window.__kitchen;
    let serves = 0, stuck = 0, belowMin = 0, formulaMismatch = 0;
    for (let step = 0; step < 120; step++) {
      k.tick(k.state, 0.5); // 60s of shift time
      const hit = k.firstServableWord(k.state);
      if (!hit) { stuck++; continue; }
      // serveWord matches the FIRST order whose recipe accepts the word,
      // which may differ from the order firstServableWord used — mirror it.
      const order = k.state.orders.find((o) => o.recipe.test(hit.word));
      const frac = order.patience / order.maxPatience;
      const expected = k.payParts(order.recipe, hit.word, frac, k.state.onFire);
      const min = k.payRange(order.recipe).min;
      for (const ch of hit.word) {
        const tile = k.state.pantry.find((t) => t.letter === ch && !k.state.plate.includes(t.id));
        if (tile) k.state.plate.push(tile.id);
      }
      const res = k.serveWord(k.state);
      if (res.ok) {
        serves++;
        if (res.pay < min) belowMin++;
        if (res.pay !== expected.total) formulaMismatch++;
      }
    }
    return { serves, stuck, belowMin, formulaMismatch, coins: k.state.coins, screen: k.state.screen, orders: k.state.orders.length };
  });
  check('60s sim: serves happened', sim.serves >= 5, `${sim.serves} serves`);
  check('60s sim: never stuck without a cookable order', sim.stuck === 0, `stuck steps: ${sim.stuck}`);
  check('60s sim: every serve pays >= displayed minimum', sim.belowMin === 0, `below-min serves: ${sim.belowMin}`);
  check('60s sim: every serve pay equals the formula total', sim.formulaMismatch === 0, `mismatches: ${sim.formulaMismatch}`);

  // 6. Late-shift patience floor: orders spawned at 150s still have >= 25s.
  const floor = await page.evaluate(() => {
    const k = window.__kitchen;
    k.state.elapsed = 150; k.state.timeLeft = 30; k.state.orders = []; k.state.sinceOrder = 99;
    k.tick(k.state, 0.1); // triggers a fresh late-shift order spawn
    return { maxPatience: k.state.orders.map((o) => o.maxPatience), phase: k.state.elapsed };
  });
  check('late-shift orders have >= 25s patience', floor.maxPatience.length > 0 && floor.maxPatience.every((p) => p >= 25), JSON.stringify(floor.maxPatience));

  // 7. Shortened timer run -> end screen -> Play Again resets.
  await page.evaluate(() => {
    const k = window.__kitchen;
    k.state.elapsed = 179; k.state.timeLeft = 1;
    k.tick(k.state, 1.5);
  });
  await page.waitForTimeout(400);
  check('end screen shows after timer ends', await page.locator('#endScreen:not(.hidden)').count() === 1);
  check('end screen shows rank', (await page.locator('#endRank').textContent()).includes('Rank:'));
  const endText = await page.locator('#endCoins').textContent();
  check('end screen shows coins', /coins/.test(endText), endText);
  await page.click('#againBtn');
  await page.waitForTimeout(400);
  const reset = await page.evaluate(() => {
    const k = window.__kitchen;
    return { screen: k.state.screen, coins: k.state.coins, served: k.state.served, orders: k.state.orders.length, pantry: k.state.pantry.length, timeLeft: Math.round(k.state.timeLeft) };
  });
  check('Play Again resets shift', reset.screen === 'play' && reset.coins === 0 && reset.served === 0 && reset.timeLeft >= 179, JSON.stringify(reset));

  // 7b. Staged ?shot= states show consistent numbers: BAKING +59, tip 22,
  // best dish +59 on both the play and end shots — and a live serve of BAKING
  // from the equivalent state (26/36 patience, ON FIRE) pays exactly 59.
  const shotPage = await browser.newPage({ viewport: { width: 1024, height: 640 } });
  await shotPage.goto(base + '&shot=play&seed=1', { waitUntil: 'networkidle' });
  await shotPage.waitForTimeout(300);
  const staged = await shotPage.evaluate(() => {
    const k = window.__kitchen;
    return {
      feedback: document.getElementById('feedback').textContent,
      tip: document.getElementById('tipBanner').textContent,
      coins: k.state.coins,
      bestDish: k.state.bestDish,
      tipNow: [...document.querySelectorAll('.ticket .ptext')].map((e) => e.textContent),
    };
  });
  check('staged play shot feedback shows BAKING +59 with tip 22', staged.feedback.includes('BAKING +59') && staged.feedback.includes('tip 22'), staged.feedback);
  check('staged play shot tip banner shows +59 coins', staged.tip.includes('+59'), staged.tip);
  check('staged play shot ends-ING ticket shows Tip now +22', staged.tipNow.some((t) => t.includes('Tip now +22')), JSON.stringify(staged.tipNow));
  check('staged play shot best dish is BAKING +59', staged.bestDish && staged.bestDish.word === 'BAKING' && staged.bestDish.pay === 59, JSON.stringify(staged.bestDish));
  const liveBaking = await shotPage.evaluate(() => {
    const k = window.__kitchen;
    const before = k.state.coins;
    const res = k.serveWord(k.state);
    k.render(k.state);
    return { ok: res.ok, word: res.word, pay: res.pay, before, after: k.state.coins, parts: res.parts };
  });
  check('live serve of BAKING at 26/36 patience, ON FIRE pays exactly 59', liveBaking.ok && liveBaking.pay === 59 && liveBaking.after === liveBaking.before + 59, JSON.stringify(liveBaking));
  await shotPage.goto(base + '&shot=end&seed=1', { waitUntil: 'networkidle' });
  await shotPage.waitForTimeout(300);
  const endBest = await shotPage.locator('#endBest').textContent();
  check('staged end shot best dish is BAKING +59', endBest.includes('BAKING') && endBest.includes('+59'), endBest);
  await shotPage.close();

  // 8. No console errors; no external requests.
  check('zero console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  const external = requests.filter((u) => !u.startsWith(base.split('/index.html')[0]) && !u.startsWith('data:'));
  check('zero network requests outside game/', external.length === 0, external.slice(0, 3).join(', '));

  await browser.close();
  server.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('PLAYTEST CRASH', e); process.exit(2); });
