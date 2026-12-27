// 뽑기 규칙 계산. 게임사가 공개한 숫자(기본 확률, 보장 횟수, 종합 확률, 픽업 확률)만 씀.
// 빌드(분포 계산, 견본 영수증)와 화면(손잡이를 돌릴 때)이 이 파일 하나를 같이 씀.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedOf(text) {
  let h = 2166136261;
  for (const c of String(text)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// 회차별 최고 등급 확률 p[1..H].
// 공개된 것은 기본 확률, H번째 보장, 보장을 포함한 종합 확률 세 가지뿐이고
// 보장 직전에 확률이 오르는 구간은 공개되지 않음. 그래서 그 구간이 S번째부터 H번째까지
// 고르게 오른다고 두고, 종합 확률이 공개값과 가장 가까워지는 S를 찾아 씀.
// 종합 확률이 없는 규칙은 기본 확률과 H번째 보장만으로 계산.
export function rates(rule) {
  if (rule._p) return rule._p;
  const H = rule.hardPity, b = rule.baseRate;
  const build = (S) => {
    const p = [0];
    for (let n = 1; n <= H; n++) p[n] = n < S ? b : n >= H ? 1 : b + ((1 - b) * (n - S + 1)) / (H - S + 1);
    return p;
  };
  const meanOf = (p) => { let alive = 1, m = 0; for (let n = 1; n <= H; n++) { m += n * alive * p[n]; alive *= 1 - p[n]; } return m; };
  let best = build(H), start = H;
  if (rule.overallRate) {
    let gap = Infinity;
    for (let S = 2; S <= H; S++) {
      const p = build(S), g = Math.abs(1 / meanOf(p) - rule.overallRate);
      if (g < gap) { gap = g; best = p; start = S; }
    }
  }
  Object.defineProperty(rule, '_p', { value: best, enumerable: false });
  Object.defineProperty(rule, '_rampStart', { value: start, enumerable: false });
  return best;
}

export function newState() {
  return { n: 0, since: 0, owed: false, done: false, log: [] };
}

// 한 번 뽑기. state를 고쳐 쓰고 이번 결과를 돌려줌.
export function pull(rule, state, rnd) {
  state.n++;
  state.since++;
  const forced = state.since >= rule.hardPity; // 보장 횟수에 닿음
  // 보장이 없는 규칙(hardPity가 Infinity)은 매번 기본 확률 그대로
  const top = forced || rnd() < (Number.isFinite(rule.hardPity) ? rates(rule)[state.since] : rule.baseRate);
  if (!top) return { n: state.n, top: false };
  const featured = state.owed || rnd() < rule.featuredRate; // 지난 최고 등급이 픽업이 아니었으면 이번은 반드시 픽업
  const r = { n: state.n, top: true, featured, forced };
  state.since = 0;
  state.owed = !featured;
  state.done = featured;
  state.log.push(r);
  return r;
}

export function runToEnd(rule, rnd) {
  const s = newState();
  while (!s.done) pull(rule, s, rnd);
  return s;
}

// 픽업 1개까지 걸리는 횟수의 분포를 식으로 정확히 계산
export function distribution(rule) {
  const H = rule.hardPity, f = rule.featuredRate, p = rates(rule);
  const one = new Array(H + 1).fill(0);
  let alive = 1;
  for (let n = 1; n <= H; n++) { one[n] = alive * p[n]; alive *= 1 - p[n]; }
  const pmf = new Array(2 * H + 1).fill(0);
  for (let a = 1; a <= H; a++) {
    pmf[a] += one[a] * f;
    for (let b = 1; b <= H; b++) pmf[a + b] += one[a] * (1 - f) * one[b];
  }
  let mean = 0, acc = 0, median = 0, p90 = 0;
  for (let n = 1; n < pmf.length; n++) {
    mean += n * pmf[n];
    acc += pmf[n];
    if (!median && acc >= 0.5) median = n;
    if (!p90 && acc >= 0.9) p90 = n;
  }
  const firstMean = one.reduce((m, v, n) => m + n * v, 0);
  return { mean, median, p90, max: 2 * H, firstMean, rampStart: rule._rampStart };
}

// 영수증에 찍을 줄: 꽝 구간은 한 줄로 묶음
export function receiptRows(state) {
  const rows = [];
  let from = 1;
  for (const r of state.log) {
    if (r.n > from) rows.push({ kind: 'miss', from, to: r.n - 1 });
    rows.push({ kind: 'top', n: r.n, featured: r.featured, forced: r.forced });
    from = r.n + 1;
  }
  if (state.n >= from) rows.push({ kind: 'miss', from, to: state.n });
  return rows;
}

export function pricePerPull(rule, pack) {
  const k = pack || rule.pack;
  return (k.price / k.amount) * rule.unit.perPull;
}

export function won(n) {
  return Math.round(n).toLocaleString('ko-KR');
}
