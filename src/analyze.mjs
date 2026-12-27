// AI 답변 원문을 세는 곳.
// 입력: GenRank.com API /questions/{slug}/results 응답을 주별로 모은 것.
// 출력: 화면에 쓰는 숫자 전부(게임별 추천 수, 과금·뽑기를 말한 답 수, 확률 숫자를 말한 답 수, 인용 문장).

export const PAY = /과금|결제|현질|유료|구매|지갑|패키지/;
export const GACHA = /뽑기|가챠|확률형|픽업|천장|랜덤 ?박스/;
// 확률을 숫자로 말했는가: "확률 0.6%", "2% 확률" 같은 문장
export const ODDS = /확률[^\n.]{0,40}\d+(\.\d+)?\s?%|\d+(\.\d+)?\s?%[^\n.]{0,24}확률/;
// 돈을 숫자로 말했는가: 과금·뽑기 문장 안의 "3만 원", "119,000원"
export const WON = /\d[\d,]*\s?(만\s?)?원/;

export function lines(text) {
  return String(text || '')
    .split(/\n+/)
    .map((s) => s.replace(/\(\[[^\]]*\]\([^)]*\)\)/g, '').replace(/[*#>`_|]/g, ' ').replace(/\s+/g, ' ').replace(/^[-•·]\s*/, '').trim())
    .filter((s) => s.length > 3);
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
export function analyze(questions, { minAnswers = 1, quoteLen = 150 } = {}) {
  const games = new Map();
  const totals = { answers: 0, pay: 0, gacha: 0, odds: 0, won: 0, pity: 0 };
  const models = new Set();
  const weeks = new Set();
  const qOut = [];
  const evidence = { odds: [], won: [], pity: [] };

  for (const q of questions) {
    weeks.add(q.week);
    const row = { slug: q.slug, text: q.text, week: q.week, answers: 0, pay: 0, gacha: 0, odds: 0, won: 0, per: [], games: new Map() };
    for (const a of q.answers) {
      if (!a.text) continue;
      models.add(a.model);
      const L = lines(a.text);
      const pay = PAY.test(a.text);
      const gacha = GACHA.test(a.text);
      const oddsLine = L.find((l) => ODDS.test(l));
      const wonLine = L.find((l) => WON.test(l) && (PAY.test(l) || GACHA.test(l)));
      const pityLine = L.find((l) => /천장/.test(l));
      totals.answers++; row.answers++;
      if (pay) { totals.pay++; row.pay++; }
      if (gacha) { totals.gacha++; row.gacha++; }
      if (oddsLine) { totals.odds++; row.odds++; evidence.odds.push({ q: q.slug, week: q.week, model: a.model, text: cut(oddsLine, quoteLen) }); }
      if (wonLine) { totals.won++; row.won++; evidence.won.push({ q: q.slug, week: q.week, model: a.model, text: cut(wonLine, quoteLen) }); }
      if (pityLine) { totals.pity++; evidence.pity.push({ q: q.slug, week: q.week, model: a.model, text: cut(pityLine, quoteLen) }); }
      const said = L.filter((l) => GACHA.test(l) || PAY.test(l)).sort((x, y) => weight(y) - weight(x))[0];
      row.per.push({ model: a.model, pay, gacha, odds: !!oddsLine, won: !!wonLine, names: (a.entities || []).length, said: said ? cut(said, quoteLen) : null });

      const seen = new Set();
      for (const e of a.entities || []) {
        if (!e.slug || e.slug === 'null' || seen.has(e.slug)) continue;
        seen.add(e.slug);
        let g = games.get(e.slug);
        if (!g) { g = { slug: e.slug, name: e.name, answers: 0, firsts: 0, ais: new Set(), questions: new Set(), linePay: 0, lineGacha: 0, lineOdds: 0, lineWon: 0, quotes: [] }; games.set(e.slug, g); }
        if (e.name.length < g.name.length) g.name = e.name; // 가장 짧은 이름을 대표로
        g.answers++; g.ais.add(a.model); g.questions.add(q.slug);
        if (e.rank === 1) g.firsts++;
        row.games.set(e.slug, (row.games.get(e.slug) || 0) + 1);
        const vs = nameVariants(e.name);
        const best = L.filter((l) => vs.some((v) => l.includes(v))).sort((x, y) => weight(y) - weight(x))[0];
        if (best) {
          const p = PAY.test(best), ga = GACHA.test(best);
          if (p) g.linePay++;
          if (ga) g.lineGacha++;
          if (ODDS.test(best)) g.lineOdds++;
          if (WON.test(best) && (p || ga)) g.lineWon++;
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
      })),
  };
}
