import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import { PlanView } from '../plan'
import { answer, geoOf, get, imgOf, useS } from '../store'
import type { Question } from '../types'
import { I, Modal, Thumb } from './bits'

export function TypePick({ on, v }: { on: (t: string, p?: any) => void; v?: string }) {
  const info = useS((s) => s.info), [q, setQ] = useState(''), T = info?.types || {}
  const L = useMemo(() => { const o: [string, [string, any][]][] = []; for (const [k, t] of Object.entries(T)) { if (k === 'unknown' || (q && !(t.name + t.group).replace(/\s/g, '').includes(q.replace(/\s/g, '')))) continue; const g = o.find((x) => x[0] === t.group); g ? g[1].push([k, t]) : o.push([t.group, [[k, t]]]) } return o }, [q, info])
  return <div className="col g8"><input className="inp" placeholder="기구 이름 찾기" value={q} onChange={(e) => setQ(e.target.value)} aria-label="기구 이름 찾기" />{L.map(([g, a]) => <div key={g}><div className="gt" style={{ padding: 0 }}>{g}</div><div className="pick">{a.map(([k, t]) => <button key={k} className={v === k ? 'on' : ''} onClick={() => on(k)}><Thumb type={k} mount={t.mount} p={k === 'led_panel' ? { size: [600, 600] } : undefined} />{t.name}</button>)}</div></div>)}</div>
}
/** 불확실한 것만 그림을 보여 주고 묻는다. 전문 용어 설정은 묻지 않는다 */
export function Questions({ close, more }: { close: () => void; more?: boolean }) {
  const all = useS((s) => s.M!.questions), [Q] = useState(() => all.filter((x) => !!x.more === !!more)), [i, setI] = useState(0), [a, setA] = useState<any>({}), [mode, setM] = useState<'' | 'type' | 'pair'>(''), q = Q[i]
  const put = (g: string, k: string, v: any) => { const n = { ...a, [g]: { ...(a[g] || {}), [k]: v } }; setA(n); next(n) }, next = (n = a) => { setM(''); if (i + 1 < Q.length) setI(i + 1); else finish(n) }
  const finish = (n: any) => { if (Object.keys(n).length) answer(n); else close() }, done = Object.values(a).reduce((s: number, x: any) => s + Object.keys(x).length, 0) as number
  if (!q) return null
  return <Modal title={`확인할 것 ${i + 1} / ${Q.length}`} close={() => (done ? finish(a) : close())}>{mode === 'pair' && q.ref ? <Pair q={q} on={(v) => put('aligns', q.sheet, v)} /> : <Crop q={q} onScale={(k) => { const s = get().M!.sheets.find((x) => x.id === q.sheet)!; put('scales', q.sheet, s.mm * k) }} />}<div className="pb" style={{ gap: 14 }}><p style={{ fontSize: 18, fontWeight: 600 }}>{q.text}</p>
    {q.kind === 'symbol' && <>{!!q.count && <p className="sec" style={{ marginTop: -8 }}>답하면 같은 기호 {q.count}개에 한꺼번에 적용됩니다</p>}
      {mode === 'type' || !q.suggest?.length ? <><TypePick on={(t) => put('symbols', q.key!, { type: t, params: {} })} /><button className="btn full" onClick={() => put('symbols', q.key!, { ignore: true })}>기구가 아닙니다 (무시)</button></> : <div className="col g8">{q.suggest.slice(0, 3).map((s, k) => <button key={k} className={'btn big full' + (k ? '' : ' pri')} style={{ justifyContent: 'flex-start', paddingLeft: 12 }} onClick={() => put('symbols', q.key!, { type: s.type, params: s.params })}><Thumb type={s.type} p={s.params} />{q.suggest!.length > 1 ? s.name : `네, ${s.name}입니다`}</button>)}<button className="btn big full" onClick={() => setM('type')}>아니요, 다른 기구입니다</button></div>}</>}
    {q.kind === 'wall' && <div className="row"><button className="btn pri big grow" onClick={() => put('walls', q.key!, true)}><Check {...I} />네, 벽입니다</button><button className="btn big grow" onClick={() => put('walls', q.key!, false)}><X {...I} />아닙니다</button></div>}
    {q.kind === 'floor' && <FloorPick on={(n) => put('floors', q.sheet, n)} />}
    {q.kind === 'type' && <div className="pick" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))' }}>{[['평면도', '건축 평면도'], ['전등평면도', '전등 평면도'], ['전열평면도', '전열(콘센트) 평면도'], ['통신평면도', '통신 평면도'], ['CCTV평면도', 'CCTV 평면도'], ['방송평면도', '방송 평면도'], ['소방전기평면도', '소방 평면도'], ['전기범례', '전기 범례'], ['통신범례', '통신 범례'], ['옥외배관평면도', '옥외 배치도'], ['분전반결선도', '분전반 결선도'], ['계통도', '계통도'], ['일반사항', '그 밖의 도면']].map(([k, t]) => <button key={k} className="btn" style={{ flexDirection: 'row' }} onClick={() => { if (k === '옥외배관평면도') { const n = { ...a, types: { ...(a.types || {}), [q.sheet]: k }, floors: { ...(a.floors || {}), [q.sheet]: 99 } }; setA(n); next(n) } else put('types', q.sheet, k) }}>{t}</button>)}</div>}
    {q.kind === 'align' && (mode === 'type' ? <div className="col g8"><p className="sec">이 도면의 층을 골라 주세요</p><FloorPick on={(n) => put('floors', q.sheet, n)} /></div> : <div className="col g8"><button className="btn pri big full" onClick={() => put('aligns', q.sheet, true)}>{q.floor && q.ref && !/겹치지 못/.test(q.text) ? '네, 잘 겹쳤습니다' : '같은 층이 맞습니다'}</button><button className="btn big full" onClick={() => setM('pair')}>같은 모서리를 직접 찍어 맞추기</button><button className="btn big full" onClick={() => setM('type')}>다른 층 도면입니다</button></div>)}
    {q.kind !== 'floor' && <button className="btn quiet full" onClick={() => next()}>잘 모르겠습니다 (넘어가기)</button>}</div>
    {done > 0 && <div className="pf"><button className="btn full" onClick={() => finish(a)}>여기까지 답한 {done}개 적용하기</button></div>}</Modal>
}
export const flName = (n: any) => (n === 99 ? '옥외' : n === 90 ? '옥상' : n === 91 ? '옥탑' : n === 'x' ? '제외' : n === undefined || n === null || n === '' || n === 0 ? '' : n < 0 ? `지하 ${-n}층` : `${n}층`)
function FloorPick({ on }: { on: (n: any) => void }) {
  const [all, setAll] = useState(false), G = { gridTemplateColumns: 'repeat(4,minmax(0,1fr))' }
  return <div className="col g12"><div className="pick" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}><button className="btn" onClick={() => on(99)}>옥외 (층 없음)</button><button className="btn" onClick={() => on(90)}>옥상·지붕</button></div><div className="pick" style={G}>{[-2, -1, 1, 2, 3, 4, 5, 6, ...(all ? [-4, -3, ...Array.from({ length: 24 }, (_, i) => i + 7)] : [])].sort((a, b) => a - b).map((n) => <button key={n} className="btn" style={{ padding: 0 }} onClick={() => on(n)}>{flName(n)}</button>)}</div>
    <div className="row">{!all && <button className="btn quiet grow" onClick={() => setAll(true)}>다른 층 보기</button>}<button className="btn quiet grow" onClick={() => on('x')}>이 도면은 쓰지 않기</button></div></div>
}
/** 두 도면에서 같은 모서리를 하나씩 찍어 겹친다 */
function Pair({ q, on }: { q: Question; on: (v: [number, number]) => void }) {
  const [a, sa] = useState<[number, number] | null>(null), [b, sb] = useState<[number, number] | null>(null)
  return <><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2, background: '#000' }}><One id={q.ref![0]} p={a} on={sa} /><One id={q.sheet} p={b} on={sb} /></div><div className="row" style={{ padding: '12px 16px 0' }}><span className="grow sec">두 도면에서 같은 건물 모서리를 하나씩 눌러 주세요</span><button className="btn pri" disabled={!a || !b} onClick={() => on([Math.round(a![0] + q.ref![1] - b![0]), Math.round(a![1] + q.ref![2] - b![1])])}>맞추기</button></div></>
}
function One({ id, p, on }: { id: string; p: [number, number] | null; on: (p: [number, number]) => void }) { const c = useRef<HTMLCanvasElement>(null), pv = useRef<PlanView | null>(null); useEffect(() => { let ok = true; geoOf(id).then((g) => { if (!ok || !c.current) return; const v = new PlanView(c.current, g, imgOf(id), true); pv.current = v; v.onTap = (x, y) => on([x, y]); v.fit() }).catch(() => {}); return () => { ok = false; pv.current?.dispose() } }, [id]); useEffect(() => { const v = pv.current; if (v) { v.over.marks = p ? [{ id: 'p', x: p[0], y: p[1], r: 0, kind: 'warn' }] : []; v.draw() } }, [p]); return <div className="crop"><canvas ref={c} /></div> }
function Crop({ q, onScale }: { q: Question; onScale: (k: number) => void }) {
  const c = useRef<HTMLCanvasElement>(null), pv = useRef<PlanView | null>(null), [pts, setP] = useState<[number, number][]>([]), [mm, setMm] = useState(''), sc = q.kind === 'scale'
  useEffect(() => { let on = true; setP([]); setMm(''); geoOf(q.sheet).then((g) => { if (!on || !c.current) return; const v = new PlanView(c.current, g, imgOf(q.sheet), true); pv.current = v; if (q.cell) { const [a, b, d, e] = q.cell, m = Math.max(d - a, e - b) * (/^(blk|std):/.test(q.key || '') ? 1.6 : 0.35); v.over.box = q.cell; v.fit([a - m, b - m, d + m, e + m]) } else v.fit(); if (q.sty !== undefined) v.over.style = q.sty; if (sc) v.onTap = (x, y) => setP((p) => (p.length > 1 ? [[x, y]] : [...p, [x, y]])); v.draw() }).catch(() => {}); return () => { on = false; pv.current?.dispose(); pv.current = null } }, [q.id])
  useEffect(() => { const v = pv.current; if (!v) return; v.over.marks = pts.map((p, i) => ({ id: String(i), x: p[0], y: p[1], r: 0, kind: 'warn' })); v.over.lines = pts.length > 1 ? [{ pts, color: '#1f7bff', w: 3 }] : []; v.draw() }, [pts])
  const d = pts.length > 1 ? Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) : 0
  return <><div className="crop"><canvas ref={c} /></div>{sc && <div className="row" style={{ padding: '12px 16px 0' }}><span className="grow sec">{pts.length < 2 ? '길이를 아는 두 곳을 도면에서 눌러 주세요 (예: 치수선 양 끝)' : '실제 길이는 몇 mm입니까?'}</span>{d > 0 && <><input className="inp" style={{ width: 120 }} inputMode="numeric" value={mm} onChange={(e) => setMm(e.target.value.replace(/\D/g, ''))} placeholder="6000" aria-label="실제 길이 mm" /><button className="btn pri" disabled={!+mm} onClick={() => onScale(+mm / d)}>적용</button></>}</div>}</>
}
