// 서비스 결과 보고서 조립. 숫자·표·간지 등 사실은 엔진에서만 오고, 여기서는 번역된 문장 틀에 끼워 넣는다.
// 운영에서는 해설 문단(body)만 언어 모델이 주문 언어로 다시 쓰고, 표와 수치는 그대로 둔다(ai.ts).
import { BRANCHES, BRANCHES_KO, ELEMENTS, STEMS, STEMS_KO, branchElement, pillarKo, pillarText, stemElement, type Pillar, type SajuChart, type TenGod } from '@kdna/engines/saju';
import { CITIES, DIET_KO, DREAM_SYMBOLS, JOBS, PHRASES, PLACES, type ServiceCode, type ServiceFacts } from '@kdna/engines/services';
import { translate } from '@kdna/i18n';
import { z } from 'zod';

const Section = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), heading: z.string(), body: z.string().min(1), tag: z.enum(['tradition', 'fact', 'fiction', 'note']).optional(), source: z.string().optional() }),
  z.object({ kind: z.literal('pillars'), heading: z.string(), items: z.array(z.object({ label: z.string(), han: z.string(), read: z.string(), element: z.string(), god: z.string() })), note: z.string().optional() }),
  z.object({ kind: z.literal('table'), heading: z.string(), columns: z.array(z.string()), rows: z.array(z.array(z.string())), note: z.string().optional() }),
  z.object({ kind: z.literal('bars'), heading: z.string(), items: z.array(z.object({ label: z.string(), value: z.number(), max: z.number() })), note: z.string().optional() }),
  z.object({ kind: z.literal('list'), heading: z.string(), items: z.array(z.object({ title: z.string(), body: z.string(), meta: z.string().optional(), href: z.string().optional() })) }),
  z.object({ kind: z.literal('swatches'), heading: z.string(), items: z.array(z.object({ name: z.string(), hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/) })), note: z.string().optional() }),
  z.object({ kind: z.literal('images'), heading: z.string(), items: z.array(z.object({ fileId: z.string(), caption: z.string() })) }),
]);
export type Section = z.infer<typeof Section>;
export const Report = z.object({
  schemaVersion: z.literal('report/1'),
  service: z.string(), tier: z.string(), locale: z.string(),
  title: z.string().min(1), subject: z.string(), lead: z.string().min(1),
  sections: z.array(Section).min(1),
  disclaimer: z.string().min(1),
  generatedBy: z.object({ provider: z.string(), model: z.string(), isTestDouble: z.boolean() }),
});
export type Report = z.infer<typeof Report>;

type Tr = (key: string, vars?: Record<string, string | number>) => string;
const pick = (locale: string, l: { en: string; ko: string }) => (locale === 'ko' ? l.ko : l.en);
const list = (locale: string, items: string[]) => { try { return new Intl.ListFormat(locale, { type: 'conjunction' }).format(items); } catch { return items.join(', '); } };
const GOD_GROUP: Record<TenGod, string> = { bigyeon: 'peer', geopjae: 'peer', siksin: 'output', sanggwan: 'output', pyeonjae: 'wealth', jeongjae: 'wealth', pyeongwan: 'officer', jeonggwan: 'officer', pyeonin: 'resource', jeongin: 'resource' };
const EL_HEX: Record<string, string> = { wood: '#39766A', fire: '#B33A32', earth: '#B79A62', metal: '#D9D3C4', water: '#101827' };

