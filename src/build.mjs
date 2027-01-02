// 정적 사이트 만들기: data/derived.json(AI 답을 센 값) + data/gacha(게임사 공개 확률) + data/store(스토어 표시 가격) → site/
// 페이지마다 제목, 설명, 공유 그림, 본문을 첫 HTML에 다 넣음. 브라우저 스크립트는 손잡이와 저장만 맡음.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, rmSync, cpSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { distribution, runToEnd, mulberry32, receiptRows, pricePerPull, won, newState } from './gacha.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// 배포 주소는 환경 변수로 받음(배포 워크플로가 저장소 이름에서 채움). 없으면 내 컴퓨터에서 바로 열어 보는 값.
const BASE = process.env.BASE || '/';
const SITE = (process.env.SITE || 'http://localhost:4173').replace(/\/$/, '');
const REPO = process.env.REPO || '';
const OUT = join(ROOT, process.env.OUT || 'site');
const GR = 'https://www.genrank.com/ko-kr';
const NAME = '천장까지 0원';

const read = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const D = read('data/derived.json');
const PLAY = read('data/store/play.json');
// AI가 답에 붙인 글을 직접 열어 센 결과(src/sources.mjs). 아직 없으면 그 줄들은 빠짐
const S = existsSync(join(ROOT, 'data/sources.json')) ? read('data/sources.json') : null;
// 자료를 받은 결과(src/fetch.mjs가 씀). STATUS_FILE은 검사(test/fetch.mjs)가 안 될 때의 화면을 만들어 볼 때만 줌
const STATUS_FILE = process.env.STATUS_FILE || join(ROOT, 'data/status.json');
const STATUS = existsSync(STATUS_FILE) ? JSON.parse(readFileSync(STATUS_FILE, 'utf8')) : null;
const RULES = Object.fromEntries(readdirSync(join(ROOT, 'data/gacha')).filter((f) => f.endsWith('.json')).map((f) => { const r = read('data/gacha/' + f); return [r.slug, r]; }));
const CSS = readFileSync(join(ROOT, 'src/style.css'), 'utf8');
const LIB = readFileSync(join(ROOT, 'src/gacha.mjs'), 'utf8').replace(/^export /gm, '');
const CLIENT = readFileSync(join(ROOT, 'src/client.js'), 'utf8');

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const enc = (s) => encodeURIComponent(s);
const md = (iso) => { const [, m, d] = iso.split('-'); return `${+m}월 ${+d}일`; };
const weekLabel = (iso) => `${md(iso)} 주`;
const addDays = (iso, n) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const WEEK = D.week, WL = weekLabel(WEEK), NEXT = addDays(WEEK, 7);
// 이번 주 답에 3편 미만인 게임(D.past)은 받아 둔 주를 합친 값이라 기간으로 적음
const PAST = D.past || [];
const wlOf = (g) => (g.past ? `${weekLabel(D.allWeeks.weeks[0])}부터 ${D.allWeeks.weeks.length}주` : WL);
// 받침에 맞춰 조사 고르기: josa('원신', '을', '를') → '원신을'
const josa = (word, a, b) => {
  const ch = [...String(word).replace(/[^가-힣A-Za-z0-9]/g, '')].pop() || '';
  const code = ch.charCodeAt(0);
  let batchim;
  if (code >= 0xac00 && code <= 0xd7a3) batchim = (code - 0xac00) % 28 !== 0;
  else batchim = /[013678LMNRlmnr]/.test(ch);
  return word + (batchim ? a : b);
};
const aiCount = (g) => (g.ais ? g.ais.length : g.aiCount);
const url = (path = '') => BASE + path;
const abs = (path = '') => SITE + BASE + path;
const gUrl = (slug) => url(`g/${enc(slug)}/`);
const qUrl = (slug) => url(`q/${enc(slug)}/`);
const cUrl = () => url(`c/${enc(D.category.key)}/`);
const grE = (slug) => `${GR}/e/${enc(slug)}`;
const grQ = (slug) => `${GR}/q/${enc(slug)}`;
const grC = () => `${GR}/c/${enc(D.category.key)}`;
const src = (href, what = 'GenRank.com 페이지') => `<a class="src" href="${esc(href)}" rel="noopener">${esc(what)}</a>`;
const Q = Object.fromEntries(D.questions.map((q) => [q.slug, q]));
const G = Object.fromEntries(D.games.map((g) => [g.slug, g]));
// 스토어 가격: 한국에서 구글 플레이 앱 페이지를 직접 열어 읽어 둔 값(data/store/play.json)이 먼저,
// 아직 읽어 두지 못한 게임만 AI가 출처로 붙인 구글 플레이 페이지에서 읽은 값(data/sources.json).
// 읽어 둔 표에 '인앱 구매 표시 없음'(none)으로 적힌 게임은 가격이 없는 것으로 봄.
const play = (slug) => { const a = S?.play?.apps?.[slug], m = PLAY.apps[slug]; return m ? (m.none ? null : { ...m, read: PLAY.read }) : a ? { ...a, cited: true } : null; };
const noIap = (slug) => !!PLAY.apps[slug]?.none;
// 두 값이 다르면 빌드할 때 알려 줌(읽어 둔 값을 씀)
for (const [slug, a] of Object.entries(S?.play?.apps || {})) { const m = PLAY.apps[slug]; if (m && (m.none || m.max !== a.max || m.min !== a.min)) console.warn(`스토어 가격이 다름: ${slug} 읽어 둔 값 ${m.none ? '표시 없음' : m.min + '~' + m.max}, 자동으로 읽은 값 ${a.min}~${a.max}`); }
const http = (u) => (/^https?:\/\//.test(u || '') ? u : '#');

// 기계에 올리는 게임: 공개 확률을 옮겨 적은 게임 가운데 이번 주 AI 답에 나온 것, 많이 나온 순
const MACHINES = D.games.filter((g) => RULES[g.slug]);
// 첫 화면에 올릴 게임: 이번 주 AI 답이 가장 많은 뽑기 게임. 답 수가 같으면 게임사 글과 스토어 표시로 확인해 둔 줄이 더 많은 게임 먼저
const dated = (g) => (RULES[g.slug].sources || []).filter((x) => x.official && x.url).length;
const HOME = [...MACHINES].sort((a, b) => b.answers - a.answers || dated(b) - dated(a))[0];
const pages = [];

function page({ path, title, desc, og, body, data, jsonld, head, sub }) {
  const canonical = abs(path);
  const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${NAME}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(abs('og/' + enc(og) + '.png'))}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#fbf8f1">
<link rel="manifest" href="${url('manifest.webmanifest')}">
<link rel="icon" href="${url('icon.svg')}" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Jua&family=Nanum+Gothic+Coding:wght@400;700&display=swap">
<style>
${CSS}</style>
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld)}</script>` : ''}
</head>
<body>
<div class="wrap">
<header class="top">
<a class="brand" href="${url()}">${NAME}</a>
<span class="week">${WL} 측정 · <a href="${grC()}" rel="noopener">출처: GenRank.com</a></span>
</header>
${STATUS && STATUS.ok === false ? staleBanner() : ''}
<noscript><p class="stale">스크립트가 꺼져 있어 손잡이는 돌아가지 않음. 견본 영수증과 세어 본 숫자, 출처 링크는 그대로 볼 수 있음.</p></noscript>
${body}
${STATUS && STATUS.ok === false ? '' : staleBanner()}
<footer class="end">
<p>출처: <a href="${GR}" rel="noopener">GenRank.com</a>. AI 6곳(${D.models.map(esc).join(', ')})의 답은 GenRank.com이 ${WL}에 측정한 것이고, 세어 본 숫자는 이 사이트가 그 답 원문을 센 것.</p>
<p>다음 측정은 ${md(NEXT)}(일). 새 주 자료가 나오면 다시 받아 이 화면을 새로 만듦.</p>
${stateLine()}
<p>스토어 가격은 한국에서 구글 플레이 앱 페이지를 ${md(PLAY.read)}에 직접 열어 읽은 표시. 확률과 천장 횟수는 게임사가 공개한 글에서 ${md(PLAY.read)}에 읽은 숫자이고, 게임 안 화면에만 있어 확인하지 못한 값은 ‘이 숫자는 어디서 왔나’에 따로 적음.</p>
<p><a href="${cUrl()}">모바일 게임 전체</a> · <a href="${url('demo/')}">시연 영상</a> · ${REPO ? `<a href="${REPO}#readme" rel="noopener">만든 방법과 코드</a> · ` : ''}만든 사람 theak</p>
</footer>
</div>
<script type="application/json" id="zw-data">${JSON.stringify(data || {}).replace(/</g, '\\u003c')}</script>
<script>
${LIB}
${CLIENT}</script>
</body>
</html>
`;
  const file = join(OUT, path, 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  pages.push({ path, title, desc, og, head: head || title.split(' | ')[0], sub: sub || desc.split('. ')[0] });
}

