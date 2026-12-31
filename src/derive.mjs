// data/raw에 저장한 API 응답을 세어 data/derived.json을 만듦. 화면의 숫자는 전부 여기서 나옴.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, fromApi } from './analyze.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data/raw');
const weeks = existsSync(RAW) ? readdirSync(RAW).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort() : [];
if (!weeks.length) { console.log('data/raw에 받은 주가 없음. data/derived.json을 그대로 둠.'); process.exit(0); }

const load = (week) => readdirSync(join(RAW, week)).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(join(RAW, week, f), 'utf8'))).filter((r) => !r._missing && r.question?.text).map(fromApi);
const latestWeek = weeks[weeks.length - 1];
// 이름 맞추기 표: API가 영어 이름으로 준 게임의 한국어 이름과 답 안의 다른 표기
const names = existsSync(join(ROOT, 'data/names.json')) ? JSON.parse(readFileSync(join(ROOT, 'data/names.json'), 'utf8')).games : {};
// 게임 페이지는 그 주 답 3편 이상에 나온 게임만 만듦(한두 번 스친 이름은 세기만 함)
const latest = analyze(load(latestWeek), { minAnswers: 3, names });
const all = analyze(weeks.flatMap(load), { names });
const cat = existsSync(join(RAW, '_category.json')) ? JSON.parse(readFileSync(join(RAW, '_category.json'), 'utf8')) : { key: 'content-gaming-mobile', name: '모바일 게임' };

writeFileSync(join(ROOT, 'data/derived.json'), JSON.stringify({
  category: { key: cat.key, name: cat.name },
  ...latest,
  // 바로 앞 주에 3편 이상 나온 게임: 이번 주에 새로 들어온 게임과 빠진 게임을 말하는 데 씀
  prev: weeks.length > 1 ? { week: weeks[weeks.length - 2], games: analyze(load(weeks[weeks.length - 2]), { minAnswers: 3, names }).games.map((g) => ({ slug: g.slug, name: g.name, answers: g.answers })) } : null,
  // 여러 주를 합쳐 센 값: '세어 보니'의 큰 숫자에 씀
  allWeeks: { weeks: all.weeks, totals: all.totals, byModel: all.byModel, byWeek: weeks.map((w) => ({ week: w, ...analyze(load(w), { names }).totals })), evidence: { odds: all.evidence.odds.slice(0, 5), won: all.evidence.won.slice(0, 5), pity: all.evidence.pity.slice(0, 5), revenue: all.evidence.revenue.slice(0, 5) }, questions: all.questions.length },
}, null, 1));
console.log(`${latestWeek} 주: 답 ${latest.totals.answers}편, 게임 ${latest.gamesTotal}개. 합쳐서 ${all.weeks.length}주 ${all.totals.answers}편.`);

// 답마다 붙어 온 인용(citations)을 훑어 로그에 요약만 찍음
{
  const rows = weeks.flatMap((w) => load(w).flatMap((q) => (q.responses || []).filter((r) => r.status === 'ok' || r.response_text).map((r) => ({ w, slug: q.question?.slug, model: r.model_id, cites: r.citations || [] }))));
  const cited = rows.filter((r) => r.cites.length);
  const all = cited.flatMap((r) => r.cites.map((c) => ({ ...c, w: r.w, model: r.model })));
  const urls = new Map(); for (const c of all) urls.set(c.url, c);
  const count = (arr, f) => Object.entries(arr.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);
  console.log(`인용: 답 ${rows.length}편 중 인용이 붙은 답 ${cited.length}편, 인용 ${all.length}건, 서로 다른 주소 ${urls.size}개`);
  console.log('주별 서로 다른 주소', JSON.stringify(weeks.map((w) => [w, new Set(all.filter((c) => c.w === w).map((c) => c.url)).size])));
  console.log('AI별 인용 건수', JSON.stringify(count(all, (c) => c.model)));
  console.log('종류', JSON.stringify(count([...urls.values()], (c) => String(c.type))));
  console.log('도메인 상위', JSON.stringify(count([...urls.values()], (c) => c.domain).slice(0, 40)));
  const T = [...urls.values()];
  const odds = T.filter((c) => /확률|천장|가챠|뽑기|픽업|pity|gacha/i.test(c.title || ''));
  const rev = T.filter((c) => /매출|수익|순위|랭킹|revenue|grossing|ranking/i.test(c.title || ''));
  console.log(`제목에 확률·천장·뽑기·픽업: ${odds.length}개, 제목에 매출·순위: ${rev.length}개, 제목 없음 ${T.filter((c) => !c.title).length}개`);
  for (const c of odds.slice(0, 25)) console.log('  확률쪽:', c.domain, '|', String(c.title).slice(0, 60), '|', String(c.url).slice(0, 90));
  for (const c of rev.slice(0, 12)) console.log('  매출쪽:', c.domain, '|', String(c.title).slice(0, 60));
  console.log('주소 모양 보기', JSON.stringify(T.slice(0, 6).map((c) => String(c.url).slice(0, 110))));
}
