// shots.js — capture the 3 gate screenshots at 1024x640 JPEG quality 80.
const { chromium } = require('/home/hatch/workspace/tools/makefun-tools/node_modules/playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const GAME_DIR = '/home/hatch/workspace/wordgame-kitchen-01/game';
const OUT_DIR = '/home/hatch/workspace/wordgame-kitchen-01/screenshots';
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const SHOTS = [
  { name: '1-start.jpg', query: '?shot=start&seed=1' },
  { name: '2-play.jpg', query: '?shot=play&seed=1' },
  { name: '3-end.jpg', query: '?shot=end&seed=1' },
];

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
  const base = `http://127.0.0.1:${server.address().port}/index.html`;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({ executablePath: SHELL });
  const page = await browser.newPage({ viewport: { width: 1024, height: 640 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const shot of SHOTS) {
    await page.goto(base + shot.query, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT_DIR, shot.name), type: 'jpeg', quality: 80 });
    const size = fs.statSync(path.join(OUT_DIR, shot.name)).size;
    console.log(shot.name, size, 'bytes', size <= 256 * 1024 ? 'OK' : 'OVER 256KiB!');
  }
  console.log('page errors:', errors.length ? errors : 'none');
  await browser.close();
  server.close();
})().catch((e) => { console.error(e); process.exit(1); });
