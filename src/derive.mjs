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
  // 이번 주에는 3편 미만이지만 받아 둔 주를 합치면 3편 이상 나온 게임: 게임 쪽을 따로 만듦
  past: (() => { const now = new Set(latest.games.map((g) => g.slug)); return all.games.filter((g) => !now.has(g.slug) && g.answers >= 3).map((g) => ({ ...g, past: true })); })(),
  // 바로 앞 주에 3편 이상 나온 게임: 이번 주에 새로 들어온 게임과 빠진 게임을 말하는 데 씀
  prev: weeks.length > 1 ? { week: weeks[weeks.length - 2], games: analyze(load(weeks[weeks.length - 2]), { minAnswers: 3, names }).games.map((g) => ({ slug: g.slug, name: g.name, answers: g.answers })) } : null,
  // 여러 주를 합쳐 센 값: '세어 보니'의 큰 숫자에 씀
  allWeeks: { weeks: all.weeks, totals: all.totals, byModel: all.byModel, byWeek: weeks.map((w) => ({ week: w, ...analyze(load(w), { names }).totals })), evidence: { odds: all.evidence.odds.slice(0, 5), won: all.evidence.won.slice(0, 5), pity: all.evidence.pity.slice(0, 5), revenue: all.evidence.revenue.slice(0, 5) }, questions: all.questions.length },
}, null, 1));
console.log(`${latestWeek} 주: 답 ${latest.totals.answers}편, 게임 ${latest.gamesTotal}개. 합쳐서 ${all.weeks.length}주 ${all.totals.answers}편.`);

