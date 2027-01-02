// 자료 받기(src/fetch.mjs)를 가짜 API 서버에 붙여서, 안 될 때를 실제로 일으켜 보고
//   1) data/status.json에 까닭이 맞게 적히는지 (느린 응답 slow, 빈 결과 empty, API 오류 api·quota·network)
//   2) 그 status로 만든 화면(src/build.mjs) 맨 위에 그 까닭이 글로 나오는지
// 를 봄. 진짜 GenRank.com API는 부르지 않고 키도 쓰지 않음(가짜 서버, 가짜 키).
// 쓰는 법: node test/fetch.mjs
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEEKS = ['2026-12-27', '2026-12-20'];
const SLUGS = ['q1', 'q2'];
let mode = 'ok';
let calls = 0;

// 가짜 API: 진짜와 같은 세 경로에 같은 모양으로 답함. mode에 따라 일부러 늦게 답하거나, 비운 채 답하거나, 오류를 돌려줌
const server = createServer((req, res) => {
  calls++;
  const u = new URL(req.url, 'http://x');
  const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'x-ratelimit-limit': '6000' }); res.end(JSON.stringify(body)); };
  if (mode === 'slow') return; // 끝까지 답하지 않음
  if (mode === 'slow-once' && calls === 1) return; // 첫 응답만 답하지 않음
  if (mode === 'api') return json(500, { code: 'INTERNAL_ERROR', error: '서버 오류' });
  if (mode === 'quota') return json(429, { code: 'QUOTA_EXCEEDED', error: '하루 한도' });
  if (u.pathname.endsWith('/runs')) return json(200, { runs: WEEKS.map((w) => ({ status: 'completed', scope: 'national', week_start: w })) });
  if (u.pathname.endsWith('/questions')) return json(200, { category: { key: 'content-gaming-mobile', name_ko: '모바일 게임' }, questions: SLUGS.map((s) => ({ slug: s, text: '질문 ' + s, status: 'active' })) });
  const week = u.searchParams.get('week');
  const slug = u.pathname.split('/').at(-2);
  const blank = mode === 'empty' && week === WEEKS[0];
  return json(200, { question: { slug }, week_start: week, responses: blank ? [] : [{ model: '가짜 AI', text: '가짜 답' }] });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const run = (file, env) => new Promise((done) => {
  const p = spawn(process.execPath, [join(ROOT, file)], { env: { ...process.env, ...env }, stdio: 'ignore' });
  p.on('exit', done);
});

// 한 가지 경우를 일으켜 보고, 적힌 status와 그것으로 만든 첫 화면을 돌려줌
async function scene(name, env = {}) {
  mode = name; calls = 0;
  const dir = mkdtempSync(join(tmpdir(), 'zw-fetch-'));
  mkdirSync(join(dir, 'data'), { recursive: true });
  await run('src/fetch.mjs', { DATA_ROOT: dir, GENRANK_API_BASE: base, GENRANK_API_KEY: 'grk_fake_for_test', TIMEOUT_MS: '200', RETRY_MS: '20', WEEKS: '2', ...env });
  const file = join(dir, 'data/status.json');
  const st = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  let html = '';
  if (st) {
    await run('src/build.mjs', { STATUS_FILE: file, OUT: '.preview/fail', README_KEEP: '1' });
    html = readFileSync(join(ROOT, '.preview/fail/index.html'), 'utf8');
  }
  const newest = existsSync(join(dir, 'data/raw', WEEKS[0]));
  const older = existsSync(join(dir, 'data/raw', WEEKS[1], 'q1.json'));
  rmSync(dir, { recursive: true, force: true });
  return { st, top: (html.match(/<p class="stale" id="fail">([\s\S]*?)<\/p>/) || [, ''])[1], state: (html.match(/<p class="state">([\s\S]*?)<\/p>/) || [, ''])[1], newest, older };
}

const fails = [];
const check = (ok, what) => { if (!ok) fails.push(what); };

let r = await scene('ok');
check(r.st?.ok === true && r.st.latest === WEEKS[0] && r.st.blank === 0 && r.st.got === 4, '잘 될 때: 두 주 × 질문 둘을 받고 ok로 적음');
check(r.top === '' && /GenRank\.com API를 확인함/.test(r.state) && /빈 응답 0개/.test(r.state), '잘 될 때: 맨 위 알림은 없고 아래 자료 상태 줄에 확인한 때가 나옴');

r = await scene('slow');
check(r.st?.ok === false && r.st.kind === 'slow' && r.st.slow === 4, '느린 응답: 네 번 끊고 slow로 적음');
check(/^느린 응답:/.test(r.top) && /지난|자료로 보여 줌/.test(r.top), '느린 응답: 화면 맨 위에 느린 응답이라고 나옴');

r = await scene('slow-once');
check(r.st?.ok === true && r.st.slow === 1, '한 번만 느릴 때: 끊고 다시 받아 끝까지 받음');
check(/느려서 다시 받은 응답 1건/.test(r.state), '한 번만 느릴 때: 자료 상태 줄에 다시 받은 횟수가 나옴');

r = await scene('empty');
check(r.st?.ok === false && r.st.kind === 'empty' && !r.newest && r.older, '빈 결과: 빈 새 주는 쓰지 않고 앞 주는 남김');
check(/^빈 결과:/.test(r.top), '빈 결과: 화면 맨 위에 빈 결과라고 나옴');

r = await scene('api');
check(r.st?.ok === false && r.st.kind === 'api' && /500/.test(r.st.error), 'API 오류: 오류 코드와 함께 api로 적음');
check(/^API 오류:/.test(r.top) && /500/.test(r.top), 'API 오류: 화면 맨 위에 오류 코드가 나옴');

r = await scene('quota');
check(r.st?.ok === false && r.st.kind === 'quota', '하루 한도: quota로 적음');
check(/^API 오류: 오늘 치 API 한도/.test(r.top), '하루 한도: 화면 맨 위에 한도라고 나옴');

r = await scene('network', { GENRANK_API_BASE: 'http://127.0.0.1:9' });
check(r.st?.ok === false && r.st.kind === 'network', '연결 실패: network로 적음');
check(/^API 오류: GenRank\.com API에 닿지 못해/.test(r.top), '연결 실패: 화면 맨 위에 닿지 못했다고 나옴');

r = await scene('ok', { GENRANK_API_KEY: '' });
check(r.st === null && calls === 0, '키가 없을 때: API를 부르지 않고 저장해 둔 자료로 만듦');

server.closeAllConnections();
server.close();
rmSync(join(ROOT, '.preview/fail'), { recursive: true, force: true });
if (fails.length) { console.error('자료 받기 검사 실패:\n- ' + fails.join('\n- ')); process.exit(1); }
console.log('자료 받기 검사: 느린 응답, 빈 결과, API 오류를 일으켜 본 열다섯 가지 모두 통과');