// 새 주 자료를 못 받았을 때, 자료가 견본일 때 화면에서 알림
// 자료를 받다가 안 된 까닭 세 가지를 갈라 화면에 알림: 느린 응답, 빈 결과, API 오류 (src/fetch.mjs가 data/status.json에 적음)
const WHY = { slow: '느린 응답: GenRank.com API가 20초 안에 답하지 않아', empty: '빈 결과: GenRank.com API가 준 새 주 응답이 비어 있어', quota: 'API 오류: 오늘 치 API 한도를 다 써서', network: 'API 오류: GenRank.com API에 닿지 못해', api: 'API 오류: GenRank.com API가 오류를 돌려주어' };
const kst = (iso) => { if (!iso) return ''; const t = new Date(new Date(iso).getTime() + 9 * 3600e3); return `${t.getUTCMonth() + 1}월 ${t.getUTCDate()}일 ${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`; };
// 안 될 때 화면 맨 위에 나오는 글. st는 data/status.json의 내용
const failLine = (st) => `${WHY[st.kind] || WHY.api} 새 주 자료를 받지 못함(${st.error || 'GenRank.com API 오류'}). ${WL} 자료로 보여 줌. ${st.at ? kst(st.at) + '에 받아 봄, ' : ''}내일 다시 받음.`;
// 모든 쪽 아래에 두는 자료 상태 한 줄: 언제 받았고, 빈 응답과 느린 응답이 있었는지
function stateLine() {
  const more = `<a href="${url('state/')}">자료 상태 자세히</a>`;
  if (!STATUS) return `<p class="state">자료 상태: 저장해 둔 ${WL} 자료로 만듦. ${more}</p>`;
  if (STATUS.ok === false) return `<p class="state">자료 상태: ${esc(kst(STATUS.at))}에 새 주를 받지 못해 ${WL} 자료로 만듦. 까닭은 맨 위에 있음. ${more}</p>`;
  return `<p class="state">자료 상태: ${esc(kst(STATUS.at))}에 GenRank.com API를 확인함. 빈 응답 ${STATUS.blank ?? 0}개, 느려서 다시 받은 응답 ${STATUS.slow ?? 0}건${STATUS.slowest ? `, 가장 오래 걸린 응답 ${(STATUS.slowest / 1000).toFixed(1)}초` : ''}. ${more}</p>`;
}
function staleBanner() {
  if (STATUS && STATUS.ok === false) return `<p class="stale" id="fail">${esc(failLine(STATUS))} <a href="${url('state/')}">자료 상태</a></p>`;
  if (D.sample) return `<p class="stale">지금은 ${WL} 공개 답을 옮긴 견본 자료. GenRank.com API로 받은 자료가 들어오면 이 줄은 사라짐.</p>`;
  return '';
}

function sampleRun(rule) {
  const dist = distribution(rule);
  let pick = null;
  for (let seed = 1; seed < 20000 && !pick; seed++) { const s = runToEnd(rule, mulberry32(seed)); if (s.n === dist.median) pick = s; }
  return { dist, state: pick || runToEnd(rule, mulberry32(1)) };
}

function receiptHtml(rule, st, saidLine, per) {
  let h = `<h3>${NAME}</h3><p class="sub2">${esc(rule.title)} · ${esc(rule.banner)}</p><hr>`;
  for (const r of receiptRows(st)) {
    if (r.kind === 'miss') { const c = r.to - r.from + 1; h += `<div class="r"><span>${c > 1 ? r.from + '~' + r.to : r.to}번째 꽝</span><span>${c}번</span></div>`; }
    else h += `<div class="r hit"><span>${r.n}번째 ${esc(rule.top)}${r.forced ? ' (보장)' : ''}</span><span>${r.featured ? '픽업' : '픽업 아님'}</span></div>`;
  }
  h += `<hr><div class="r"><span>돌린 횟수</span><b>${st.n}번</b></div>`;
  h += `<div class="r"><span>${esc(rule.unit.name)}</span><b>${won(st.n * rule.unit.perPull)}개</b></div>`;
  h += `<div class="r big"><span>실제였다면</span><span><span id="sample-cost">${won(st.n * per)}</span>원</span></div>`;
  h += `<div class="r big zero"><span>낸 돈</span><span>0원</span></div>`;
  h += `<hr><div class="r"><span>${esc(rule.want)}</span><b>나옴</b></div>`;
  h += `<hr><p class="said">${saidLine}</p>`;
  return h;
}

const MACHINE_SVG = `<svg id="cab" viewBox="0 0 200 250" role="img" aria-label="뽑기 기계. 가운데 손잡이를 한 바퀴 돌리면 한 번 뽑힘">
<rect x="34" y="8" width="132" height="112" rx="18" fill="#fff" stroke="#1c1b19" stroke-width="4"/>
<circle cx="70" cy="88" r="15" fill="#f2b632" stroke="#1c1b19" stroke-width="3"/><circle cx="102" cy="94" r="15" fill="#d9d2c3" stroke="#1c1b19" stroke-width="3"/>
<circle cx="132" cy="86" r="15" fill="#c9371f" stroke="#1c1b19" stroke-width="3"/><circle cx="86" cy="62" r="15" fill="#d9d2c3" stroke="#1c1b19" stroke-width="3"/>
<circle cx="118" cy="60" r="15" fill="#d9d2c3" stroke="#1c1b19" stroke-width="3"/><circle cx="100" cy="36" r="15" fill="#d9d2c3" stroke="#1c1b19" stroke-width="3"/>
<rect x="22" y="118" width="156" height="124" rx="10" fill="#c9371f" stroke="#1c1b19" stroke-width="4"/>
<g id="knob"><circle cx="100" cy="168" r="34" fill="#fbf8f1" stroke="#1c1b19" stroke-width="4"/><rect x="92" y="138" width="16" height="60" rx="8" fill="#1c1b19"/><circle cx="100" cy="146" r="5" fill="#f2b632"/></g>
<rect x="72" y="212" width="56" height="22" rx="6" fill="#1c1b19"/>
<circle id="drop" class="drop" cx="100" cy="223" r="9" fill="#d9d2c3" stroke="#fbf8f1" stroke-width="2"/>
</svg>`;

function quotesHtml(g, n = 4) {
  if (!g.quotes.length) return `<p class="note">이번 주 답에서는 ${esc(g.name)} 이름만 나오고 설명 문장은 없었음.</p>`;
  return g.quotes.slice(0, n).map((q) => `<blockquote><p>“${esc(q.text)}”</p><footer>${esc(q.model)}, “${esc(Q[q.q]?.text || q.q)}”에 한 답 · ${weekLabel(q.week)} · ${src(grQ(q.q), 'GenRank.com의 이 질문 페이지')} · <a class="src" href="${qUrl(q.q)}">이 질문 세어 보기</a></footer></blockquote>`).join('\n');
}

function gameRows(list) {
  return `<ol class="rows">` + list.map((g) => { const p = play(g.slug); return `<li><a class="name" href="${gUrl(g.slug)}">${esc(g.name)}</a><span class="max">${p ? '₩' + won(p.max) : noIap(g.slug) ? '인앱 구매 없음' : '안 읽음'}</span><span class="meta">AI ${aiCount(g)}곳 · 답 ${g.answers}편 · ${WL} · ${src(grE(g.slug), `GenRank.com의 ${g.name} 페이지`)}${p ? ` · <a class="src" href="${esc(p.url)}" rel="noopener">스토어 표시</a>` : ''}</span></li>`; }).join('\n') + `</ol>`;
}

function ledgerSection() {
  return `<section class="ledger" id="ledger"><h2>내 장부</h2><div id="ledger-body"><p>아직 돌린 적 없음. 한 번 돌리면 지난 영수증과 참은 돈이 여기 남음.</p></div><p>이 기기에만 저장됨. 결제창 앞에 설 때마다 여기서 먼저 돌려 보고 장부에 쌓음.</p></section>`;
}

// 영수증에 찍는 한 줄: AI가 읽은 글 가운데 이 게임 확률이 적힌 글 수
function readShort(g) {
  const x = S?.games?.[g.slug]; if (!x) return '';
  return `<br>AI가 답에 붙인 글 가운데 ${esc(josa(g.name, '이', '가'))} 나오는 글 ${x.pages}개를 열어 보니, 이름 가까이에 뽑기 확률이 적힌 글은 ${x.odds}개. <span class="src">${md(S.read)}에 읽음</span>`;
}
function saidLineOf(g) {
  const q = g.quotes.find((x) => x.gacha) || g.quotes.find((x) => x.pay) || g.quotes[0];
  const quote = q ? `AI가 한 말: “${esc(q.text)}” <span class="src">${esc(q.model)}</span> ${src(grQ(q.q), 'GenRank.com의 이 질문 페이지')}<br>` : '';
  return `${quote}AI 답 ${g.answers}편이 ${esc(josa(g.name, '을', '를'))} 추천. 그 문장에서 뽑기를 말한 답 ${g.lineGacha}편, 확률을 숫자로 말한 답 ${g.lineOdds || 0}편, 얼마 드는지 말한 답 ${g.lineWon || 0}편. ${wlOf(g)}, ${src(grE(g.slug), `GenRank.com의 ${g.name} 페이지`)}${readShort(g)}`;
}

// AI 답에 빠져 있던 것(확률, 천장, 금액)을 그대로 되묻는 문장. 복사해서 쓰던 AI에 붙여 넣음.
function askOf(g) {
  return `${g.name} 추천해 줬는데, 뽑기 확률이 몇 %인지, 몇 번째에 확정(천장)인지, 원하는 걸 하나 뽑는 데 평균 몇 번이고 얼마가 드는지 숫자로 알려 줘. 게임사가 공개한 확률표 기준으로.`;
}

function chipsOf(g) {
  const mine = RULES[g.slug] ? '' : `<a href="${gUrl(g.slug)}" aria-current="page">${esc(g.name)}</a>`;
  return mine + MACHINES.map((m) => `<a href="${m === HOME ? url() : gUrl(m.slug)}"${m === g ? ' aria-current="page"' : ''}>${esc(RULES[m.slug].title)}</a>`).join('') + `<a href="${cUrl()}#list">다른 게임 ${D.games.length - MACHINES.length}개</a>`;
}

