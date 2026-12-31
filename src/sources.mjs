// AI 답마다 GenRank.com API가 붙여 준 인용(responses[].citations)의 글을 한 번씩 직접 열어,
// 그 글에 뽑기 확률·천장 횟수·내가 낼 돈·게임이 번 돈이 숫자로 적혀 있는지 셈.
// "AI는 숫자를 말하지 않았는데, AI가 읽은 글에는 있었나"를 보려는 것.
// 글 내용은 저장하지 않음. 글마다 "열었나, 어떤 숫자가 있었나"만 data/raw/_pages.json(캐시)에 남기고
// 세어 본 결과를 data/sources.json으로 냄. 글 하나에 요청은 한 번, 같은 사이트는 한 줄로 천천히.
// 사이트의 robots.txt가 막아 둔 주소는 열지 않고 '막아 둔 글'로만 셈.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromApi } from './analyze.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data/raw');
const CACHE = join(RAW, '_pages.json');
const OUT = join(ROOT, 'data/sources.json');
const BUDGET = +(process.env.SOURCES_SECONDS || 420) * 1000; // 한 번 돌 때 글을 여는 데 쓰는 시간
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 글에서 숫자 찾기 ----------
const GACHA = /뽑기|가챠|소환|모집|기원|워프|튜닝|픽업|천장|gacha|pull|summon|banner|pity/i;
const ODDS = /(?:확률|출현율|당첨률|drop rate|rate|chance|odds)[^.。!?\n]{0,24}?(\d{1,2}(?:\.\d{1,3})?)\s?%|(\d{1,2}(?:\.\d{1,3})?)\s?%[^.。!?\n]{0,12}?(?:확률|rate|chance)/gi;
const PITY = /천장[^.。!?\n]{0,24}?(\d{2,3})\s?(?:회|번|뽑|연차|연)|(\d{2,3})\s?(?:회|번|뽑|연차|연)[^.。!?\n]{0,14}?(?:천장|확정|보장)|pity[^.。!?\n]{0,24}?(\d{2,3})\b|\b(\d{2,3})\s?(?:pulls|wishes|warps)\b/gi;
const PRICE = /(?:과금|결제|현질|패키지|월정액|패스|인앱|구매|충전)[^.。!?\n]{0,30}?(?:\d[\d,]{2,}|\d+(?:\.\d+)?\s?(?:만|천))\s?원|(?:\d[\d,]{2,}|\d+(?:\.\d+)?\s?(?:만|천))\s?원[^.。!?\n]{0,20}?(?:과금|결제|현질|패키지|월정액|패스|인앱|구매|충전)/;
const REVENUE = /(?:매출|수익|revenue|grossing)[^.。!?\n]{0,40}?(?:\d[\d,.]*\s?(?:억|조|만)\s?(?:원|달러)|\$\s?\d[\d,.]*\s?(?:million|billion|M|B)?)|(?:\d[\d,.]*\s?(?:억|조)\s?(?:원|달러)|\$\s?\d[\d,.]*\s?(?:million|billion))[^.。!?\n]{0,40}?(?:매출|수익|revenue)/i;
// 구글 플레이 앱 페이지에는 비슷한 앱들의 인앱 구매 가격대도 함께 실려 있음.
// 그래서 페이지의 정보 묶음(AF_initDataCallback) 가운데 그 앱의 꾸러미 이름이 들어 있는 묶음에 적힌
// '항목당 ₩최저 - ₩최고'만 그 앱의 가격대로 읽음. 그런 줄이 없으면 인앱 구매 표시가 없는 앱.
export function playRange(html, id) {
  for (const b of html.split('AF_initDataCallback(').slice(1)) {
    if (!b.includes('"' + id + '"')) continue;
    const m = /항목당\s?₩\s?([\d,]+)\s?[-~–]\s?₩\s?([\d,]+)/.exec(b);
    if (m) return { min: +m[1].replace(/,/g, ''), max: +m[2].replace(/,/g, '') };
  }
  return null;
}
const isPlay = (url) => { try { const u = new URL(url); return u.hostname === 'play.google.com' && u.pathname === '/store/apps/details'; } catch { return false; } };

export const toText = (html) => html
  .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&#160;/g, ' ').replace(/&#(\d{2,5});/g, (_, n) => String.fromCharCode(+n)).replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#37;|&percnt;/g, '%')
  .replace(/\s+/g, ' ');

