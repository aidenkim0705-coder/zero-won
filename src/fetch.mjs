// GenRank.com API에서 모바일 게임 질문의 AI 답을 받아 data/raw/{측정 주}/{질문}.json으로 저장.
// 쓰는 경로(모두 GET, language=ko):
//   /api/v2/runs                                  새로 끝난 측정 주가 있는지
//   /api/v2/categories/content-gaming-mobile/questions   모바일 게임 질문 목록
//   /api/v2/questions/{slug}/results?week=YYYY-MM-DD      그 주 AI 6곳의 답 원문과 답에 나온 게임
// 키는 환경 변수 GENRANK_API_KEY로만 받음. 받은 응답은 그대로 저장해 두고, 이미 받은 주는 다시 부르지 않음.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://www.genrank.com/api/v2';
const CATEGORY = process.env.CATEGORY || 'content-gaming-mobile';
const WEEKS = +(process.env.WEEKS || 8);
const KEY = process.env.GENRANK_API_KEY;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const status = (s) => writeFileSync(join(ROOT, 'data/status.json'), JSON.stringify({ ...s, at: new Date().toISOString() }, null, 1));

let gap = 6500; // 분당 10건 기준으로 시작하고, 응답 헤더의 한도를 보고 줄임
async function get(path, tries = 4) {
  for (let i = 0; i < tries; i++) {
    const res = await fetch(API + path, { headers: { Authorization: `Bearer ${KEY}`, Accept: 'application/json' } });
    const limit = +res.headers.get('x-ratelimit-limit');
    if (limit > 0) gap = Math.ceil(60000 / limit) + 300;
    if (res.status === 429 || res.status === 503) {
      const wait = (+res.headers.get('retry-after') || 30) * 1000;
      const body = await res.json().catch(() => ({}));
      if (body.code === 'QUOTA_EXCEEDED') throw new Error('오늘 치 API 한도를 다 씀. 내일 다시 받음.');
      console.log(`  ${res.status} → ${wait / 1000}초 기다림`);
      await sleep(wait + 500);
      continue;
    }
    const body = await res.json().catch(() => ({}));
    await sleep(gap);
    if (res.ok) return body;
    if (res.status === 404) return { _missing: body.code || 'NOT_FOUND' };
    throw new Error(`${res.status} ${body.code || ''} ${body.error || ''} (${path})`);
  }
  throw new Error(`응답이 계속 느림 (${path})`);
}

async function main() {
  if (!KEY || !KEY.startsWith('grk_')) { console.log('GENRANK_API_KEY가 없거나 키 모양이 아니어서 받지 않음. 저장해 둔 자료로 만듦.'); return; }
  const runs = await get(`/runs?language=ko&weeks=${Math.min(26, WEEKS + 2)}`);
  const weeks = [...new Set((runs.runs || []).filter((r) => r.status === 'completed' && r.scope !== 'regional').map((r) => r.week_start))].sort().reverse().slice(0, WEEKS);
  if (!weeks.length) throw new Error('끝난 측정 주가 없음');
  const cat = await get(`/categories/${CATEGORY}/questions?language=ko&limit=200`);
  if (cat._missing) throw new Error(`분야 ${CATEGORY}가 없음`);
  mkdirSync(join(ROOT, 'data/raw'), { recursive: true });
  writeFileSync(join(ROOT, 'data/raw/_category.json'), JSON.stringify({ key: cat.category.key, name: cat.category.name_ko, questions: cat.questions.map((q) => ({ slug: q.slug, text: q.text, status: q.status })) }, null, 1));
  const slugs = cat.questions.filter((q) => q.status === 'active' && !q.region_id).map((q) => q.slug);
  let got = 0, kept = 0, empty = 0;
  for (const week of weeks) {
    mkdirSync(join(ROOT, 'data/raw', week), { recursive: true });
    for (const slug of slugs) {
      const file = join(ROOT, 'data/raw', week, slug + '.json');
      if (existsSync(file)) { kept++; continue; }
      const res = await get(`/questions/${encodeURIComponent(slug)}/results?language=ko&week=${week}`);
      if (res._missing) { empty++; writeFileSync(file, JSON.stringify({ _missing: res._missing, question: { slug }, week_start: week, responses: [] })); continue; }
      writeFileSync(file, JSON.stringify(res));
      got++;
    }
  }
  status({ ok: true, latest: weeks[0], weeks: weeks.length, questions: slugs.length, got, kept, empty });
  console.log(`측정 주 ${weeks.length}개 × 질문 ${slugs.length}개: 새로 받음 ${got}, 저장분 ${kept}, 그 주 측정 없음 ${empty}`);
}

main().catch((e) => {
  // 받지 못해도 사이트는 저장해 둔 주로 계속 만들고, 화면 맨 위에 까닭을 알림
  console.error('받지 못함:', e.message);
  status({ ok: false, error: e.message });
});
