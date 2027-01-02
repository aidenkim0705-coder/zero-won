// 휴대폰 폭 여섯에서 직접 열어 재고, 손잡이부터 장부까지 한 바퀴 눌러 보는 검사.
// 쓰는 법: npm run build && npm test   (결과는 docs/measure.json과 화면에 남음)
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, process.env.OUT || 'site');
const BASE = process.env.BASE || '/';
const { chromium } = createRequire(import.meta.url)('playwright');
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4', '.jpg': 'image/jpeg' };

const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!p.startsWith(BASE)) { res.writeHead(404).end(); return; }
  let f = join(DIR, p.slice(BASE.length));
  if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
  if (!existsSync(f)) { res.writeHead(404, { 'content-type': TYPES['.html'] }).end(readFileSync(join(DIR, '404.html'))); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }).end(readFileSync(f));
}).listen(0);
const origin = `http://localhost:${server.address().port}`;
const pagesList = JSON.parse(readFileSync(join(DIR, 'pages.json'), 'utf8'));
const pick = (re) => pagesList.find((p) => re.test(p.path)).path;
const custom = pagesList.filter((p) => /^g\//.test(p.path)).map((p) => p.path).find((p) => /"custom":true/.test(readFileSync(join(DIR, p, 'index.html'), 'utf8')));
const TARGETS = { 첫화면: '', 게임: custom, 질문: pick(/^q\//), 분야: pick(/^c\//), 시연: 'demo/', 자료상태: 'state/' };
const WIDTHS = [[320, 568], [360, 740], [390, 844], [430, 932], [768, 1024], [1280, 800]];

const fails = [];
const check = (ok, what) => { if (!ok) fails.push(what); return ok; };
const browser = await chromium.launch();
const rows = [];

for (const [w, h] of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: w < 768, hasTouch: w < 1280 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|fonts\.g/.test(m.text())) errors.push(m.text()); });
  const row = { 폭: w };
  for (const [name, path] of Object.entries(TARGETS)) {
    await page.goto(origin + BASE + path.split('/').map(encodeURIComponent).join('/'), { waitUntil: 'load' });
    const m = await page.evaluate(() => {
      const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const taps = [...document.querySelectorAll('button, input, a.btn, .pick a, .mini a')].filter(vis).map((e) => Math.round(e.getBoundingClientRect().height));
      const fonts = [...document.querySelectorAll('main *')].filter((e) => vis(e) && e.children.length === 0 && e.textContent.trim()).map((e) => parseFloat(getComputedStyle(e).fontSize));
      const p1 = document.querySelector('#p1');
      return { over: document.documentElement.scrollWidth - window.innerWidth, tap: Math.min(...taps), font: Math.min(...fonts), fold: p1 ? Math.round(p1.getBoundingClientRect().bottom) : null };
    });
    check(m.over <= 0, `${w}px ${name}: 가로로 ${m.over}px 넘침`);
    check(m.tap >= 44, `${w}px ${name}: 누르는 곳 높이 ${m.tap}px`);
    check(m.font >= 12, `${w}px ${name}: 글자 ${m.font}px`);
    if (name === '첫화면') { row['가로 넘침'] = m.over > 0 ? m.over + 'px' : '없음'; row['가장 작은 누르는 곳'] = m.tap + 'px'; row['가장 작은 글자'] = m.font + 'px'; row['뽑기 단추 아래 끝'] = `${m.fold}px / 화면 ${h}px`; if (w <= 430 && h >= 740) check(m.fold <= h, `${w}px 첫 화면에 뽑기 단추가 안 들어옴(${m.fold} > ${h})`); }
    else row[name + ' 넘침'] = m.over > 0 ? m.over + 'px' : '없음';
  }
  check(errors.length === 0, `${w}px 오류: ${errors.join(' | ')}`);
  rows.push(row);
  await ctx.close();
}

