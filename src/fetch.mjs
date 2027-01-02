// GenRank.com API에서 모바일 게임 질문의 AI 답을 받아 data/raw/{측정 주}/{질문}.json으로 저장.
// 쓰는 경로(모두 GET, language=ko):
//   /api/v2/runs                                  새로 끝난 측정 주가 있는지
//   /api/v2/categories/content-gaming-mobile/questions   모바일 게임 질문 목록
//   /api/v2/questions/{slug}/results?week=YYYY-MM-DD      그 주 AI 6곳의 답 원문과 답에 나온 게임
// 키는 환경 변수 GENRANK_API_KEY로만 받음. 받은 응답은 그대로 저장해 두고, 이미 받은 주는 다시 부르지 않음.
// 안 될 때 세 가지를 갈라 data/status.json에 적고, 화면이 그 까닭을 알림:
//   느린 응답(slow): 응답 하나가 20초를 넘기면 끊고 다시 받음. 네 번 모두 느리면 멈춤
//   빈 결과(empty): 새 주의 질문 응답이 모두 비어 있으면 그 주를 쓰지 않고 다음 날 다시 받음
//   API 오류(api, quota, network): 오류 코드와 함께 멈춤
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// DATA_ROOT, GENRANK_API_BASE, RETRY_MS는 검사(test/fetch.mjs)가 가짜 API 서버로 느린 응답, 빈 결과, 오류를 일으켜 볼 때만 줌
const ROOT = process.env.DATA_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..');
const API = process.env.GENRANK_API_BASE || 'https://www.genrank.com/api/v2';
const BACKOFF = +(process.env.RETRY_MS || 2000);
const CATEGORY = process.env.CATEGORY || 'content-gaming-mobile';
const WEEKS = +(process.env.WEEKS || 8);
const KEY = process.env.GENRANK_API_KEY;
const TIMEOUT = +(process.env.TIMEOUT_MS || 20000); // 응답 하나를 기다리는 시간. 넘기면 느린 응답으로 봄
const seen = { slowest: 0, slow: 0 }; // 가장 오래 걸린 응답(ms), 느려서 끊은 횟수
class ApiError extends Error { constructor(kind, message) { super(message); this.kind = kind; } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const status = (s) => writeFileSync(join(ROOT, 'data/status.json'), JSON.stringify({ ...s, at: new Date().toISOString() }, null, 1));

let gap = 6500; // 분당 10건 기준으로 시작하고, 응답 헤더의 한도를 보고 줄임
async function get(path, tries = 4) {
  let busy = false;
  for (let i = 0; i < tries; i++) {
    const t0 = Date.now();
    let res;
    try {
      res = await fetch(API + path, { headers: { Authorization: `Bearer ${KEY}`, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT) });
    } catch (e) {
      if (e.name === 'TimeoutError' || e.name === 'AbortError') {
        seen.slow++;
        console.log(`  ${TIMEOUT / 1000}초 넘게 응답이 없음 → 다시 받음 (${i + 1}/${tries})`);
        await sleep(BACKOFF * (i + 1));
        continue;
      }
      throw new ApiError('network', `GenRank.com API에 닿지 못함 (${e.message})`);
    }
    seen.slowest = Math.max(seen.slowest, Date.now() - t0);
    const limit = +res.headers.get('x-ratelimit-limit');
    if (limit > 0) gap = Math.ceil(60000 / limit) + 300;
    if (res.status === 429 || res.status === 503) {
      const wait = (+res.headers.get('retry-after') || 30) * 1000;
      const body = await res.json().catch(() => ({}));
      if (body.code === 'QUOTA_EXCEEDED') throw new ApiError('quota', '오늘 치 API 한도를 다 씀. 내일 다시 받음.');
      busy = true;
      console.log(`  ${res.status} → ${wait / 1000}초 기다림`);
      await sleep(wait + 500);
      continue;
    }
    const body = await res.json().catch(() => ({}));
    await sleep(gap);
    if (res.ok) return body;
    if (res.status === 404) return { _missing: body.code || 'NOT_FOUND' };
    throw new ApiError('api', `${res.status} ${body.code || ''} ${body.error || ''} (${path})`);
  }
  if (busy) throw new ApiError('api', `기다리라는 응답(429, 503)이 ${tries}번 이어짐 (${path})`);
  throw new ApiError('slow', `응답이 ${TIMEOUT / 1000}초를 넘겨 ${tries}번 받아 봐도 느림 (${path})`);
}

async function main() {
  if (!KEY || !KEY.startsWith('grk_')) { console.log('GENRANK_API_KEY가 없거나 키 모양이 아니어서 받지 않음. 저장해 둔 자료로 만듦.'); return; }
  const runs = await get(`/runs?language=ko&weeks=${Math.min(26, WEEKS + 2)}`);
  const weeks = [...new Set((runs.runs || []).filter((r) => r.status === 'completed' && r.scope !== 'regional').map((r) => r.week_start))].sort().reverse().slice(0, WEEKS);
  if (!weeks.length) throw new ApiError('empty', '끝난 측정 주가 없음');
  const cat = await get(`/categories/${CATEGORY}/questions?language=ko&limit=200`);
  if (cat._missing) throw new ApiError('empty', `분야 ${CATEGORY}가 없음`);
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
  // 빈 결과: 가장 새 주의 질문 응답이 하나도 없으면 그 주는 아직 공개 전으로 보고 지움(다음 날 다시 받음). 화면은 앞 주 자료로 만들고 까닭을 알림
  const blank = slugs.filter((slug) => { const f = join(ROOT, 'data/raw', weeks[0], slug + '.json'); return !existsSync(f) || !(JSON.parse(readFileSync(f, 'utf8')).responses || []).length; }).length;
  if (slugs.length && blank === slugs.length) {
    rmSync(join(ROOT, 'data/raw', weeks[0]), { recursive: true, force: true });
    throw new ApiError('empty', `${weeks[0]} 주의 질문 ${slugs.length}개 응답이 모두 비어 있음`);
  }
  status({ ok: true, latest: weeks[0], weeks: weeks.length, questions: slugs.length, got, kept, empty, blank, slowest: seen.slowest, slow: seen.slow });
  console.log(`측정 주 ${weeks.length}개 × 질문 ${slugs.length}개: 새로 받음 ${got}, 저장분 ${kept}, 그 주 측정 없음 ${empty}`);
}

main().catch((e) => {
  // 받지 못해도 사이트는 저장해 둔 주로 계속 만들고, 화면 맨 위에 까닭을 알림
  console.error('받지 못함:', e.message);
  status({ ok: false, kind: e.kind || 'api', error: e.message, slowest: seen.slowest, slow: seen.slow });
});
