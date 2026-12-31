// AI 답변 원문을 세는 곳.
// 입력: GenRank.com API /questions/{slug}/results 응답을 주별로 모은 것.
// 출력: 화면에 쓰는 숫자 전부(게임별 추천 수, 과금·뽑기를 말한 답 수, 확률 숫자를 말한 답 수, 인용 문장).

export const PAY = /과금|결제|현질|유료|구매|지갑|패키지/;
export const GACHA = /뽑기|가챠|확률형|픽업|천장|랜덤 ?박스/;
// 확률을 숫자로 말했는가: "확률 0.6%", "2% 확률" 같은 문장
export const ODDS = /확률[^\n.]{0,40}\d+(\.\d+)?\s?%|\d+(\.\d+)?\s?%[^\n.]{0,24}확률/;
// 돈을 숫자로 말했는가: 과금·뽑기 문장 안의 "3만 원", "119,000원".
// "1원도 안 든다" 같은 말버릇은 금액이 아니라서, 세 자리 이상이거나 천·만이 붙은 것만 셈. 억·조 단위는 한 사람이 낼 돈이 아니라서 아래 '번 돈'으로 셈
export const WON = /(\d[\d,]{2,}|\d+(\.\d+)?\s?(?:[십백천]?만|천))\s?원/;

// 그 금액이 내가 낼 돈이 아니라 게임이 번 돈 이야기인가: "추정 매출은 269억 원", "10억 달러를 벌어들임"
export const REVENUE = /매출|수익|벌어들/;
export const MONEY = /(\d[\d,]{2,}|\d+(\.\d+)?\s?(?:[십백천]?만|천|[십백천]?억|조))\s?(원|달러)/;
export const BIG = /\d\s?[십백천]?[억조]\s?(원|달러)/;
export const isRevenue = (l) => (MONEY.test(l) && REVENUE.test(l)) || BIG.test(l);

