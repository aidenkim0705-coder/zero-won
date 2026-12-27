// 페이지마다 공유 그림(1200×630 PNG)을 만들어 site/og/에 넣음. 글은 그 페이지의 제목과 설명 첫 문장.
// 쓰는 법: npm run build 뒤에 npm run og
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, process.env.OUT || 'site');
const { chromium } = createRequire(import.meta.url)('playwright');
const pages = JSON.parse(readFileSync(join(OUT, 'pages.json'), 'utf8'));
const week = JSON.parse(readFileSync(join(ROOT, 'data/derived.json'), 'utf8')).week;
const [, m, d] = week.split('-');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const card = (p) => `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Jua&family=Nanum+Gothic+Coding:wght@400;700&display=swap">
<style>
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;background:#fbf8f1;color:#1c1b19;display:grid;grid-template-columns:330px 1fr;gap:56px;align-items:center;padding:56px 72px;font-family:"Jua","Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif;word-break:keep-all}
svg{width:330px;height:auto}
.name{font-size:34px;border-bottom:4px solid #1c1b19;padding-bottom:10px;display:inline-block}
h1{font-size:${p.head.length > 26 ? 50 : 62}px;font-weight:400;line-height:1.22;margin:22px 0 18px}
p{font:26px/1.5 "Nanum Gothic Coding","Noto Sans KR",monospace;color:#5f594f}
.src{margin-top:22px;font-size:22px;color:#1c1b19}
</style></head><body>
<svg viewBox="0 0 200 250"><rect x="34" y="8" width="132" height="112" rx="18" fill="#fff" stroke="#1c1b19" stroke-width="4"/><circle cx="70" cy="88" r="15" fill="#f2b632" stroke="#1c1b19" stroke-width="3"/><circle cx="102" cy="94" r="15" fill="#d9d2c3" stroke="#1c1b19" stroke-width="3"/><circle cx="132" cy="86" r="15" fill="#c9371f" stroke="#1c1b19" stroke-width="3"/><circle cx="86" cy="62" r="15" fill="#d9d2c3" stroke="#1c1b19" stroke-width="3"/><circle cx="118" cy="60" r="15" fill="#d9d2c3" stroke="#1c1b19" stroke-width="3"/><circle cx="100" cy="36" r="15" fill="#d9d2c3" stroke="#1c1b19" stroke-width="3"/><rect x="22" y="118" width="156" height="124" rx="10" fill="#c9371f" stroke="#1c1b19" stroke-width="4"/><circle cx="100" cy="168" r="34" fill="#fbf8f1" stroke="#1c1b19" stroke-width="4"/><rect x="92" y="138" width="16" height="60" rx="8" fill="#1c1b19"/><circle cx="100" cy="146" r="5" fill="#f2b632"/><rect x="72" y="212" width="56" height="22" rx="6" fill="#1c1b19"/></svg>
<div><span class="name">천장까지 0원</span><h1>${esc(p.head)}</h1><p>${esc(p.sub.length > 74 ? p.sub.slice(0, 73) + '…' : p.sub)}</p><p class="src">${+m}월 ${+d}일 주 측정 · 출처: GenRank.com</p></div>
</body></html>`;

mkdirSync(join(OUT, 'og'), { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const p of pages) {
  await page.setContent(card(p), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(OUT, 'og', p.og + '.png') });
}
await browser.close();
console.log(`공유 그림 ${pages.length}장 → ${join(OUT, 'og')}`);