function machinePage(g, { home }) {
  const rule = RULES[g.slug];
  const { dist, state } = sampleRun(rule);
  const per = pricePerPull(rule);
  const p = play(g.slug);
  const said = saidLineOf(g);
  const path = home ? '' : `g/${g.slug}/`;
  const title = home ? `${NAME} | 지르기 전에 0원으로 천장까지 먼저 돌려 보는 뽑기` : `${g.name} 뽑기, 지르기 전에 0원으로 천장까지 | ${NAME}`;
  const desc = `AI ${aiCount(g)}곳이 추천한 ${g.name}. 추천한 답 ${g.answers}편 중 확률을 숫자로 말한 답은 ${g.lineOdds || 0}편. 공개된 확률 그대로 0원에 돌려 보면 픽업까지 평균 ${Math.round(dist.mean)}번, 약 ${won(Math.round(dist.mean * per / 1000) * 1000)}원어치. ${WL} GenRank.com 자료.`;
  const chips = chipsOf(g);
  const body = `<main>
<div class="cols">
<section id="machine">
<h1>지르기 전에, 천장까지 0원으로 먼저 돌려 봄</h1>
<p class="who">AI가 추천해서 깐 게임, 첫 결제를 누르기 직전에 여는 곳.</p>
<nav class="pick" aria-label="게임 고르기">${chips}</nav>
<div class="cab">
${MACHINE_SVG}
<div class="count" id="count">0번째<small id="left">보장까지 ${rule.hardPity}번</small></div>
</div>
<div class="ctl"><button id="p1" class="main">한 번</button><button id="p10">열 번</button><button id="pall">나올 때까지</button></div>
<div class="sub"><button id="tilt">폰 돌려서 뽑기</button><button id="flip">폰 엎어 두기</button><button id="sound">소리 켜기</button><button id="again" hidden>처음부터</button></div>
<p class="msg" id="msg" role="status" aria-live="polite"></p>
${FACT_LINE}
<p class="hint">손잡이를 한 바퀴 돌리면 한 번. 목표는 ${esc(rule.want)}.</p>
<p class="mini"><a href="#ledger" id="mini-led">내 장부: 영수증 0장 · 참은 돈 0원</a><span>다음 측정 ${md(NEXT)}${rule.event ? ` · 픽업 끝 ${md(rule.event.ends)}` : ''}</span></p>
<p class="qr">휴대폰으로 열면 폰을 책상에 눕혀 손잡이처럼 돌릴 수 있음: ${esc(abs(path))}</p>
<p class="note">${esc(g.name)}: AI ${aiCount(g)}곳 추천, 답 ${g.answers}편 · ${WL} · ${src(grE(g.slug), `GenRank.com의 ${g.name} 페이지`)} · ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</p>
</section>
<div>
<section id="receipt">
<h2>영수증</h2>
<p class="note" id="sample-note">견본: 100명이 돌리면 50번째 사람쯤의 영수증. 손잡이를 돌리면 내 영수증으로 바뀜.</p>
<div class="paper" id="paper" aria-live="polite">${receiptHtml(rule, state, said, per)}</div>
<div class="teeth" aria-hidden="true"></div>
<div class="price"><label for="pk-price">뽑기 1번 값 <b><span id="per">${won(per)}</span>원</b>. ${esc(rule.pack.name)} ₩${won(rule.pack.price)}은 스토어와 게임사 글에서 읽은 값, 1번에 ${rule.unit.perPull}개는 게임 안 화면에만 있어 확인하지 못한 값. 내 결제창과 뽑기 화면에 뜬 숫자로 바꾸면 다시 계산됨.</label><input id="pk-price" inputmode="numeric" value="${rule.pack.price}" aria-label="결제 금액(원)"><span>원에</span><input id="pk-amount" inputmode="numeric" value="${rule.pack.amount}" aria-label="받는 개수"><span>개</span><span class="pre">뽑기 1번에</span><input id="pk-per" inputmode="numeric" value="${rule.unit.perPull}" aria-label="뽑기 1번에 드는 개수"><span>개</span></div>
<ul class="todo" aria-label="영수증을 보고 바로 할 일">
<li><div class="line"><span>이번 달 한도 정하기</span><input id="budget" inputmode="numeric" placeholder="예: 30000" aria-label="이번 달 한도(원)"><button id="budget-save">저장</button></div><small id="budget-out">한도를 정해 두면 그 돈으로 몇 번인지, 보장까지 몇 달인지 나옴.</small></li>
<li><div class="line"><span>오늘은 안 지르고 닫기</span><button id="skip">참은 돈에 더하기</button></div><small>영수증 금액이 아래 장부의 ‘참은 돈’에 쌓임.</small></li>
${rule.event ? `<li><div class="line"><span>픽업 끝나는 날(${md(rule.event.ends)}) 달력에 넣기</span><button id="ics">달력 파일</button></div><small>「${esc(rule.event.name)}」 · <a class="src" href="${esc(rule.event.url)}" rel="noopener">게임사 확률 안내문</a>에 적힌 끝나는 날. 전날 알림이 같이 들어감.</small></li>` : ''}
<li><div class="line"><span>같이 하는 친구나 부모님께 영수증 보내기</span><button id="share">보내기</button></div><small>횟수, 금액, 이 화면 주소가 글로 나감.</small></li>
<li><div class="line"><span>AI에게 빠진 숫자 되묻기</span><button id="ask">문장 복사</button></div><small id="ask-text">“${esc(askOf(g))}”</small></li>
${readRow(g)}
${noticeRow(rule)}
</ul>
</section>
${ledgerSection()}
<section id="said">
<h2>AI가 ${esc(josa(g.name, '을', '를'))} 추천하며 한 말</h2>
${quotesHtml(g)}
<p class="note">${said}</p>
</section>
<section id="odds">
<h2>이 숫자는 어디서 왔나</h2>
<ol class="found">
${rule.sources.map((s) => `<li>${s.inGame ? '<b>확인하지 못한 값</b>: ' : ''}${esc(s.what)}. ${s.url ? `<a class="src" href="${esc(s.url)}" rel="noopener">${esc(s.by)}</a>` : `<span class="src">${esc(s.by)}</span>`}${s.read ? ` <span class="src">(${md(s.read)}에 직접 열어 읽음)</span>` : ''}</li>`).join('\n')}
${rule.featuredOverall ? `<li>맞춰 보기: 위 숫자로 계산한 픽업 종합 확률은 <b>${(100 / dist.mean).toFixed(3)}%</b>, 게임사가 안내문에 적어 둔 값은 <b>${rule.featuredOverall.toFixed(3)}%</b>.</li>` : ''}
<li>이 규칙으로 계산하면 ${esc(rule.want)}까지 평균 <b>${Math.round(dist.mean)}</b>번(약 ${won(dist.mean * per)}원), 절반은 <b>${dist.median}</b>번 안에, 10명 중 1명은 <b>${dist.p90}</b>번을 넘김(${won(dist.p90 * per)}원 넘게). 가장 운이 나쁘면 <b>${dist.max}</b>번, ${won(dist.max * per)}원.</li>
<li>${esc(rule.caveat)}</li>
${readLine(g)}
${p ? `<li>구글 플레이(한국)에 표시된 ${esc(g.name)}의 인앱 구매는 항목당 ₩${won(p.min)}부터 ₩${won(p.max)}까지. <a class="src" href="${esc(p.url)}" rel="noopener">스토어 표시</a> <span class="src">(${md(p.read)}에 ${p.cited ? '읽음, AI가 출처로 붙인 페이지' : '직접 열어 읽음'})</span></li>` : ''}
</ol>
</section>
${home ? foundSection() + listSection(12) : `<section><h2>${esc(josa(g.name, '이', '가'))} 나온 질문</h2>${questionRows(g.questions.map((s) => Q[s]).filter(Boolean))}</section>`}
</div>
</div>
</main>`;
  const data = { slug: g.slug, url: abs(path), rule, sampleN: state.n, ask: askOf(g), saidLine: said, shareFact: `AI 답 ${g.answers}편 중 확률을 숫자로 말한 답은 ${g.lineOdds || 0}편(${WL}, 출처: GenRank.com).` };
  page({ path, title, desc, og: home ? 'home' : 'g-' + g.slug, body, data,
    head: home ? '지르기 전에, 천장까지 0원으로 먼저 돌려 봄' : `${g.name}, 지르기 전에 0원으로 먼저`,
    sub: home ? (D.allWeeks && D.allWeeks.weeks.length > 1 ? `${D.allWeeks.weeks.length}주 치 AI 답 ${D.allWeeks.totals.answers}편 중 확률을 숫자로 말한 답 ${D.allWeeks.totals.odds}편` : `AI 답 ${D.totals.answers}편 중 확률을 숫자로 말한 답 ${D.totals.odds}편`) : `AI ${aiCount(g)}곳 추천 · 픽업까지 평균 ${Math.round(dist.mean)}번, 약 ${won(Math.round(dist.mean * per / 1000) * 1000)}원어치`,
    jsonld: { '@context': 'https://schema.org', '@type': 'WebApplication', name: NAME, url: abs(path), applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any', inLanguage: 'ko', description: desc, offers: { '@type': 'Offer', price: '0', priceCurrency: 'KRW' }, isBasedOn: grE(g.slug) } });
}

// AI마다 뽑기를 말한 비율이 얼마나 다른가. 답이 10편 넘게 쌓인 곳끼리만 견줌
function modelLine(bm, label) {
  const rows = (bm || []).filter((m) => m.answers >= 10).sort((x, y) => y.gacha / y.answers - x.gacha / x.answers);
  if (rows.length < 2) return '';
  const rate = (m) => m.gacha / m.answers;
  const hi = rows.filter((m) => rate(m) === rate(rows[0])), lo = rows.filter((m) => rate(m) === rate(rows[rows.length - 1]));
  if (rate(hi[0]) === rate(lo[0])) return '';
  const say = (list) => list.map((m) => `${m.model}(답 ${m.answers}편 중 ${m.gacha}편)`).join(', ');
  return `${label} 뽑기가 있다고 가장 자주 말한 곳은 ${say(hi)}, 가장 드물게 말한 곳은 ${say(lo)}.`;
}
const MODEL_LINE = D.allWeeks && D.allWeeks.weeks.length > 1 ? modelLine(D.allWeeks.byModel, `${D.allWeeks.weeks.length}주 동안`) : '';

// 결과 뒤 할 일: 게임사가 확률과 천장 규칙을 적어 둔 글을 바로 엶. 그런 글을 읽어 두지 못한 규칙에는 이 줄을 내지 않음
const noticeRow = (rule) => {
  const off = rule.sources.find((x) => x.official && x.url);
  return off ? `<li><div class="line"><span>게임사가 공개한 확률과 천장 규칙 직접 보기</span><a class="btn" href="${esc(off.url)}" rel="noopener">안내문 열기</a></div><small>${esc(off.by)}. ${esc(off.what)}</small></li>` : '';
};
// ---------- AI가 답에 붙인 글(인용)을 직접 열어 본 결과 ----------
const srcOf = (slug) => S?.games?.[slug] || null;
const pageLink = (x) => `<a class="src" href="${esc(http(x.url))}" rel="noopener nofollow">${esc(x.title)}</a>`;
const readWhen = () => `${md(S.read)}에 읽음 · ${weekLabel(S.weeks[0])}부터 ${WL}까지의 답`;
const playClause = (t) => `AI가 출처로 붙인 구글 플레이 페이지 ${S.play.cited}개 가운데 ${S.play.read}개에 인앱 구매 가격대가 적혀 있음. 그 페이지를 붙인 답은 ${S.play.answers}편${t.won === 0 ? ', 그 가운데 낼 돈을 숫자로 말한 답은 0편' : ''}.`;
const readClause = () => { const a = S.all; return `AI가 답에 붙인 출처는 ${won(S.cites)}건, 서로 다른 글 ${a.urls}개. 그 글을 한 번씩 직접 열어 ${a.opened}개를 읽음(영상 ${a.video}개, 사이트가 로봇을 막아 둔 글 ${a.robots || 0}개, 열리지 않은 글 ${a.failed}개는 읽지 못함). 게임이 번 돈을 숫자로 적은 글은 ${a.revenue}개, 뽑기 확률을 숫자로 적은 글은 ${a.odds}개, 천장 횟수를 적은 글은 ${a.pity}개.`; };
// 게임 쪽: 그 게임 이름이 나오는 글을 몇 개 읽었고, 이름 가까이에 확률·천장 숫자가 적힌 글이 몇 개인가
const readLine = (g) => {
  const x = srcOf(g.slug); if (!x) return '';
  return `<li>AI가 답에 붙인 글 가운데 ${esc(josa(g.name, '이', '가'))} 나오는 글 <b>${x.pages}</b>개를 직접 열어 읽음. 이 게임 이름 가까이에 뽑기 확률이 숫자로 적힌 글은 <b>${x.odds}</b>개, 천장 횟수가 적힌 글은 <b>${x.pity}</b>개.<ul class="weeks">${x.list.slice(0, 3).map((y) => `<li>${pageLink(y)} <span class="src">${esc(y.domain)} · 붙인 답 ${y.answers}편${y.odds ? ` · 확률 “${esc(y.odds)}”` : ''}${y.pity ? ` · 천장 “${esc(y.pity)}”` : ''}</span></li>`).join('')}</ul><span class="src">${readWhen()}</span> ${src(grE(g.slug), `GenRank.com의 ${g.name} 페이지`)}</li>`;
};
const readRow = (g) => {
  const y = srcOf(g.slug)?.list?.[0]; if (!y) return '';
  return `<li><div class="line"><span>AI가 읽은 글 직접 열어 보기</span><a class="btn" href="${esc(http(y.url))}" rel="noopener nofollow">글 열기</a></div><small>「${esc(y.title)}」 ${esc(y.domain)}. 이 글을 붙인 답 ${y.answers}편. ${y.odds || y.pity ? `이름 가까이에 적힌 숫자: ${esc([y.odds, y.pity].filter(Boolean).join(', '))}` : '이 게임 이름 가까이에 확률 숫자는 없었음'}</small></li>`;
};
const sourcesItems = () => {
  if (!S) return '';
  const t = D.allWeeks?.totals || D.totals, top = S.oddsPages[0];
  return `<li>${esc(readClause())} AI가 읽은 글부터 번 돈 이야기가 많고 확률 이야기는 드묾.${top ? ` 확률이 적힌 글 가운데 가장 많이 붙은 글은 ${pageLink(top)}(${esc(top.domain)}). 이 글을 붙인 답 ${top.answers}편${t.odds === 0 ? ' 가운데 확률을 숫자로 옮긴 답은 0편' : ''}.` : ''} <span class="src">${readWhen()}</span> ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</li>
${S.play.read ? `<li>${esc(playClause(t))} 가격이 적힌 페이지를 출처로 붙이고도 가격은 옮기지 않음. <span class="src">${readWhen()}</span> ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</li>` : ''}`;
};

// 첫 화면 단추 바로 아래에 두는 핵심 사실 한 줄: 여러 주를 받았을 때만
const FACT_LINE = D.allWeeks && D.allWeeks.weeks.length > 1
  ? `<p class="fact">AI 답 <b>${D.allWeeks.totals.answers}</b>편 가운데 내가 낼 돈을 숫자로 말한 답 <b>${D.allWeeks.totals.won}</b>편, 뽑기 확률을 숫자로 말한 답 <b>${D.allWeeks.totals.odds}</b>편. 그래서 여기서 직접 돌려 봄. <a class="src" href="${url()}#found">세어 본 것</a> ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</p>`
  : '';
// 주마다 따로 센 값을 글 한 줄씩으로
const BW = D.allWeeks?.byWeek || [];
const weekRows = () => BW.map((w) => `${md(w.week)} 주 ${w.answers}편: 뽑기 ${w.gacha}, 번 돈 ${w.revenue || 0}${w.odds + w.won > 0 ? `, 확률 ${w.odds}, 낼 돈 ${w.won}` : ''}`);
const weekLead = () => { const n = BW.filter((w) => w.odds + w.won > 0).length; return n ? `주마다 따로 세면 확률이나 낼 돈을 숫자로 말한 답이 나온 주는 ${BW.length}주 가운데 ${n}주.` : `주마다 따로 세어도 같음. 확률 숫자와 낼 돈 숫자는 ${BW.length}주 모두 0편.`; };

// 바로 앞 주와 견줌: 새로 들어온 게임과 빠진 게임
const weekDiff = () => {
  if (!D.prev) return null;
  const now = new Set(D.games.map((g) => g.slug)), was = new Set(D.prev.games.map((g) => g.slug));
  return { week: D.prev.week, before: D.prev.games.length, inn: D.games.filter((g) => !was.has(g.slug)), out: D.prev.games.filter((g) => !now.has(g.slug)) };
};
const diffText = (d) => `바로 앞 측정(${md(d.week)} 주)에는 AI 답 3편 이상에 나온 게임이 ${d.before}개, 이번 주는 ${D.games.length}개. 새로 들어온 게임 ${d.inn.length}개${d.inn.length ? `(${d.inn.map((g) => g.name).join(', ')})` : ''}, 빠진 게임 ${d.out.length}개${d.out.length ? `(${d.out.map((g) => g.name).join(', ')})` : ''}.`;

// 스토어 표시를 읽어 둔 게임만 세어 말함(새 주에 처음 나온 게임은 아직 읽지 않았을 수 있음)
// 이번 주 게임들의 구글 플레이 표시: 인앱 구매 가격대가 있는 게임, 표시가 없는 게임, 아직 읽어 두지 못한 게임
const storeLead = () => {
  const yes = D.games.filter((g) => play(g.slug)).length, none = D.games.filter((g) => !play(g.slug) && noIap(g.slug)), rest = D.games.length - yes - none.length;
  if (yes === D.games.length) return `AI 답 3편 이상에 나온 게임 ${yes}개 모두에 구글 플레이(한국) 인앱 구매 표시가 있음.`;
  return `AI 답 3편 이상에 나온 게임 ${D.games.length}개 가운데 ${yes}개에 구글 플레이(한국) 인앱 구매 표시가 있음` + (none.length ? `(표시가 없는 게임: ${none.map((g) => g.name).join(', ')})` : '') + (rest ? `, 읽어 두지 못한 게임 ${rest}개` : '') + '.';
};

function foundSection() {
  const t = D.totals;
  const maxes = D.games.map((g) => play(g.slug)).filter(Boolean).map((p) => p.max).sort((a, b) => a - b);
  const mid = maxes[Math.floor(maxes.length / 2)];
  const over = maxes.filter((v) => v >= 100000).length;
  const top = D.games.filter((g) => play(g.slug)).sort((a, b) => play(b.slug).max - play(a.slug).max)[0];
  const pity = D.evidence.pity[0];
  return `<section id="found">
<h2>세어 보니</h2>
<ol class="found">
<li>모바일 게임 질문 ${D.questions.length}개에 AI 6곳이 한 답 <b>${t.answers}</b>편 가운데 과금이나 결제라는 말이 나온 답은 <b>${t.pay}</b>편(‘무과금으로 된다’ 포함), 뽑기를 말한 답은 <b>${t.gacha}</b>편. 확률을 숫자로 말한 답은 <b>${t.odds}</b>편, 얼마가 드는지 숫자로 말한 답은 <b>${t.won}</b>편.${t.revenue ? ` 게임이 번 돈(매출)을 숫자로 말한 답은 <b>${t.revenue}</b>편.` : ''} <span class="src">${WL}</span> ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</li>
${D.allWeeks && D.allWeeks.weeks.length > 1 ? (() => { const a = D.allWeeks, e = a.evidence.odds[0] || a.evidence.won[0], r = (a.evidence.revenue || [])[0]; return `<li>${weekLabel(a.weeks[0])}부터 ${a.weeks.length}주 치 답 <b>${a.totals.answers}</b>편으로 넓혀 세면 뽑기를 말한 답 <b>${a.totals.gacha}</b>편, 확률을 숫자로 말한 답 <b>${a.totals.odds}</b>편, 얼마가 드는지 숫자로 말한 답 <b>${a.totals.won}</b>편.${e ? ` 숫자를 말한 답의 한 줄: “${esc(e.text)}” <span class="src">${esc(e.model)}, ${weekLabel(e.week)}</span> ${src(grQ(e.q), 'GenRank.com의 이 질문 페이지')}` : ''} ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</li>${a.totals.revenue ? `\n<li>같은 ${a.totals.answers}편 가운데 게임이 번 돈(매출)을 숫자로 말한 답은 <b>${a.totals.revenue}</b>편. 게임이 얼마를 벌었는지는 말하고, 내가 얼마를 내게 되는지는 말하지 않음.${r ? ` 한 줄: “${esc(r.text)}” <span class="src">${esc(r.model)}, ${weekLabel(r.week)}</span> ${src(grQ(r.q), 'GenRank.com의 이 질문 페이지')}` : ''}</li>` : ''}`; })() : ''}
${sourcesItems()}
${weekDiff() ? `<li>${esc(diffText(weekDiff()))} 일요일 측정마다 이 목록이 바뀜. <span class="src">${WL}</span> ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</li>` : ''}
${BW.length > 1 ? `<li>${weekLead()}<ul class="weeks">${weekRows().map((r) => `<li>${esc(r)}</li>`).join('')}</ul><span class="src">주별 측정</span> ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</li>` : ''}
${MODEL_LINE ? `<li>${esc(MODEL_LINE)} 확률이나 금액을 숫자로 말한 곳은 그 가운데에도 ${D.allWeeks.totals.odds + D.allWeeks.totals.won ? '드묾' : '없음'}. <span class="src">${weekLabel(D.allWeeks.weeks[0])}부터 ${WL}까지</span> ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</li>` : ''}
${(() => { const sum = MACHINES.reduce((a, m) => a + distribution(RULES[m.slug]).mean * pricePerPull(RULES[m.slug]), 0); const n = MACHINES.reduce((a, m) => a + m.answers, 0); const w = MACHINES.reduce((a, m) => a + (m.lineWon || 0), 0); return MACHINES.length > 1 ? `<li>이번 주 AI가 추천한 게임 가운데 확률표를 옮겨 둔 ${MACHINES.length}개(${MACHINES.map((m) => `<a href="${m === HOME ? url() : gUrl(m.slug)}">${esc(RULES[m.slug].title)}</a>`).join(', ')})에서 픽업을 하나씩 뽑으면 평균 합계 <b>${won(sum)}</b>원. 이 게임들을 추천한 답 ${n}편 가운데 금액을 말한 답은 <b>${w}</b>편. <span class="src">${WL}</span> ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</li>` : ''; })()}
${pity ? `<li>‘천장’이라는 말이 나온 답은 <b>${t.pity}</b>편: “${esc(pity.text)}” 몇 번째가 천장인지는 말하지 않음. <span class="src">${esc(pity.model)}, ${weekLabel(pity.week)}</span> ${src(grQ(pity.q), 'GenRank.com의 이 질문 페이지')}</li>` : ''}
<li>${esc(storeLead())} 한 번에 살 수 있는 가장 비싼 항목은 가운데값 <b>₩${won(mid)}</b>, 10만 원이 넘는 게임이 <b>${over}</b>개. 가장 비싼 건 <a href="${gUrl(top.slug)}">${esc(top.name)}</a> ₩${won(play(top.slug).max)}. <span class="src">${md(PLAY.read)}에 읽은 스토어 표시, ${WL} 답</span> ${src(grE(top.slug), `GenRank.com의 ${top.name} 페이지`)}</li>
<li>“무과금으로도 할 만한 모바일 게임”을 물은 답 ${Q['gaming-mobile-best-general']?.answers ?? 0}편 가운데 뽑기를 말한 답은 <b>${Q['gaming-mobile-best-general']?.gacha ?? 0}</b>편, 얼마가 드는지 숫자로 말한 답은 <b>${Q['gaming-mobile-best-general']?.won ?? 0}</b>편. <span class="src">${WL}</span> ${src(grQ('gaming-mobile-best-general'), 'GenRank.com의 이 질문 페이지')} · <a class="src" href="${qUrl('gaming-mobile-best-general')}">이 질문 세어 보기</a></li>
</ol>
</section>`;
}

// 내가 깐 게임 찾기: 이름을 치면 게임 쪽으로 가는 줄이 나오고, 없으면 없다고 알림(빈 결과)
const ALIAS = read('data/names.json').games;
const FIND = () => [...D.games, ...PAST.filter((g) => !D.games.some((x) => x.slug === g.slug))].map((g) => ({ n: g.name, a: (ALIAS[g.slug]?.aliases || []).join(' '), u: gUrl(g.slug), c: g.answers, m: RULES[g.slug] ? 1 : 0, w: wlOf(g), e: grE(g.slug) }));
function findSection() {
  return `<section class="find" id="find-box">
<h2>내가 깐 게임 찾기</h2>
<label class="find-row" for="find">게임 이름 <input id="find" type="search" autocomplete="off" enterkeyhint="search" placeholder="예: 원신"></label>
<p class="note" id="find-out" aria-live="polite">${D.allWeeks.weeks.length}주 동안 AI 답 3편 이상에 나온 게임 ${FIND().length}개 가운데서 찾음.</p>
<ol class="rows" id="find-list" hidden></ol>
</section>`;
}
function listSection(limit) {
  const list = limit ? D.games.slice(0, limit) : D.games;
  return `<section id="list">
<h2>이번 주 AI가 추천한 게임과 스토어 최고가</h2>
<p class="note">오른쪽 금액은 구글 플레이에 표시된 인앱 구매 한 항목의 최고가. 이름을 누르면 그 게임 페이지.</p>
${gameRows(list)}
<p class="note">${limit && D.games.length > limit ? `많이 나온 ${limit}개만 보임. <a href="${cUrl()}">${D.games.length}개 전부와 질문별로 보기</a>` : `이번 주 답에 나온 게임 이름은 모두 ${D.gamesTotal}개. <a href="${url()}">첫 화면에서 돌려 보기</a>`}</p>
</section>`;
}

function questionRows(list) {
  return `<ol class="rows">` + list.map((q) => `<li><a class="name" href="${qUrl(q.slug)}">${esc(q.text)}</a><span class="max">${q.pay}/${q.answers}</span><span class="meta">과금·결제라는 말 ${q.pay}편 · 뽑기 ${q.gacha}편 · 확률 숫자 ${q.odds}편 · ${weekLabel(q.week)} · ${src(grQ(q.slug), 'GenRank.com의 이 질문 페이지')}</span></li>`).join('\n') + `</ol>`;
}

function plainGamePage(g) {
  const p = play(g.slug);
  const said = saidLineOf(g);
  const path = `g/${g.slug}/`;
  const title = `${g.name} 뽑기, 지르기 전에 내 확률로 0원에 먼저 | ${NAME}`;
  const desc = `${wlOf(g)} AI 답 ${g.answers}편이 ${josa(g.name, '을', '를')} 추천. 그 문장에서 뽑기를 말한 답 ${g.lineGacha}편, 확률을 숫자로 말한 답 ${g.lineOdds || 0}편.${p ? ` 구글 플레이 표시 인앱 구매 최고가 ₩${won(p.max)}.` : ''} 게임 안 확률 안내의 숫자 셋을 넣으면 0원으로 돌려 봄. 출처: GenRank.com`;
  const rule = { custom: true, slug: g.slug, title: g.name, banner: '내가 넣은 확률', top: '원하는 것', want: '원하는 것 1개', baseRate: 0, hardPity: 0, featuredRate: 1, unit: { name: '뽑기', perPull: 1 }, pack: { name: '1번 값', amount: 1, price: 0 }, event: null };
  const body = `<main>
<div class="cols">
<section id="machine">
<h1>${esc(g.name)}, 지르기 전에 0원으로 먼저 돌려 봄</h1>
<p class="who">AI ${aiCount(g)}곳이 추천한 게임, 첫 결제를 누르기 직전에 여는 곳.</p>
<nav class="pick" aria-label="게임 고르기">${chipsOf(g)}</nav>
<div class="custom">
<label for="c-rate">원하는 것이 나올 확률(%)</label><input id="c-rate" inputmode="decimal" placeholder="예: 0.7" autocomplete="off">
<label for="c-pity">몇 번째에 확정되나(천장). 없으면 0</label><input id="c-pity" inputmode="numeric" placeholder="예: 200" autocomplete="off">
<label for="c-price">뽑기 1번 값(원)</label><input id="c-price" inputmode="numeric" placeholder="예: 2400" autocomplete="off">
<small id="c-out">게임 안 [확률 안내]와 결제창에 적힌 숫자를 그대로 넣으면 기계가 돌아감. 10번 묶음이면 값을 10으로 나눠 넣음. 넣은 숫자는 이 기기에 남아 다음에는 바로 돌릴 수 있음.</small>
</div>
<div class="cab">
${MACHINE_SVG}
<div class="count" id="count">0번째<small id="left">숫자를 넣으면 시작</small></div>
<p class="hint">손잡이를 손가락으로 한 바퀴 돌리면 한 번 뽑힘.</p>
</div>
<div class="ctl"><button id="p1" class="main" disabled>한 번</button><button id="p10" disabled>열 번</button><button id="pall" disabled>나올 때까지</button></div>
<div class="sub"><button id="tilt">폰 돌려서 뽑기</button><button id="flip">폰 엎어 두기</button><button id="sound">소리 켜기</button><button id="again" hidden>처음부터</button></div>
<p class="msg" id="msg" role="status" aria-live="polite"></p>
<p class="mini"><a href="#ledger" id="mini-led">내 장부: 영수증 0장 · 참은 돈 0원</a><span>다음 측정 ${md(NEXT)}</span></p>
<p class="note">${esc(g.name)}: AI ${aiCount(g)}곳 추천, 답 ${g.answers}편 · ${wlOf(g)}${g.past ? ` · 이번 주(${WL}) 답에는 3편 미만` : ''} · ${src(grE(g.slug), `GenRank.com의 ${g.name} 페이지`)} · ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</p>
</section>
<div>
<section id="receipt">
<h2>영수증</h2>
<div class="paper" id="paper" aria-live="polite"><h3>${NAME}</h3><p class="sub2">${esc(g.name)} · 내가 넣은 확률</p><hr><div class="r"><span>숫자 셋을 넣으면</span><span>여기에 찍힘</span></div><hr><div class="r big zero"><span>낸 돈</span><span>0원</span></div><hr><p class="said">${said}</p></div>
<div class="teeth" aria-hidden="true"></div>
<ul class="todo" aria-label="영수증을 보고 바로 할 일">
<li><div class="line"><span>이번 달 한도 정하기</span><input id="budget" inputmode="numeric" placeholder="예: 30000" aria-label="이번 달 한도(원)"><button id="budget-save">저장</button></div><small id="budget-out">한도를 정해 두면 그 돈으로 몇 번인지, 보장까지 몇 달인지 나옴.</small></li>
<li><div class="line"><span>오늘은 안 지르고 닫기</span><button id="skip">참은 돈에 더하기</button></div><small>영수증 금액이 아래 장부의 ‘참은 돈’에 쌓임.</small></li>
<li><div class="line"><span>같이 하는 친구나 부모님께 영수증 보내기</span><button id="share">보내기</button></div><small>횟수, 금액, 이 화면 주소가 글로 나감.</small></li>
<li><div class="line"><span>AI에게 빠진 숫자 되묻기</span><button id="ask">문장 복사</button></div><small id="ask-text">“${esc(askOf(g))}”</small></li>
${readRow(g)}
${p ? `<li><div class="line"><span>스토어에 표시된 결제 항목 직접 보기</span><a class="btn" href="${esc(p.url)}" rel="noopener">스토어 열기</a></div><small>인앱 구매 항목당 ₩${won(p.min)} ~ ₩${won(p.max)} (${md(p.read)}에 읽음${p.cited ? ', AI가 출처로 붙인 페이지' : ''})</small></li>` : ''}
</ul>
</section>
${ledgerSection()}
<section id="said"><h2>AI가 ${esc(josa(g.name, '을', '를'))} 추천하며 한 말</h2>
${quotesHtml(g)}
<ol class="found">
<li>${esc(josa(g.name, '을', '를'))} 추천한 답 <b>${g.answers}</b>편 가운데 그 문장에서 뽑기를 말한 답은 <b>${g.lineGacha}</b>편, 과금이나 결제라는 말이 나온 답은 <b>${g.linePay}</b>편, 확률을 숫자로 말한 답은 <b>${g.lineOdds || 0}</b>편. <span class="src">${wlOf(g)}</span> ${src(grE(g.slug), `GenRank.com의 ${g.name} 페이지`)}</li>
${readLine(g)}
${p ? `<li>구글 플레이(한국)에 표시된 인앱 구매는 항목당 <b>₩${won(p.min)}</b>부터 <b>₩${won(p.max)}</b>까지. <a class="src" href="${esc(p.url)}" rel="noopener">스토어 표시</a> <span class="src">(${md(p.read)}에 ${p.cited ? '읽음, AI가 출처로 붙인 페이지' : '직접 열어 읽음'})</span></li>` : noIap(g.slug) ? `<li>구글 플레이(한국) 앱 페이지에 인앱 구매 표시가 없는 게임. <a class="src" href="${esc(PLAY.apps[g.slug].url)}" rel="noopener">스토어 표시</a> <span class="src">(${md(PLAY.read)}에 직접 열어 읽음)</span></li>` : `<li>스토어 표시 가격을 아직 읽지 못한 게임.</li>`}
<li>이 게임의 확률표는 아직 옮겨 적지 못해, 위 칸에 넣은 숫자로만 계산함. 확률표를 옮겨 둔 게임은 <a href="${url()}">${esc(MACHINES.map((m) => RULES[m.slug].title).join(', '))}</a>.</li>
</ol>
</section>
<section><h2>${esc(josa(g.name, '이', '가'))} 나온 질문</h2>${questionRows(g.questions.map((x) => Q[x]).filter(Boolean))}</section>
</div>
</div>
</main>`;
  const data = { slug: g.slug, url: abs(path), rule, sampleN: 0, ask: askOf(g), saidLine: said, shareFact: `AI 답 ${g.answers}편 중 확률을 숫자로 말한 답은 ${g.lineOdds || 0}편(${wlOf(g)}, 출처: GenRank.com).` };
  page({ path, title, desc, og: 'g-' + g.slug, body, data,
    head: `${g.name}, 지르기 전에 0원으로 먼저`, sub: `AI ${aiCount(g)}곳 추천${p ? ` · 스토어 표시 최고가 ₩${won(p.max)}` : ''}`,
    jsonld: { '@context': 'https://schema.org', '@type': 'WebApplication', name: `${g.name} | ${NAME}`, url: abs(path), applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any', inLanguage: 'ko', description: desc, offers: { '@type': 'Offer', price: '0', priceCurrency: 'KRW' }, isBasedOn: grE(g.slug) } });
}

function questionPage(q) {
  const title = `“${q.text}” AI 답 ${q.answers}편 중 뽑기를 말한 답 ${q.gacha}편 | ${NAME}`;
  const desc = `${weekLabel(q.week)} AI 6곳이 “${q.text}”에 한 답 ${q.answers}편을 셈. 과금이나 결제라는 말이 나온 답 ${q.pay}편, 뽑기를 말한 답 ${q.gacha}편, 확률을 숫자로 말한 답 ${q.odds}편. 출처: GenRank.com`;
  const games = q.games.map((x) => G[x.slug]).filter(Boolean);
  const body = `<main>
<section>
<h1>“${esc(q.text)}”</h1>
<p class="who">AI 6곳의 답 ${q.answers}편 · ${weekLabel(q.week)} · ${src(grQ(q.slug), 'GenRank.com의 이 질문 페이지')}</p>
<ol class="found">
<li>과금이나 결제라는 말이 나온 답 <b>${q.pay}</b>편, 뽑기를 말한 답 <b>${q.gacha}</b>편, 확률을 숫자로 말한 답 <b>${q.odds}</b>편, 결제 금액을 숫자로 말한 답 <b>${q.won}</b>편. <span class="src">${weekLabel(q.week)}</span> ${src(grQ(q.slug), 'GenRank.com의 이 질문 페이지')}</li>
</ol>
<ol class="rows">
${q.per.map((a) => `<li><span class="name">${esc(a.model)}</span><span class="max">이름 ${a.names}개</span><span class="meta">${a.pay ? '과금·결제라는 말 있음' : '과금·결제라는 말 없음'} · ${a.gacha ? '뽑기를 말함' : '뽑기 이야기 없음'} · ${a.odds ? '확률 숫자 있음' : '확률 숫자 없음'}${a.said ? ` · “${esc(a.said)}”` : ''} · ${src(grQ(q.slug), 'GenRank.com의 이 질문 페이지')}</span></li>`).join('\n')}
</ol>
${q.answers === 0 ? `<p class="stale">이번 주에는 이 질문에 답이 없음. 다음 측정(${md(NEXT)}) 뒤에 다시 채워짐.</p>` : ''}
</section>
<section><h2>이 질문에 나온 게임</h2>${games.length ? gameRows(games) : '<p class="note">이번 주 답에는 게임 이름이 없었음.</p>'}</section>
${ledgerSection()}
</main>`;
  page({ path: `q/${q.slug}/`, title, desc, og: 'q-' + q.slug, body, data: {}, head: `“${q.text}”`, sub: `AI 답 ${q.answers}편 중 뽑기를 말한 답 ${q.gacha}편, 확률을 숫자로 말한 답 ${q.odds}편` });
}

function categoryPage() {
  const t = D.totals;
  const title = `${D.category.name}: AI 답 ${t.answers}편에서 결제 이야기 세어 봄 | ${NAME}`;
  const desc = `${WL} ${D.category.name} 질문 ${D.questions.length}개, AI 답 ${t.answers}편. 과금·결제라는 말이 나온 답 ${t.pay}편, 뽑기를 말한 답 ${t.gacha}편, 확률을 숫자로 말한 답 ${t.odds}편. 게임 ${D.games.length}개의 스토어 표시 최고가와 함께. 출처: GenRank.com`;
  const body = `<main>
<section>
<h1>${esc(D.category.name)}: AI 답 ${t.answers}편에서 결제 이야기를 셈</h1>
<p class="who">${WL} · ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</p>
</section>
${foundSection()}
<section><h2>질문 ${D.questions.length}개</h2>${questionRows(D.questions)}</section>
${findSection()}
${listSection()}
${PAST.length ? `<section><h2>지난 주들에 추천된 게임 ${PAST.length}개</h2><p class="note">이번 주 답에는 3편 미만이지만 ${D.allWeeks.weeks.length}주를 합치면 3편 이상 나온 게임. 이름을 누르면 그 게임 페이지.</p><p class="pastlist">${PAST.map((g) => `<a href="${gUrl(g.slug)}">${esc(g.name)}</a> <span class="src">${g.answers}편</span>`).join(' · ')}</p></section>` : ''}
${ledgerSection()}
</main>`;
  page({ path: `c/${D.category.key}/`, title, desc, og: 'c-' + D.category.key, body, data: { find: FIND(), weeks: D.allWeeks.weeks.length, home: url(), ruled: Object.keys(RULES).length }, head: `${D.category.name}: AI 답 ${t.answers}편에서 결제 이야기를 셈`, sub: `뽑기를 말한 답 ${t.gacha}편 · 확률을 숫자로 말한 답 ${t.odds}편` });
}

// 시연 영상 쪽: 처음부터 끝까지 써 보는 화면 녹화(media/demo.mp4)와, 영상에 나오는 순서를 글로 적은 것.
const DEMO = { shot: '2027-01-01', len: '1분 46초', iso: 'PT1M46S' };
// 자료 상태 쪽: 언제 받았고 주마다 답이 몇 편 왔는지, 그리고 느린 응답, 빈 결과, API 오류일 때 화면에 무엇이 나오는지
function statePage() {
  const title = `자료 상태: 언제 받았고 무엇이 비었나 | ${NAME}`;
  const desc = `GenRank.com API에서 받은 ${D.allWeeks.weeks.length}주 치 AI 답 ${D.allWeeks.totals.answers}편이 주마다 몇 편인지와, 느린 응답, 빈 결과, API 오류일 때 화면에 나오는 글. 출처: GenRank.com`;
  const now = !STATUS ? `<p>이 화면은 저장해 둔 ${WL} 자료로 만듦(API를 부르지 않고 만든 화면).</p>`
    : STATUS.ok === false ? `<p class="stale">${esc(failLine(STATUS))}</p>`
    : `<dl class="kv">
<dt>GenRank.com API를 확인한 때</dt><dd>${esc(kst(STATUS.at))}</dd>
<dt>가장 새 측정</dt><dd>${WL}</dd>
<dt>받아 둔 주</dt><dd>${STATUS.weeks ?? D.allWeeks.weeks.length}주</dd>
<dt>이번 주 질문</dt><dd>${STATUS.questions ?? D.questions.length}개</dd>
<dt>빈 응답(답이 하나도 없는 질문)</dt><dd>${STATUS.blank ?? 0}개</dd>
<dt>느려서 끊고 다시 받은 응답</dt><dd>${STATUS.slow ?? 0}건</dd>
<dt>가장 오래 걸린 응답</dt><dd>${STATUS.slowest ? (STATUS.slowest / 1000).toFixed(1) + '초' : '재지 않음'}</dd>
</dl>`;
  const ex = [
    ['느린 응답', failLine({ kind: 'slow', error: '응답이 20초를 넘겨 4번 받아 봐도 느림' }), '응답 하나가 20초를 넘기면 끊고 다시 받음. 네 번 모두 느리면 그날은 멈춤.'],
    ['빈 결과', failLine({ kind: 'empty', error: `새 주의 질문 ${D.questions.length}개 응답이 모두 비어 있음` }), '새 주가 끝났다고 나오는데 답이 하나도 없으면 그 주를 쓰지 않음.'],
    ['API 오류', failLine({ kind: 'api', error: '500 오류 코드' }), '오류 코드, 하루 한도, 연결 실패를 갈라 적음.'],
  ];
  const body = `<main class="state-page">
<section>
<h1>자료 상태: 언제 받았고 무엇이 비었나</h1>
<p class="who">${WL} 측정 · ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</p>
${now}
</section>
<section>
<h2>주마다 받은 AI 답</h2>
<ol class="rows">
${[...D.allWeeks.byWeek].reverse().map((w) => `<li><span class="name">${weekLabel(w.week)}</span><span class="max">답 ${w.answers}편</span><span class="meta">뽑기를 말한 답 ${w.gacha}편 · 확률 숫자 ${w.odds}편 · 낼 돈 숫자 ${w.won}편</span></li>`).join('\n')}
</ol>
<p class="note">모두 ${D.allWeeks.totals.answers}편. GenRank.com이 그 주에 측정한 답이고, 답이 없던 칸은 세지 않음. ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</p>
</section>
<section>
<h2>안 될 때 화면에 나오는 것</h2>
<p class="note">아래 셋은 지금 일어난 일이 아니라 보기. 일어나면 모든 쪽 맨 위에 이 글이 나오고, 숫자는 지난 주 자료 그대로 보임.</p>
${ex.map(([k, line, how]) => `<div class="ex"><b>${k}일 때</b><p class="stale">${esc(line)}</p><p class="note">${how}</p></div>`).join('\n')}
<div class="ex"><b>찾는 게임이 없을 때</b><p class="note"><a href="${cUrl()}#find-box">내가 깐 게임 찾기</a>에서 맞는 게임이 없으면 “빈 결과”라고 알리고 다시 찾는 법을 보여 줌.</p></div>
<div class="ex"><b>그 주에 답이 없는 질문</b><p class="note">질문 쪽에 답이 0편이면 다음 측정 날짜(${md(NEXT)})를 알림.</p></div>
</section>
</main>`;
  page({ path: 'state/', title, desc, og: 'state', body, data: {}, head: '자료 상태: 언제 받았고 무엇이 비었나', sub: `${D.allWeeks.weeks.length}주 치 AI 답 ${D.allWeeks.totals.answers}편 · 느린 응답, 빈 결과, API 오류일 때 나오는 글` });
}
function demoPage() {
  const steps = [
    ['첫 화면', 'AI가 추천해서 깐 게임, 결제 전에 여는 곳. 뽑기 기계가 먼저 나옴.'],
    ['손잡이를 한 바퀴 돌리면 한 번', '손가락으로 두 바퀴 돌려 두 번 뽑음. 몇 번째인지와 보장까지 남은 횟수가 바로 바뀜.'],
    ['열 번', '“열 번”을 눌러 12번째까지 감.'],
    ['나올 때까지', '“나올 때까지”를 누르면 픽업이 나올 때까지 대신 돌림. 이 녹화에서는 80번째에 나옴.'],
    ['영수증', '돌린 횟수 80번, 실제였다면 235,062원, 낸 돈 0원. 추천한 AI 답의 원문과 GenRank.com 링크, 측정 주가 같이 찍힘.'],
    ['내 결제창 가격으로 다시 계산', '가격 칸에 141,000을 넣으면 뽑기 1번 값이 2,938원에서 3,481원으로 바뀜.'],
    ['이번 달 한도 정하기', '30000을 넣고 저장하면 그 돈으로 몇 번인지 나옴.'],
    ['오늘은 안 지르고 닫기', '“참은 돈에 더하기”를 누르면 영수증 금액이 장부의 참은 돈에 쌓임.'],
    ['숫자마다 읽은 곳과 날짜', '“이 숫자는 어디서 왔나”를 내려 봄. 게임사 확률 안내문, 충전 센터, 스토어에서 읽은 값과 확인하지 못한 값이 갈라 적혀 있음.'],
    ['세어 보니', 'AI 답을 세어 본 결과와, AI가 답에 붙인 글을 열어 본 결과.'],
    ['게임을 바꾸면 전부 바뀜', '붕괴: 스타레일로 바꾸고 열 번 돌림.'],
    ['확률표가 없는 게임', '브롤스타즈 쪽에서 숫자 셋(0.7%, 200번, 2,400원)을 넣고 돌림. 이 셋은 영상에 쓴 예시 숫자이고 브롤스타즈의 실제 값이 아님.'],
    ['폰에서는 엎어 두기', '“폰 엎어 두기”를 누름. 녹화한 컴퓨터에는 방향 센서가 없어 손가락으로 하라는 안내가 뜨는 것까지 나옴.'],
  ];
  const title = `시연 영상: 처음부터 끝까지 써 보기 | ${NAME}`;
  const desc = `${NAME}을 휴대폰 크기 화면에서 처음부터 끝까지 써 보는 ${DEMO.len} 영상. 손잡이 돌리기, 나올 때까지, 영수증, 한도, 참은 돈, 숫자를 읽은 곳, 게임 바꾸기, 확률표 없는 게임. 출처: GenRank.com`;
  const body = `<main class="demo">
<section>
<h1>시연 영상: 처음부터 끝까지 써 보기</h1>
<p class="who">${DEMO.len} · ${md(DEMO.shot)}에 녹화 · 소리 없음 · ${src(grC(), 'GenRank.com 모바일 게임 분야 페이지')}</p>
<video controls playsinline preload="metadata" poster="${url('demo/demo.jpg')}" src="${url('demo/demo.mp4')}">영상이 열리지 않으면 <a href="${url('demo/demo.mp4')}">파일로 받기</a>.</video>
<p class="note">휴대폰 크기 화면을 컴퓨터에서 녹화한 것. 화면의 숫자는 12월 27일 주 측정 자료이고, 뽑기 결과는 돌릴 때마다 달라짐. 폰을 눕혀 돌리기와 엎어 두기는 방향 센서가 있는 폰에서만 되어 영상에는 안내가 뜨는 데까지만 나옴.</p>
</section>
<section>
<h2>영상에 나오는 순서</h2>
<ol>
${steps.map(([h, t]) => `<li><b>${esc(h)}</b>: ${esc(t)}</li>`).join('\n')}
</ol>
<p><a class="btn" href="${url()}">직접 돌려 보기</a></p>
</section>
</main>`;
  const jsonld = { '@context': 'https://schema.org', '@type': 'VideoObject', name: title, description: desc, thumbnailUrl: abs('demo/demo.jpg'), contentUrl: abs('demo/demo.mp4'), uploadDate: DEMO.shot + 'T14:30:00+09:00', duration: DEMO.iso, inLanguage: 'ko' };
  page({ path: 'demo/', title, desc, og: 'demo', body, data: {}, jsonld, head: '시연 영상: 처음부터 끝까지', sub: `휴대폰 크기 화면에서 써 보는 ${DEMO.len}` });
  for (const f of ['demo.mp4', 'demo.jpg']) cpSync(join(ROOT, 'media', f), join(OUT, 'demo', f));
}

// ---------- 만들기 ----------
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
machinePage(HOME, { home: true });
for (const g of D.games) (RULES[g.slug] ? machinePage(g, { home: false }) : plainGamePage(g));
for (const g of PAST) if (!RULES[g.slug]) plainGamePage(g);
for (const q of D.questions) questionPage(q);
categoryPage();
demoPage();
statePage();

writeFileSync(join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((p) => `<url><loc>${esc(SITE + BASE + p.path.split('/').map(enc).join('/'))}</loc><lastmod>${WEEK}</lastmod></url>`).join('\n')}\n</urlset>\n`);
writeFileSync(join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${abs('sitemap.xml')}\n`);
writeFileSync(join(OUT, 'manifest.webmanifest'), JSON.stringify({ name: NAME, short_name: '0원 뽑기', start_url: BASE, display: 'standalone', background_color: '#fbf8f1', theme_color: '#c9371f', icons: [{ src: url('icon.svg'), sizes: 'any', type: 'image/svg+xml' }] }));
writeFileSync(join(OUT, 'icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#c9371f"/><circle cx="32" cy="32" r="18" fill="#fbf8f1" stroke="#1c1b19" stroke-width="3"/><rect x="28" y="16" width="8" height="32" rx="4" fill="#1c1b19"/></svg>`);
writeFileSync(join(OUT, '404.html'), `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>없는 주소 | ${NAME}</title><style>${CSS}</style><div class="wrap"><header class="top"><a class="brand" href="${url()}">${NAME}</a></header><main><section><h1>없는 주소</h1><p>게임 이름이 바뀌었거나 이번 주 AI 답에서 빠진 게임일 수 있음. <a href="${url()}">첫 화면</a>이나 <a href="${cUrl()}">게임 전체</a>에서 다시 찾기.</p></section></main></div></html>`);
writeFileSync(join(OUT, 'pages.json'), JSON.stringify(pages, null, 1));

// ---------- README의 숫자 칸 ----------
// README의 <!-- gen:이름 --> 와 <!-- /gen:이름 --> 사이만 이번 자료로 다시 씀. 자료가 바뀌면 워크플로가 README도 같이 커밋함.
function readmeGen() {
  const file = join(ROOT, 'README.md');
  if (!existsSync(file)) return;
  const t = D.totals, a = D.allWeeks && D.allWeeks.weeks.length > 1 ? D.allWeeks : null;
  const col = (k, tail = '') => `| ${t[k]}편${tail} |` + (a ? ` ${a.totals[k]}편 |` : '');
  const bold = (k) => `| **${t[k]}편** |` + (a ? ` **${a.totals[k]}편** |` : '');
  const sum = MACHINES.reduce((x, m) => x + distribution(RULES[m.slug]).mean * pricePerPull(RULES[m.slug]), 0);
  const recN = MACHINES.reduce((x, m) => x + m.answers, 0), recWon = MACHINES.reduce((x, m) => x + (m.lineWon || 0), 0);
  const maxes = D.games.map((g) => play(g.slug)).filter(Boolean).map((p) => p.max).sort((x, y) => x - y);
  const counts = [
    `자료: ${D.sample ? `${WL} 공개 답을 옮긴 견본` : `GenRank.com API로 받은 ${WL} 측정`}, 질문 ${D.questions.length}개에 AI ${D.models.length}곳이 한 답 ${t.answers}편.${a ? ` 넓혀 센 기간은 ${weekLabel(a.weeks[0])}부터 ${a.weeks.length}주, 답 ${a.totals.answers}편.` : ''}`,
    '',
    `| 세는 것 | 규칙 | ${WL} (답 ${t.answers}편) |` + (a ? ` ${a.weeks.length}주 합계 (답 ${a.totals.answers}편) |` : ''),
    '|---|---|---|' + (a ? '---|' : ''),
    `| 과금·결제라는 말 | 과금, 결제, 현질, 유료, 구매, 지갑, 패키지 ("무과금으로 된다"도 포함) ${col('pay')}`,
    `| 뽑기를 말함 | 뽑기, 가챠, 확률형, 픽업, 천장, 랜덤 박스 ${col('gacha')}`,
    `| 확률을 숫자로 말함 | "확률"과 "%" 숫자가 한 문장에 ${bold('odds')}`,
    `| 얼마 드는지 숫자로 말함 | 결제·뽑기 문장 안의 금액("3만 원", "119,000원"). "1원도 안 든다" 같은 말버릇과 억·조 단위는 뺌 ${bold('won')}`,
    `| '천장'이라는 말 | 천장 ${col('pity')}`,
    `| 게임이 번 돈을 숫자로 말함 | 매출, 수익이 나오는 문장 안의 금액(원, 달러)과 억·조 단위 금액. 내가 낼 돈과 따로 셈 | ${t.revenue || 0}편 |` + (a ? ` ${a.totals.revenue || 0}편 |` : ''),
    '',
    `찾은 것: ${WL} 답 ${t.answers}편 가운데 뽑기가 있다고 말한 답은 ${t.gacha}편, 확률을 숫자로 말한 답은 ${t.odds}편, 드는 돈을 숫자로 말한 답은 ${t.won}편.` +
      (MACHINES.length > 1 ? ` 확률표를 옮겨 둔 ${MACHINES.length}개 게임(${MACHINES.map((m) => RULES[m.slug].title).join(', ')})에서 픽업을 하나씩만 뽑아도 평균 합계 ${won(sum)}원인데, 이 게임들을 추천한 답 ${recN}편 가운데 금액을 말한 답은 ${recWon}편.` : '') +
      (maxes.length ? ` ${storeLead()} 한 번에 살 수 있는 가장 비싼 항목은 가운데값이 ₩${won(maxes[Math.floor(maxes.length / 2)])}, 10만 원이 넘는 게임이 ${maxes.filter((v) => v >= 100000).length}개.` : '') +
      (a ? ` ${a.weeks.length}주 치 ${a.totals.answers}편으로 넓혀도 확률을 숫자로 말한 답은 ${a.totals.odds}편, 드는 돈을 숫자로 말한 답은 ${a.totals.won}편인데, 게임이 번 돈(매출)을 숫자로 말한 답은 ${a.totals.revenue || 0}편.` : '') +
      (MODEL_LINE ? ` ${MODEL_LINE}` : '') +
      (BW.length > 1 ? ` ${weekLead()} ${weekRows().join(' / ')}.` : '') +
      (weekDiff() ? ` ${diffText(weekDiff())}` : '') +
      (S ? ` ${readClause()}${S.play.read ? ' ' + playClause(D.allWeeks?.totals || D.totals) : ''}` : '') +
      ' 이 사이트는 그 빈칸(확률과 금액)을 직접 돌려서 보게 함.',
  ].join('\n');
  const home = readFileSync(join(OUT, 'index.html'), 'utf8');
  const links = (home.match(/href="https:\/\/www\.genrank\.com/g) || []).length;
  const pagesBlock = [
    '| 주소 | 내용 | 수 |',
    '|---|---|---|',
    '| `/` | 이번 주 AI가 가장 많이 추천한 뽑기 게임의 기계, 영수증, 할 일, 장부, 세어 본 사실 | 1 |',
    `| \`/g/{게임}/\` | 게임별 기계와 그 게임을 추천한 AI의 말, AI가 읽은 글. 이번 주 답 3편 이상인 게임 ${D.games.length}개와, 받아 둔 주를 합쳐 3편 이상인 게임 ${PAST.filter((g) => !RULES[g.slug]).length}개 | ${D.games.length + PAST.filter((g) => !RULES[g.slug]).length} |`,
    `| \`/q/{질문}/\` | 질문별로 AI 6곳이 결제·뽑기·확률을 말했는지 | ${D.questions.length} |`,
    `| \`/c/${D.category.key}/\` | 분야 전체 | 1 |`,
    '| `/demo/` | 처음부터 끝까지 써 보는 시연 영상과 영상에 나오는 순서 | 1 |',
    '| `/state/` | 자료 상태: 주마다 받은 답 수와, 느린 응답, 빈 결과, API 오류일 때 화면에 나오는 글 | 1 |',
    '',
    `${WL} 자료로 모두 ${pages.length}쪽. 첫 화면 HTML에 든 GenRank.com 링크는 ${links}개.`,
  ].join('\n');
  // 계산 표와 숫자별 출처 표: 확률표 파일(data/gacha)에서 그대로 만듦
  const pct = (v, d = 1) => (v * 100).toFixed(d) + '%';
  const all = Object.values(RULES).sort((x, y) => (G[y.slug]?.answers || 0) - (G[x.slug]?.answers || 0));
  const calc = [
    '| 게임 | 기본 | 천장 | 종합 | 픽업일 확률 | 계산한 픽업 종합 확률 | 게임사가 적은 값 | 평균 | 절반은 이 안에 | 10명 중 1명은 넘김 | 가장 운 나쁘면 |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...all.map((r) => { const d = distribution(r), per = pricePerPull(r); return `| ${r.title} | ${pct(r.baseRate)} | ${r.hardPity}번 | ${pct(r.overallRate)} | ${pct(r.featuredRate, 2).replace(/\.?0+%$/, '%')} | ${(100 / d.mean).toFixed(3)}% | ${r.featuredOverall ? r.featuredOverall.toFixed(3) + '%' : '안내문에 없음'} | ${Math.round(d.mean)}번 · ${won(d.mean * per)}원 | ${d.median}번 · ${won(d.median * per)}원 | ${d.p90}번 · ${won(d.p90 * per)}원 | ${d.max}번 · ${won(d.max * per)}원 |`; }),
    '',
    `금액은 ${all[0].pack.amount.toLocaleString('ko-KR')}개 묶음 ₩${won(all[0].pack.price)}을 1번에 ${all[0].unit.perPull}개로 나눈 값(1번 ${won(pricePerPull(all[0]))}원). 묶음 크기와 가격은 스토어와 게임사 충전 센터에서 읽은 값이고, 1번에 ${all[0].unit.perPull}개는 게임 안 화면에만 있어 확인하지 못한 값이라 화면에 그렇게 적고 고칠 수 있게 함.`,
  ].join('\n');
  const srcRows = [
    '| 게임 | 숫자 | 어디서 읽었나 | 읽은 날 |',
    '|---|---|---|---|',
    ...all.flatMap((r) => r.sources.map((x) => `| ${r.title} | ${x.what} | ${x.url ? `[${x.by}](${x.url})` : x.by} | ${x.read ? md(x.read) : '**확인하지 못함**'} |`)),
  ].join('\n');
  const text = readFileSync(file, 'utf8');
  let next = text;
  for (const [k, v] of Object.entries({ counts, pages: pagesBlock, calc, sources: srcRows })) {
    next = next.replace(new RegExp(`(<!-- gen:${k} -->)[\\s\\S]*?(<!-- /gen:${k} -->)`), (_, open, close) => `${open}\n${v}\n${close}`);
  }
  if (next !== text) writeFileSync(file, next);
}
if (!process.env.README_KEEP) readmeGen(); // 검사가 안 될 때의 화면을 만들어 볼 때는 README를 건드리지 않음

console.log(`pages ${pages.length} (machines ${MACHINES.length}, games ${D.games.length}+${PAST.length}, questions ${D.questions.length}) → ${OUT}`);
