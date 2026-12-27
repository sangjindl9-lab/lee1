import { useRef, useState } from 'react'
import { ArrowUp, Undo2, X } from 'lucide-react'
import { dev, mobile, pick, say, set, spot, useS } from '../store'
import { I } from './bits'

/** 무엇을 가리키는 말인지: 고른 기구 또는 누른 자리 */
function Target() {
  const { sel, tap, M } = useS(), d = dev(sel); if (!d && !tap) return null
  const f = tap && M!.floors.find((q) => q.id === tap.floor)
  return <span className="tgt"><span className="el">{d ? `${d.no} ${d.name}` : `누른 자리${f ? `, ${f.name}` : ''}`}</span><button type="button" aria-label="고른 것 풀기" onClick={() => (d ? pick(null) : spot(null))}><X size={15} strokeWidth={2} /></button></span>
}
export function SayBar({ plain }: { plain?: boolean }) {
  const { P, busy, sel, tap } = useS(), [q, setQ] = useState(''), i = useRef<HTMLInputElement>(null); if (P?.role === 'view') return null
  return <form className="say" onSubmit={(e) => { e.preventDefault(); if (!q.trim() || busy) return; say(q); setQ(''); if (mobile()) i.current?.blur() }}>{!plain && <Target />}<input ref={i} value={q} onChange={(e) => setQ(e.target.value)} placeholder={sel ? '예: 이건 콘센트야, 높이 300으로' : tap ? '예: 여기 콘센트 추가, 이건 스위치야' : '고칠 내용을 말하듯 적기'} aria-label="AI에게 고칠 내용 말하기" enterKeyHint="send" autoComplete="off" /><button aria-label="보내기" disabled={!q.trim() || busy}><ArrowUp size={19} strokeWidth={2} /></button></form>
}
/** 방금 한 말의 결과: 무엇을 바꿨는지와 되돌리기 */
export function Reply() {
  const { chat, pop, busy, panel } = useS(), c = chat[chat.length - 1]; if (!pop || !c || panel === 'ask') return null
  return <div className="rep" role="status"><div className="row" style={{ alignItems: 'flex-start' }}><p className="grow">{c.a ? c.a.text : busy ? '고치는 중' : ''}</p><button className="ib" style={{ margin: '-8px -10px -8px 0' }} aria-label="닫기" onClick={() => set({ pop: false })}><X {...I} size={18} /></button></div>
    {c.a && (c.a.changed || c.a.suggest?.length > 0 || c.a.evidence.length > 0) && <div className="row wrap" style={{ gap: 6 }}>{c.a.changed && !/^되돌/.test(c.a.text) && <button className="btn s" onClick={() => say('되돌려줘')}><Undo2 {...I} size={16} />되돌리기</button>}{(c.a.suggest || []).map((s) => <button key={s} className="btn s" style={{ whiteSpace: 'normal', textAlign: 'left' }} onClick={() => say(s)}>{s}</button>)}</div>}</div>
}