function sajuSections(c: SajuChart, tier: string, tr: Tr, locale: string, mode: 'free' | 'full'): { lead: string; sections: Section[] } {
  const el = (e: string) => tr(`el.${e}`);
  const god = (g: TenGod | null) => (g ? tr(`god.${g}`) : '—');
  const pv = (p: Pillar) => `${pillarText(p)} ${pillarKo(p)}`;
  const item = (label: string, p: Pillar | null, g: TenGod | null, self = false) => p
    ? { label, han: pillarText(p), read: `${STEMS_KO[p.stem]}${BRANCHES_KO[p.branch]}`, element: `${el(stemElement(p.stem))} / ${el(branchElement(p.branch))}`, god: self ? tr('saju.self') : god(g) }
    : { label, han: '—', read: '—', element: '—', god: '—' };
  const pillars: Section = {
    kind: 'pillars', heading: tr('saju.hPillars'),
    items: [item(tr('saju.pHour'), c.pillars.hour, c.tenGods.hourStem), item(tr('saju.pDay'), c.pillars.day, null, true), item(tr('saju.pMonth'), c.pillars.month, c.tenGods.monthStem), item(tr('saju.pYear'), c.pillars.year, c.tenGods.yearStem)],
    note: c.timeKnown ? undefined : tr('saju.hourUnknown'),
  };
  const today: Section = { kind: 'text', heading: tr('saju.hToday'), tag: 'tradition', body: tr('saju.today', { date: c.iljin.date, pillar: pv(c.iljin.pillar), god: god(c.iljin.tenGod), meaning: tr(`godMean.${c.iljin.tenGod}`) }) };
  const dmEl = stemElement(c.pillars.day.stem);
  const lead = tr('saju.lead', { stem: `${STEMS[c.pillars.day.stem]}(${STEMS_KO[c.pillars.day.stem]})`, element: el(dmEl), yy: tr(c.pillars.day.stem % 2 === 0 ? 'yang' : 'yin') });
  if (mode === 'free') return { lead, sections: [pillars, today] };

  const total = Object.values(c.elements).reduce((a, b) => a + b, 0);
  const missing = ELEMENTS.filter((e) => c.elements[e] === 0);
  const strong = [...ELEMENTS].sort((a, b) => c.elements[b] - c.elements[a])[0]!;
  const sections: Section[] = [
    pillars,
    { kind: 'text', heading: tr('saju.hDayMaster'), tag: 'tradition', body: tr(`dm.${dmEl}`) },
    { kind: 'bars', heading: tr('saju.hElements'), items: ELEMENTS.map((e) => ({ label: el(e), value: c.elements[e], max: total })),
      note: [tr('saju.elStrong', { el: el(strong), n: c.elements[strong] }), missing.length ? tr('saju.elMissing', { els: list(locale, missing.map(el)) }) : tr('saju.elAll'), tr('saju.yinYang', { yang: c.yinYang.yang, yin: c.yinYang.yin })].join(' ') },
    { kind: 'table', heading: tr('saju.hGods'), columns: [tr('saju.cPosition'), tr('saju.cGod'), tr('saju.cMeaning')],
      rows: ([['pYear', c.tenGods.yearStem, c.tenGods.yearBranch], ['pMonth', c.tenGods.monthStem, c.tenGods.monthBranch], ['pDay', null, c.tenGods.dayBranch], ['pHour', c.tenGods.hourStem, c.tenGods.hourBranch]] as const)
        .flatMap(([pos, s, b]) => [...(s ? [[`${tr(`saju.${pos}`)} ${tr('saju.stem')}`, god(s), tr(`godMean.${s}`)]] : []), ...(b ? [[`${tr(`saju.${pos}`)} ${tr('saju.branch')}`, god(b), tr(`godMean.${b}`)]] : [])]) },
    { kind: 'text', heading: tr('saju.hYears'), tag: 'tradition', body: c.seun.map((s) => tr('saju.year', { year: s.year, pillar: pv(s.pillar), god: god(s.tenGod), meaning: tr(`godMean.${s.tenGod}`) })).join(' ') },
    today,
  ];
  if (tier === 'premium') {
    const counts = new Map<string, number>();
    for (const g of Object.values(c.tenGods)) if (g) counts.set(GOD_GROUP[g], (counts.get(GOD_GROUP[g]) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
    sections.push(
      { kind: 'table', heading: tr('saju.hHidden'), columns: [tr('saju.cPosition'), tr('saju.cHidden')],
        rows: ([['pYear', c.hiddenStems.year], ['pMonth', c.hiddenStems.month], ['pDay', c.hiddenStems.day], ...(c.hiddenStems.hour ? [['pHour', c.hiddenStems.hour] as const] : [])] as const)
          .map(([pos, hs]) => [tr(`saju.${pos}`), hs.map((x) => `${STEMS[x]}(${STEMS_KO[x]}) ${el(stemElement(x))}`).join(', ')]) },
      c.daeun
        ? { kind: 'table', heading: tr('saju.hDaeun'), columns: [tr('saju.cAge'), tr('saju.cPillar'), tr('saju.cGod')], rows: c.daeun.pillars.map((d) => [String(d.age), pv(d.pillar), god(d.tenGod)]), note: tr(c.daeun.forward ? 'saju.daeunForward' : 'saju.daeunBackward', { age: c.daeun.startAge }) }
        : { kind: 'text', heading: tr('saju.hDaeun'), tag: 'note', body: tr('saju.daeunUnknown') },
      { kind: 'table', heading: tr('saju.hMonths', { year: c.seun[0]!.year }), columns: [tr('saju.cMonth'), tr('saju.cPillar'), tr('saju.cGod'), tr('saju.cMeaning')], rows: c.wolun.map((m) => [`${m.month} (${m.termName})`, pv(m.pillar), god(m.tenGod), tr(`godMean.${m.tenGod}`)]) },
      { kind: 'text', heading: tr('saju.hThemes'), tag: 'tradition', body: tr(`cat.${top}`) },
      { kind: 'swatches', heading: tr('saju.hColors'), items: [...new Set([dmEl, ...missing])].map((e) => ({ name: `${el(e)}: ${tr(`sym.${e}`)}`, hex: EL_HEX[e]! })), note: tr('saju.colorsNote') },
    );
  }
  sections.push({ kind: 'text', heading: tr('saju.hBasis'), tag: 'note',
    body: tr('saju.basis', { solar: c.solarDate, term: c.monthTerm.name, termUtc: c.monthTerm.utc.slice(0, 16).replace('T', ' '), guard: c.policy.termGuardMinutes!, version: c.engineVersion }) });
  return { lead, sections };
}

function build(facts: ServiceFacts, tier: string, locale: string, tr: Tr, mode: 'free' | 'full'): { subject: string; lead: string; sections: Section[] } {
  switch (facts.code) {
    case 'ksaju': return { subject: '', ...sajuSections(facts.chart, tier, tr, locale, mode) };
    case 'klove': {
      const h = facts.harmony;
      const el = (e: string) => tr(`el.${e}`);
      const top = [...ELEMENTS].sort((a, b) => h.combined[b] - h.combined[a])[0]!;
      return {
        subject: tr(`love.rel.${facts.relation}`), lead: tr('love.lead', { score: h.score, relation: tr(`love.rel.${facts.relation}`) }),
        sections: [
          { kind: 'bars', heading: tr('love.hScore'), items: [{ label: tr('love.score'), value: h.score, max: 100 }], note: tr('love.scoreNote') },
          { kind: 'table', heading: tr('love.hFormula'), columns: [tr('love.cPart'), tr('love.cPoints')], rows: h.parts.map((p) => [tr(`love.part.${p.key}`), (p.points > 0 ? '+' : '') + p.points]) },
          { kind: 'bars', heading: tr('love.hElements'), items: ELEMENTS.map((e) => ({ label: el(e), value: h.combined[e], max: 16 })) },
          { kind: 'text', heading: tr('love.hTips'), tag: 'tradition', body: tr(`love.tips.${facts.relation}`) },
          { kind: 'text', heading: tr('love.hActivity'), tag: 'tradition', body: tr(`love.act.${top}`, { el: el(top) }) },
          { kind: 'text', heading: tr('love.hPrivacy'), tag: 'note', body: tr('love.privacy') },
        ],
      };
    }
    case 'kdream': {
      const d = facts.dream;
      const syms = d.symbols.map((id) => DREAM_SYMBOLS.find((s) => s.id === id)!).filter(Boolean);
      const shown = mode === 'free' ? syms.slice(0, 1) : syms;
      const sections: Section[] = [];
      if (shown.length) sections.push({ kind: 'list', heading: tr('dream.hSymbols'), items: shown.map((s) => ({ title: pick(locale, s.name), body: pick(locale, s.tradition), meta: `${tr('dream.traditional')}, ${tr(`review.${s.review}`)}` })) });
      else sections.push({ kind: 'text', heading: tr('dream.hSymbols'), tag: 'note', body: tr('dream.none') });
      if (mode === 'free') { if (syms.length > 1) sections.push({ kind: 'text', heading: tr('dream.hMore'), tag: 'note', body: tr('dream.more', { n: syms.length - 1 }) }); }
      else {
        if (d.mood) sections.push({ kind: 'text', heading: tr('dream.hMood'), tag: 'tradition', body: tr(`dream.mood.${d.mood}`) });
        sections.push({ kind: 'text', heading: tr('dream.hYourWords'), tag: 'note', body: d.excerpt });
        sections.push({ kind: 'text', heading: tr('dream.hSource'), tag: 'note', body: `${tr('dream.sourceNote')} ${DREAM_SYMBOLS[0]!.source}` });
      }
      return { subject: d.dreamDate ?? '', lead: tr('dream.lead', { n: syms.length }), sections };
    }
    case 'khistory': {
      const f = facts.history;
      const job = JOBS.find((j) => j.id === f.job)!;
      const head: Section = { kind: 'text', heading: tr('history.hJob'), tag: 'fiction', body: tr('history.job', { name: f.name, job: pick(locale, job.name), office: pick(locale, job.office) }) };
      if (mode === 'free') return { subject: f.name, lead: tr('history.lead', { name: f.name }), sections: [head, { kind: 'text', heading: tr('history.hMore'), tag: 'note', body: tr('history.more') }] };
      const runner = JOBS.find((j) => j.id === f.runnerUp)!;
      return {
        subject: f.name, lead: tr('history.lead', { name: f.name }),
        sections: [
          head,
          { kind: 'text', heading: tr('history.hFact'), tag: 'fact', body: pick(locale, job.fact), source: `${job.source} (${tr(`review.${job.review}`)})` },
          { kind: 'list', heading: tr('history.hIdentity'), items: [
            { title: tr('history.penName'), body: f.penName, meta: tr('history.penNote') },
            { title: tr('history.animal'), body: tr(`animal.${f.animal}`) },
            { title: tr('history.food'), body: tr(`food.${f.food}`) },
            { title: tr('history.runnerUp'), body: pick(locale, runner.name) },
          ] },
          { kind: 'swatches', heading: tr('history.hHanbok'), items: f.colors.map((hex, i) => ({ name: tr(`history.hanbok${i + 1}`), hex })), note: tr('history.hanbokNote') },
          { kind: 'text', heading: tr('history.hStory'), tag: 'fiction', body: tr('history.story', { name: f.name, pen: f.penName, job: pick(locale, job.name), office: pick(locale, job.office), animal: tr(`animal.${f.animal}`), food: tr(`food.${f.food}`) }) },
        ],
      };
    }
    case 'ktravel': {
      const t = facts.travel;
      const city = (id: string) => pick(locale, CITIES.find((c) => c.id === id)!);
      const mins = (m: number) => tr('travel.min', { n: m });
      const sections: Section[] = t.days.map((d) => ({
        kind: 'table' as const, heading: tr('travel.hDay', { n: d.day, city: city(d.city) }),
        columns: [tr('travel.cStop'), tr('travel.cStay'), tr('travel.cMove')],
        rows: d.stops.map((s) => { const p = PLACES.find((x) => x.id === s.place)!; return [`${pick(locale, p)}${locale === 'ko' ? '' : ` (${p.ko})`}`, mins(s.minutes), s.legMinutes ? `${mins(s.legMinutes)}, ${s.legKm} km` : '—']; }),
        note: [d.move ? tr(`travel.move.${d.move.mode}`, { from: city(d.move.from), to: city(d.move.to), km: d.move.km, min: d.move.minutes }) : '', tr('travel.dayTotal', { h: (d.totalMinutes / 60).toFixed(1) })].filter(Boolean).join(' '),
      }));
      sections.push({ kind: 'list', heading: tr('travel.hMap'), items: t.days.flatMap((d) => d.stops.map((s) => { const p = PLACES.find((x) => x.id === s.place)!; return { title: pick(locale, p), body: `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`, meta: tr('travel.mapNote'), href: `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}` }; })).filter((x, i, a) => a.findIndex((y) => y.title === x.title) === i) });
      sections.push({ kind: 'table', heading: tr('travel.hPhrases'), columns: [tr('travel.cKorean'), tr('travel.cRoman'), tr('travel.cMeaning')], rows: PHRASES.map((p) => [p.ko, p.roman, tr(`travel.ph.${p.key}`)]) });
      if (t.diets.length) sections.push({ kind: 'table', heading: tr('travel.hDiet'), columns: [tr('travel.cKorean'), tr('travel.cRoman'), tr('travel.cMeaning')], rows: t.diets.map((d) => [DIET_KO[d as keyof typeof DIET_KO].ko, DIET_KO[d as keyof typeof DIET_KO].roman, tr(`travel.diet.${d}`)]), note: tr('travel.dietNote') });
      sections.push({ kind: 'text', heading: tr('travel.hPack'), tag: 'note', body: [tr('travel.packBase'), t.season ? tr(`travel.pack.${t.season}`) : ''].filter(Boolean).join(' ') });
      sections.push({ kind: 'text', heading: tr('travel.hNotes'), tag: 'note', body: tr('travel.notes') });
      return { subject: list(locale, [...new Set(t.days.map((d) => city(d.city)))]), lead: tr('travel.lead', { days: t.input.days, cities: list(locale, [...new Set(t.days.map((d) => city(d.city)))]) }), sections };
    }
  }
}

/** 엔진의 사실로 보고서를 만든다. mode=free 는 무료 미리보기(일부만). */
/** 문장 틀에 소문자 낱말이 맨 앞에 끼워진 경우를 바로잡는다(라틴 문자만). */
const cap = (v: string) => v.replace(/^[a-z]/, (c) => c.toUpperCase());

export function buildReport(code: ServiceCode, tier: string, facts: ServiceFacts, locale: string, mode: 'free' | 'full', generatedBy: Report['generatedBy']): Report {
  const tr: Tr = (key, vars) => translate(locale, `rep.${key}`, vars);
  const b = build(facts, tier, locale, tr, mode);
  return Report.parse({
    schemaVersion: 'report/1', service: code, tier, locale,
    title: translate(locale, `services.${code === 'kpalm' ? 'kface' : code}.name`), subject: cap(b.subject), lead: cap(b.lead),
    sections: b.sections.map((x) => (x.kind === 'text' ? { ...x, body: cap(x.body) } : x)),
    disclaimer: tr(`disclaimer.${code}`), generatedBy,
  });
}

export { BRANCHES };
