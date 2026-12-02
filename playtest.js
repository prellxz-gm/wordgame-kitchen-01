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
  const base = `http://127.0.0.1:${port}/index.html`;

  const browser = await chromium.launch({ executablePath: SHELL });
  const page = await browser.newPage({ viewport: { width: 1024, height: 640 } });
  const errors = [];
  const requests = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('request', (r) => requests.push(r.url()));

  // 1. Load + start screen.
  await page.goto(base, { waitUntil: 'networkidle' });
  check('start screen visible', await page.locator('#startScreen:not(.hidden)').count() === 1);
  check('how-to-play rules present', (await page.locator('#startScreen ol li').count()) === 4);
  await page.click('#startBtn');
  await page.waitForTimeout(500);
  check('shift starts, 2 orders on rail', (await page.locator('.ticket').count()) >= 2);
  check('pantry has 12 tiles', (await page.locator('#pantry .tile').count()) === 12);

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
    return { word: hit.word, ok: res.ok, pay: res.pay, before, after: k.state.coins };
  });
  check('correct serve accepted', served && served.ok === true, JSON.stringify(served));
  check('coins increased by pay', served && served.after === served.before + served.pay, `${served.before} -> ${served.after} (+${served.pay})`);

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
  const sim = await page.evaluate(() => {
    const k = window.__kitchen;
    let serves = 0, stuck = 0;
    for (let step = 0; step < 120; step++) {
      k.tick(k.state, 0.5); // 60s of shift time
      const hit = k.firstServableWord(k.state);
      if (!hit) { stuck++; continue; }
      for (const ch of hit.word) {
        const tile = k.state.pantry.find((t) => t.letter === ch && !k.state.plate.includes(t.id));
        if (tile) k.state.plate.push(tile.id);
      }
      const res = k.serveWord(k.state);
      if (res.ok) serves++;
    }
    return { serves, stuck, coins: k.state.coins, screen: k.state.screen, orders: k.state.orders.length };
  });
  check('60s sim: serves happened', sim.serves >= 5, `${sim.serves} serves`);
  check('60s sim: never stuck without a cookable order', sim.stuck === 0, `stuck steps: ${sim.stuck}`);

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
