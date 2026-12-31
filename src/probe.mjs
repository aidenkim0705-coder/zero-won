// 개발할 때만 쓰는 도구: GenRank.com API 경로를 한 번씩 불러 응답의 모양(키 이름, 배열 길이, 첫 항목)만 찍음.
// 응답 전체를 찍거나 저장하지 않음. 키는 환경 변수 GENRANK_API_KEY로만 받고 어디에도 찍지 않음.
// 쓰는 법: PATHS="/docs.md /categories/content-gaming-mobile/citations?language=ko" node src/probe.mjs
const API = 'https://www.genrank.com/api/v2';
const KEY = process.env.GENRANK_API_KEY;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shape = (v, d = 0) => {
  if (Array.isArray(v)) return v.length ? [`×${v.length}`, shape(v[0], d + 1)] : [];
  if (v && typeof v === 'object') return d > 6 ? '{…}' : Object.fromEntries(Object.entries(v).slice(0, 40).map(([k, x]) => [k, shape(x, d + 1)]));
  if (typeof v === 'string') return v.length > 70 ? v.slice(0, 70) + '…' : v;
  return v;
};
if (!KEY || !KEY.startsWith('grk_')) { console.log('키가 없어 보지 못함'); process.exit(0); }
for (const path of (process.env.PATHS || '/docs.md').split(/\s+/).filter(Boolean)) {
  console.log(`\n===== ${path}`);
  try {
    const res = await fetch(API + path, { headers: { Authorization: `Bearer ${KEY}` } });
    console.log(res.status, '한도', res.headers.get('x-quota-remaining'), '/', res.headers.get('x-quota-limit'));
    const text = await res.text();
    if (path.startsWith('/docs')) console.log(text);
    else { try { console.log(JSON.stringify(shape(JSON.parse(text)), null, 1)); } catch { console.log(text.slice(0, 400)); } }
  } catch (e) { console.log('실패:', e.message); }
  await sleep(6500);
}
