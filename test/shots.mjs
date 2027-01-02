// README에 싣는 휴대폰 화면 그림 넷을 다시 찍음(390×844, 2배). 쓰는 법: npm run build && npm run shots
// 뽑기 결과는 돌릴 때마다 달라서 영수증의 횟수와 금액은 찍을 때마다 다름.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(import.meta.url)('playwright');
const PORT = 4188;
const server = spawn(process.execPath, [join(ROOT, 'src/serve.mjs')], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const base = `http://localhost:${PORT}/`;
mkdirSync(join(ROOT, 'docs/shots'), { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const shot = (name) => page.screenshot({ path: join(ROOT, 'docs/shots', name + '.png') });
const open = async (path) => { await page.goto(base + path, { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready); };

await open('');
await shot('1-first');
await page.click('#pall');
await page.waitForFunction(() => /나옴/.test(document.querySelector('#paper').textContent));
await page.evaluate(() => document.querySelector('#paper').scrollIntoView({ block: 'start' }));
await shot('2-receipt');
await open('c/content-gaming-mobile/');
await page.fill('#find', '세상에없는게임');
await page.evaluate(() => document.querySelector('#find-box').scrollIntoView({ block: 'start' }));
await shot('3-find-empty');
await open('state/');
await page.evaluate(() => document.querySelector('.state-page .ex').scrollIntoView({ block: 'start' }));
await shot('4-state');
await browser.close();
server.kill();
console.log('화면 그림 넷 → docs/shots/');