// 390px에서 처음부터 끝까지 써 보기
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const flow = {};
await page.goto(origin + BASE, { waitUntil: 'load' });
flow['첫 HTML에 견본 영수증'] = /실제였다면/.test(readFileSync(join(DIR, 'index.html'), 'utf8'));
await page.click('#p1'); await page.click('#p10');
flow['한 번 + 열 번 = 11번째'] = (await page.textContent('#count')).startsWith('11번째');
const k = await page.locator('#knob').boundingBox();
const cx = k.x + k.width / 2, cy = k.y + k.height / 2;
await page.mouse.move(cx + 30, cy); await page.mouse.down();
for (let a = 0; a <= 740; a += 10) await page.mouse.move(cx + 30 * Math.cos((a * Math.PI) / 180), cy + 30 * Math.sin((a * Math.PI) / 180));
await page.mouse.up();
flow['손잡이 두 바퀴 = 13번째'] = (await page.textContent('#count')).startsWith('13번째');
// 방향 센서: 먼저 허용이 없을 때의 안내를 보고, 그다음 허용한 것으로 두고 센서 값을 흉내 내서 폰 돌리기와 엎어 두기를 해 봄
const turnPhone = (vals) => page.evaluate((v) => v.forEach((o) => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', o))), vals);
await page.evaluate(() => { DeviceOrientationEvent.requestPermission = () => Promise.resolve('denied'); });
await page.click('#tilt');
await page.waitForFunction(() => document.querySelector('#msg').textContent.length > 0);
flow['방향 센서를 못 쓰면 손가락으로 하라고 알림'] = /손잡이를 손가락으로/.test(await page.textContent('#msg'));
await page.evaluate(() => { DeviceOrientationEvent.requestPermission = () => Promise.resolve('granted'); });
await page.click('#tilt');
await page.waitForFunction(() => /끄기/.test(document.querySelector('#tilt').textContent));
await turnPhone(Array.from({ length: 38 }, (_, i) => ({ alpha: (i * 10) % 360, beta: 2, gamma: 1 })));
flow['폰을 눕혀 한 바퀴 돌리면 한 번 = 14번째'] = (await page.textContent('#count')).startsWith('14번째');
await page.click('#tilt');
await page.click('#flip');
await page.waitForFunction(() => /끄기/.test(document.querySelector('#flip').textContent));
await turnPhone([{ alpha: 0, beta: 3, gamma: 0 }, { alpha: 0, beta: 176, gamma: 0 }]);
await page.waitForFunction(() => /끝/.test(document.querySelector('#left').textContent), null, { timeout: 40000 });
await turnPhone([{ alpha: 0, beta: 4, gamma: 0 }]);
flow['폰을 엎어 두면 대신 끝까지 돌림'] = /나옴/.test(await page.textContent('#paper'));
const paper = await page.textContent('#paper');
flow['끝까지 돌리면 영수증에 금액과 0원'] = /실제였다면[\d,]+원/.test(paper) && /낸 돈0원/.test(paper);
flow['영수증에 AI가 한 말과 GenRank 링크'] = (await page.locator('#paper a[href*="genrank.com"]').count()) > 0;
await page.fill('#budget', '30000'); await page.click('#budget-save');
flow['한도 3만 원이면 몇 번인지'] = /30,000원이면 \d+번/.test(await page.textContent('#budget-out'));
await page.click('#skip');
flow['참은 돈이 장부에 쌓임'] = /참은 돈[\s\S]*[1-9][\d,]*원/.test(await page.textContent('#ledger-body'));
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
await page.click('#ask');
flow['AI에게 되물을 문장이 복사됨'] = /확률이 몇 %/.test(await page.evaluate(() => navigator.clipboard.readText()));
await page.fill('#pk-price', '99000');
flow['내 결제창 가격으로 다시 계산'] = (await page.textContent('#per')) !== '2,938';
const perBefore = await page.textContent('#per'); await page.fill('#pk-per', '80');
flow['뽑기 1번에 드는 개수를 바꾸면 다시 계산'] = (await page.textContent('#per')) !== perBefore;
await page.reload({ waitUntil: 'load' });
flow['다시 열어도 장부가 남음'] = /지난번/.test(await page.textContent('#ledger-body')) && /영수증 1장/.test(await page.textContent('#mini-led'));
await page.goto(origin + BASE + custom.split('/').map(encodeURIComponent).join('/'), { waitUntil: 'load' });
flow['확률표 없는 게임은 숫자 넣기 전 잠김'] = await page.isDisabled('#p1');
await page.fill('#c-rate', '0.7'); await page.fill('#c-pity', '200'); await page.fill('#c-price', '2400');
flow['숫자 셋을 넣으면 평균이 나옴'] = /평균 \d+번/.test(await page.textContent('#c-out'));
await page.click('#pall');
flow['내 숫자로도 끝까지 돌아감'] = /원하는 것 1개나옴/.test(await page.textContent('#paper'));
const r404 = await page.goto(origin + BASE + 'g/none/', { waitUntil: 'load' });
flow['없는 주소는 안내 화면'] = r404.status() === 404 && /없는 주소/.test(await page.textContent('h1'));
await page.goto(origin + BASE + 'demo/', { waitUntil: 'load' });
flow['시연 영상 쪽에 영상과 순서 13가지'] = (await page.locator('video[src$="demo.mp4"]').count()) === 1 && (await page.locator('.demo ol li').count()) === 13 && existsSync(join(DIR, 'demo', 'demo.mp4'));
// 게임 찾기: 있는 이름이면 그 게임으로 가는 줄이 나오고, 없는 이름이면 빈 결과라고 알림
await page.goto(origin + BASE + TARGETS.분야, { waitUntil: 'load' });
await page.fill('#find', '원신');
flow['게임 찾기: 원신을 치면 원신 쪽으로 가는 줄'] = (await page.locator('#find-list a.name[href*="genshin"]').count()) === 1 && (await page.locator('#find-list li a[href*="genrank.com/ko-kr/e/"]').count()) === (await page.locator('#find-list li').count()) && /찾은 게임 \d+개/.test(await page.textContent('#find-out'));
await page.fill('#find', '세상에없는게임');
flow['게임 찾기: 없는 이름이면 빈 결과라고 알림'] = /^빈 결과: "세상에없는게임"/.test(await page.textContent('#find-out')) && (await page.locator('#find-list').isHidden());
await page.fill('#find', '');
flow['게임 찾기: 지우면 처음 안내로 돌아감'] = /가운데서 찾음/.test(await page.textContent('#find-out'));
// 자료 상태: 모든 쪽 아래에 한 줄, 자세한 쪽에는 주마다 받은 답 수와 안 될 때 나오는 글 세 가지
flow['모든 쪽 아래에 자료 상태 한 줄'] = pagesList.every((p) => /<p class="state">자료 상태:/.test(readFileSync(join(DIR, p.path, 'index.html'), 'utf8')));
await page.goto(origin + BASE + 'state/', { waitUntil: 'load' });
const exText = await page.locator('.state-page .ex .stale').allTextContents();
flow['자료 상태 쪽에 느린 응답, 빈 결과, API 오류일 때 나오는 글'] = exText.length === 3 && /^느린 응답:/.test(exText[0]) && /^빈 결과:/.test(exText[1]) && /^API 오류:/.test(exText[2]) && (await page.locator('.state-page .rows li').count()) >= 1;
for (const [what, ok] of Object.entries(flow)) check(ok, '써 보기 실패: ' + what);
await ctx.close();
await browser.close();
server.close();

writeFileSync(join(ROOT, 'docs/measure.json'), JSON.stringify({ at: new Date().toISOString().slice(0, 10), widths: rows, flow, fails }, null, 1));
// README의 잰 값 표도 이번에 잰 값으로 다시 씀
const readme = join(ROOT, 'README.md');
if (existsSync(readme)) {
  const table = ['| 폭 | 가로 넘침 | 가장 작은 누르는 곳 | 가장 작은 글자 | 뽑기 단추 아래 끝 / 화면 높이 |', '|---|---|---|---|---|',
    ...rows.map((r) => { const [end, h] = r['뽑기 단추 아래 끝'].match(/\d+/g).map(Number); return `| ${r['폭']} | ${r['가로 넘침']} | ${r['가장 작은 누르는 곳']} | ${r['가장 작은 글자']} | ${end} / ${h}${end > h ? ' (한 번 밀어야 보임)' : ''} |`; })].join('\n');
  const text = readFileSync(readme, 'utf8');
  const next = text.replace(/(<!-- gen:measure -->)[\s\S]*?(<!-- \/gen:measure -->)/, (_, a, b) => `${a}\n${table}\n${b}`);
  if (next !== text) writeFileSync(readme, next);
}
console.table(rows);
console.table(flow);
if (fails.length) { console.error('고칠 것:\n- ' + fails.join('\n- ')); process.exit(1); }
console.log('폭 여섯, 써 보기 ' + Object.keys(flow).length + '가지 모두 통과');