// 글 하나를 읽고 남길 것: 뽑기 이야기 곁에 적힌 확률·천장 숫자, 그 숫자 가까이에 이름이 나온 게임
export function scan(text, games) {
  const t = text.slice(0, 400000);
  const near = (i, len, pad) => t.slice(Math.max(0, i - pad), i + len + pad);
  const hits = (re) => { const out = []; re.lastIndex = 0; for (let m; (m = re.exec(t)) && out.length < 60;) if (GACHA.test(near(m.index, m[0].length, 70))) out.push({ i: m.index, s: m[0].replace(/\s+/g, ' ').trim().slice(0, 40) }); return out; };
  const odds = hits(ODDS), pity = hits(PITY);
  const where = {}; // 게임 이름이 나온 자리
  for (const g of games) for (const n of g.names) for (let i = t.indexOf(n); i >= 0 && (where[g.slug] ||= []).length < 40; i = t.indexOf(n, i + n.length)) where[g.slug].push(i);
  const by = {};
  for (const [slug, pos] of Object.entries(where)) {
    // 그 게임 이름에서 가장 가까운 숫자만 그 게임 것으로 봄(120자 안)
    const nearest = (list) => { let best = null, gap = 120; for (const h of list) for (const x of pos) { const d = Math.abs(x - h.i); if (d < gap) { gap = d; best = h; } } return best ? best.s : null; };
    by[slug] = { odds: nearest(odds), pity: nearest(pity) };
  }
  return { odds: odds[0]?.s || null, pity: pity[0]?.s || null, price: PRICE.test(t), rev: REVENUE.test(t), games: by };
}