export function lines(text) {
  return String(text || '')
    .split(/\n+/)
    .map((s) => s
      .replace(/\(\[[^\]]*\]\([^)]*\)\)/g, '') // ([출처](주소)) 꼴 각주는 지움
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // [글](주소)는 글만 남김
      .replace(/https?:\/\/\S+/g, '') // 맨 주소
      .replace(/\\([()\[\].!#*_~-])/g, '$1') // \( 처럼 붙어 온 역슬래시
      .replace(/[*#>`_|]/g, ' ').replace(/\s+/g, ' ').replace(/^[-•·]\s*/, '').trim())
    // "[2] 기사 제목"처럼 답 끝에 붙는 출처 목록 줄은 AI가 한 말이 아니라서 세지 않음
    .filter((s) => s.length > 3 && !/^\[\d+\]/.test(s));
}

// "원신 (Genshin Impact)" → ["원신 (Genshin Impact)", "원신", "Genshin Impact"]
export function nameVariants(name) {
  const out = new Set([name]);
  const m = name.match(/^(.*?)\s*\((.*?)\)\s*$/);
  if (m) { out.add(m[1].trim()); out.add(m[2].trim()); }
  for (const p of name.split(/[:：]/)) if (p.trim().length >= 2) out.add(p.trim());
  return [...out].filter((x) => x.length >= 2);
}

const weight = (l) => (GACHA.test(l) ? 2 : 0) + (PAY.test(l) ? 1 : 0);
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

// questions: [{ slug, text, week, answers: [{ model, provider, text, entities: [{slug,name,rank}] }] }]
// names: { slug: { name, aliases } }. API가 준 이름이 영어일 때 화면에 쓸 한국어 이름과, 답 안에서 그 게임을 찾을 다른 표기
export function analyze(questions, { minAnswers = 1, quoteLen = 150, names = {} } = {}) {
  const byModel = new Map();
  const games = new Map();
  const totals = { answers: 0, pay: 0, gacha: 0, odds: 0, won: 0, pity: 0, revenue: 0 };
  const models = new Set();
  const weeks = new Set();
  const qOut = [];
  const evidence = { odds: [], won: [], pity: [], revenue: [] };

  for (const q of questions) {
    weeks.add(q.week);
    const row = { slug: q.slug, text: q.text, week: q.week, answers: 0, pay: 0, gacha: 0, odds: 0, won: 0, per: [], games: new Map() };
    for (const a of q.answers) {
      if (!a.text) continue;
      models.add(a.model);
      const L = lines(a.text);
      const body = L.join('\n'); // 출처 목록과 주소를 뺀, AI가 한 말만
      const pay = PAY.test(body);
      const gacha = GACHA.test(body);
      const oddsLine = L.find((l) => ODDS.test(l));
      // 내가 낼 돈: 결제·뽑기 문장 안의 금액. 매출 이야기는 따로 셈
      const wonLine = L.find((l) => WON.test(l) && (PAY.test(l) || GACHA.test(l)) && !isRevenue(l));
      const revLine = L.find(isRevenue);
      const pityLine = L.find((l) => /천장/.test(l));
      totals.answers++; row.answers++;
      const bm = byModel.get(a.model) || { model: a.model, answers: 0, pay: 0, gacha: 0, odds: 0, won: 0, revenue: 0 };
      byModel.set(a.model, bm);
      bm.answers++; if (pay) bm.pay++; if (gacha) bm.gacha++; if (oddsLine) bm.odds++; if (wonLine) bm.won++; if (revLine) bm.revenue++;
      if (pay) { totals.pay++; row.pay++; }
      if (gacha) { totals.gacha++; row.gacha++; }
      if (oddsLine) { totals.odds++; row.odds++; evidence.odds.push({ q: q.slug, week: q.week, model: a.model, text: cut(oddsLine, quoteLen) }); }
      if (wonLine) { totals.won++; row.won++; evidence.won.push({ q: q.slug, week: q.week, model: a.model, text: cut(wonLine, quoteLen) }); }
      if (revLine) { totals.revenue++; evidence.revenue.push({ q: q.slug, week: q.week, model: a.model, text: cut(revLine, quoteLen) }); }
      if (pityLine) { totals.pity++; evidence.pity.push({ q: q.slug, week: q.week, model: a.model, text: cut(pityLine, quoteLen) }); }
      const said = L.filter((l) => GACHA.test(l) || PAY.test(l)).sort((x, y) => weight(y) - weight(x))[0];
      row.per.push({ model: a.model, pay, gacha, odds: !!oddsLine, won: !!wonLine, names: (a.entities || []).length, said: said ? cut(said, quoteLen) : null });

      const seen = new Set();
      for (const e of a.entities || []) {
        if (!e.slug || e.slug === 'null' || seen.has(e.slug)) continue;
        seen.add(e.slug);
        let g = games.get(e.slug);
        const known = names[e.slug];
        if (!g) { g = { slug: e.slug, name: known?.name || e.name, answers: 0, firsts: 0, ais: new Set(), questions: new Set(), linePay: 0, lineGacha: 0, lineOdds: 0, lineWon: 0, quotes: [] }; games.set(e.slug, g); }
        if (!known?.name && e.name.length < g.name.length) g.name = e.name; // 정해 둔 이름이 없으면 가장 짧은 이름을 대표로
        g.answers++; g.ais.add(a.model); g.questions.add(q.slug);
        if (e.rank === 1) g.firsts++;
        row.games.set(e.slug, (row.games.get(e.slug) || 0) + 1);
        const vs = [...new Set([...nameVariants(e.name), ...(known?.name ? nameVariants(known.name) : []), ...(known?.aliases || [])])];
        const best = L.filter((l) => vs.some((v) => l.includes(v))).sort((x, y) => weight(y) - weight(x))[0];
        if (best) {
          const p = PAY.test(best), ga = GACHA.test(best);
          if (p) g.linePay++;
          if (ga) g.lineGacha++;
          if (ODDS.test(best)) g.lineOdds++;
          if (WON.test(best) && (p || ga) && !isRevenue(best)) g.lineWon++;
          g.quotes.push({ model: a.model, q: q.slug, week: q.week, text: cut(best, quoteLen), pay: p, gacha: ga });
        }
      }
    }
    qOut.push({ ...row, games: [...row.games.entries()].sort((x, y) => y[1] - x[1]).slice(0, 12).map(([slug, n]) => ({ slug, n })) });
  }

  const gOut = [...games.values()]
    .filter((g) => g.answers >= minAnswers)
    .sort((x, y) => y.answers - x.answers || y.ais.size - x.ais.size)
    .map((g) => ({
      ...g,
      ais: [...g.ais],
      questions: [...g.questions],
      quotes: g.quotes.sort((x, y) => (y.gacha * 2 + y.pay) - (x.gacha * 2 + x.pay)).slice(0, g.answers >= 5 ? 3 : 2),
    }));

  return {
    weeks: [...weeks].sort(),
    week: [...weeks].sort().pop(),
    models: [...models],
    totals,
    byModel: [...byModel.values()].sort((x, y) => y.answers - x.answers),
    evidence,
    questions: qOut,
    games: gOut,
    gamesTotal: games.size,
  };
}

// GenRank.com API 응답(QuestionResultsResponse) → analyze()가 받는 모양
export function fromApi(res) {
  const name = new Map((res.models || []).map((m) => [m.model_id, m]));
  return {
    slug: res.question.slug,
    text: res.question.text,
    week: res.week_start,
    answers: (res.responses || [])
      .filter((r) => r.status === 'ok' && r.response_text)
      .map((r) => ({
        model: name.get(r.model_id)?.name || r.model_id,
        provider: name.get(r.model_id)?.provider || '',
        text: r.response_text,
        entities: (r.entities || []).map((e) => ({ slug: e.slug, name: e.name, rank: e.rank })),
        cites: (r.citations || []).filter((c) => c && c.url).map((c) => ({ url: c.url, domain: c.domain || '', title: c.title || '', type: c.type || null })),
      })),
  };
}