// ---------- 글 열기 ----------
async function capped(res, cap = 2_000_000) {
  const reader = res.body.getReader(); const chunks = []; let n = 0;
  while (n < cap) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); n += value.length; }
  reader.cancel().catch(() => {});
  const buf = Buffer.concat(chunks);
  const head = buf.subarray(0, 3000).toString('latin1');
  const cs = (/charset=["']?([\w-]+)/i.exec(res.headers.get('content-type') || '') || /<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || [])[1] || 'utf-8';
  try { return new TextDecoder(/euc-kr|ks_c_5601|cp949/i.test(cs) ? 'euc-kr' : 'utf-8').decode(buf); } catch { return buf.toString('utf8'); }
}

// ---------- robots.txt ----------
const UA = 'Mozilla/5.0 (compatible; link-reader/1.0)';
export function rulesFor(txt) {
  const groups = []; let cur = null, wasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(raw.replace(/#.*/, '').trim()); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') { if (!wasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(v.toLowerCase()); wasAgent = true; }
    else { wasAgent = false; if (cur && (k === 'allow' || k === 'disallow') && v) cur.rules.push({ allow: k === 'allow', path: v }); }
  }
  const mine = groups.filter((g) => g.agents.includes('link-reader'));
  return (mine.length ? mine : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);
}
export function permits(rules, path) {
  let best = null;
  for (const r of rules) {
    const end = r.path.endsWith('$'), body = end ? r.path.slice(0, -1) : r.path;
    const re = new RegExp('^' + body.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (end ? '$' : ''));
    if (re.test(path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return !best || best.allow;
}
const robots = new Map();
async function allowed(u) {
  if (!robots.has(u.origin)) robots.set(u.origin, (async () => {
    try {
      const res = await fetch(u.origin + '/robots.txt', { signal: AbortSignal.timeout(7000), headers: { 'User-Agent': UA } });
      return res.ok ? rulesFor(await capped(res, 300000)) : [];
    } catch { return []; }
  })());
  return permits(await robots.get(u.origin), u.pathname + u.search);
}

const target = (url) => {
  const u = new URL(url);
  if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) return null; // 영상은 글로 읽을 수 없음
  if (u.hostname === 'blog.naver.com') u.hostname = 'm.blog.naver.com';   // 본문이 첫 HTML에 오는 주소
  if (u.hostname === 'play.google.com') { u.searchParams.set('hl', 'ko'); u.searchParams.set('gl', 'KR'); }
  return u;
};

async function open(url, games) {
  let u; try { u = target(url); } catch { return { k: 'fail', s: 'url' }; }
  if (!u) return { k: 'video' };
  if (!(await allowed(u))) return { k: 'robots' };
  try {
    const res = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(12000), headers: { 'User-Agent': UA, 'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.5', Accept: 'text/html,text/plain;q=0.8' } });
    if (!res.ok) return { k: 'fail', s: res.status };
    if (!/html|text\/plain/i.test(res.headers.get('content-type') || '')) return { k: 'fail', s: 'type' };
    const html = await capped(res);
    const text = toText(html);
    if (text.length < 200) return { k: 'fail', s: 'empty' };
    const r = { k: 'ok', ...scan(text, games) };
    if (isPlay(u.href)) { const id = u.searchParams.get('id'); r.play = { id, ...(playRange(html, id) || {}) }; r.pv = 2; }
    return r;
  } catch (e) { return { k: 'fail', s: e.name === 'TimeoutError' ? 'slow' : 'net' }; }
}

// ---------- 모으기 ----------
async function main() {
  const weeks = existsSync(RAW) ? readdirSync(RAW).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort() : [];
  if (!weeks.length) { console.log('data/raw에 받은 주가 없음. data/sources.json을 그대로 둠.'); return; }
  const latest = weeks[weeks.length - 1];
  const load = (week) => readdirSync(join(RAW, week)).filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(RAW, week, f), 'utf8'))).filter((r) => !r._missing && r.question?.text).map(fromApi);
  const extra = existsSync(join(ROOT, 'data/names.json')) ? JSON.parse(readFileSync(join(ROOT, 'data/names.json'), 'utf8')).games : {};

  const urls = new Map(), dict = new Map();
  let answers = 0, cited = 0, cites = 0;
  for (const w of weeks) for (const q of load(w)) for (const a of q.answers) {
    answers++; if (a.cites?.length) cited++;
    for (const e of a.entities) if (!dict.has(e.slug)) dict.set(e.slug, e.name);
    for (const c of a.cites || []) {
      cites++;
      const x = urls.get(c.url) || { url: c.url, domain: c.domain, title: c.title, type: c.type, by: new Set(), models: new Set(), weeks: new Set(), q: new Set() };
      x.by.add(`${w}|${q.slug}|${a.model}`); x.models.add(a.model); x.weeks.add(w); x.q.add(q.slug); urls.set(c.url, x);
    }
  }
  const games = [...dict].map(([slug, name]) => ({ slug, name: extra[slug]?.name || name, names: [...new Set([extra[slug]?.name, name, ...(extra[slug]?.aliases || [])].filter((n) => n && n.length >= 2))] }));

  const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};
  const today = new Date().toISOString().slice(0, 10);
  // 구글 플레이 페이지는 읽는 규칙을 고쳤으므로(그 앱 자신의 묶음만), 옛 규칙으로 읽은 것은 다시 엶
  const stale = (r, u) => !r || r.v !== 2 || (r.k === 'ok' && isPlay(u) && r.pv !== 2) || (r.k === 'fail' && r.at < new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10));
  const todo = [...urls.keys()].filter((u) => stale(cache[u], u));
  const hosts = new Map(); for (const u of todo) { let h = 'x'; try { h = new URL(u).hostname; } catch {} (hosts.get(h) || hosts.set(h, []).get(h)).push(u); }
  const until = Date.now() + BUDGET; let done = 0;
  const lanes = [...hosts.values()];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let lane; (lane = lanes.shift());) for (const u of lane) {
      if (Date.now() > until) return;
      cache[u] = { ...(await open(u, games)), at: today, v: 2 }; done++;
      await sleep(350);
    }
  }));
  writeFileSync(CACHE, JSON.stringify(cache));

  // 세기
  const rows = [...urls.values()].map((x) => ({ ...x, answers: x.by.size, r: cache[x.url] }));
  const tally = (list) => {
    const ok = list.filter((x) => x.r?.k === 'ok');
    return {
      urls: list.length, opened: ok.length, video: list.filter((x) => x.r?.k === 'video').length, failed: list.filter((x) => x.r?.k === 'fail').length, robots: list.filter((x) => x.r?.k === 'robots').length, pending: list.filter((x) => !x.r).length,
      titleRevenue: list.filter((x) => /매출|수익|순위|랭킹|revenue|grossing|ranking/i.test(x.title || '')).length,
      titleOdds: list.filter((x) => /확률|천장|가챠|뽑기|픽업|pity|gacha/i.test(x.title || '')).length,
      odds: ok.filter((x) => x.r.odds).length, pity: ok.filter((x) => x.r.pity).length, price: ok.filter((x) => x.r.price).length, revenue: ok.filter((x) => x.r.rev).length,
    };
  };
  const slim = (x, slug) => ({ url: x.url, title: (x.title || x.domain).slice(0, 90), domain: x.domain, answers: x.answers, models: [...x.models], week: [...x.weeks].sort().pop(), q: [...x.q][0], odds: (slug ? x.r.games?.[slug]?.odds : x.r.odds) || null, pity: (slug ? x.r.games?.[slug]?.pity : x.r.pity) || null });
  const okRows = rows.filter((x) => x.r?.k === 'ok');
  const byGame = {};
  for (const g of games) {
    const mine = okRows.filter((x) => x.r.games?.[g.slug]);
    if (!mine.length) continue;
    const score = (x) => (x.r.games[g.slug].odds ? 4 : 0) + (x.r.games[g.slug].pity ? 2 : 0);
    byGame[g.slug] = { pages: mine.length, odds: mine.filter((x) => x.r.games[g.slug].odds).length, pity: mine.filter((x) => x.r.games[g.slug].pity).length, list: mine.sort((a, b) => score(b) - score(a) || b.answers - a.answers).slice(0, 5).map((x) => slim(x, g.slug)) };
  }
  // 구글 플레이: AI가 인용한 스토어 페이지에 적힌 인앱 구매 가격대
  const playRows = rows.filter((x) => isPlay(x.url));
  const apps = {};
  for (const x of playRows) {
    const p = x.r?.play; if (!p?.max) continue;
    const g = games.map((g) => ({ g, n: Math.max(0, ...g.names.filter((n) => (x.title || '').includes(n)).map((n) => n.length)) })).filter((m) => m.n).sort((a, b) => b.n - a.n)[0]?.g;
    if (g && !apps[g.slug]) apps[g.slug] = { id: p.id, min: p.min, max: p.max, url: `https://play.google.com/store/apps/details?id=${p.id}&hl=ko&gl=KR`, read: x.r.at, answers: x.answers };
  }
  const domains = Object.entries(rows.reduce((m, x) => { (m[x.domain] ||= { urls: 0, answers: 0 }); m[x.domain].urls++; m[x.domain].answers += x.answers; return m; }, {})).sort((a, b) => b[1].urls - a[1].urls).slice(0, 12).map(([domain, v]) => ({ domain, ...v }));
  const out = {
    read: okRows.map((x) => x.r.at).sort().pop() || today, weeks: [weeks[0], latest], answers, cited, cites,
    all: tally(rows), latest: { week: latest, ...tally(rows.filter((x) => x.weeks.has(latest))) },
    play: { cited: playRows.length, read: playRows.filter((x) => x.r?.play?.max).length, answers: new Set(playRows.filter((x) => x.r?.play?.max).flatMap((x) => [...x.by])).size, apps },
    domains,
    oddsPages: okRows.filter((x) => x.r.odds).sort((a, b) => b.answers - a.answers).slice(0, 8).map((x) => slim(x)),
    games: byGame,
  };
  writeFileSync(OUT, JSON.stringify(out, null, 1));
  const A = out.all;
  console.log(`인용: 답 ${answers}편 중 ${cited}편에 인용 ${cites}건, 서로 다른 글 ${A.urls}개. 이번에 연 글 ${done}개.`);
  console.log(`읽은 글 ${A.opened}개, 영상 ${A.video}개, 사이트가 막아 둔 글 ${A.robots}개, 못 연 글 ${A.failed}개, 아직 안 연 글 ${A.pending}개`);
  console.log('막아 둔 사이트', JSON.stringify(Object.entries(rows.filter((x) => x.r?.k === 'robots').reduce((m, x) => { m[x.domain] = (m[x.domain] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 15)));
  console.log(`읽은 글 가운데 확률 숫자 ${A.odds}개, 천장 횟수 ${A.pity}개, 낼 돈 ${A.price}개, 번 돈 ${A.revenue}개. 제목이 매출·순위 ${A.titleRevenue}개, 확률·뽑기 ${A.titleOdds}개`);
  console.log(`구글 플레이: 인용된 페이지 ${out.play.cited}개, 가격대를 읽은 페이지 ${out.play.read}개, 게임에 맞춘 것 ${Object.keys(apps).length}개`);
  console.log('못 연 까닭', JSON.stringify(rows.filter((x) => x.r?.k === 'fail').reduce((m, x) => { m[x.r.s] = (m[x.r.s] || 0) + 1; return m; }, {})));
  for (const [slug, v] of Object.entries(byGame).filter(([, v]) => v.odds || v.pity).sort((a, b) => b[1].odds - a[1].odds).slice(0, 40)) console.log(`  ${dict.get(slug)}: 글 ${v.pages}, 확률 ${v.odds}, 천장 ${v.pity} | ${v.list.filter((x) => x.odds || x.pity).slice(0, 3).map((x) => `${x.odds || ''} / ${x.pity || ''} @ ${x.url.slice(0, 80)}`).join(' || ')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error('인용한 글을 세지 못함:', e.message); });
