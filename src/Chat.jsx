import React, { useEffect, useRef, useState } from 'react'
import { app, useApp, patchProject, fileToMedia, addMedia, toast, hasAI, mutate, dataToMedia, uid } from './store.js'
import { Ic } from './render.jsx'
import { Modal, Menu, Spinner, Field, pickFiles, openDialog, closeDialog } from './ui.jsx'
import * as A from './actions.js'
import { aiImage } from './ai.js'
import { newImage } from './builders.js'

function Approval({ m }) {
  const [always, setAlways] = useState(false)
  return <div className="apv">
    <div className="t">{m.title}</div>
    {m.detail && <div className="d">{m.detail}</div>}
    {!!m.thumbs?.length && <div className="th">{m.thumbs.slice(0, 5).map((t, i) => <img key={i} src={t} alt="" />)}</div>}
    {m.state === 'wait' ? <>
      <label className="row" style={{ fontSize: 13 }}><input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} />이 프로젝트에서 항상 승인</label>
      <div className="row"><button className="btn sm primary" onClick={() => A.resolveApproval(m.id, true, always)}>승인</button><button className="btn sm" onClick={() => A.resolveApproval(m.id, false)}>취소</button></div>
    </> : <div className="row muted" style={{ fontSize: 13 }}>{m.state === 'run' ? <><Spinner size={14} />진행 중</> : m.state === 'done' ? <><Ic n="Check" size={14} />완료</> : m.state === 'fail' ? <span style={{ color: 'var(--bad)' }}>실패 — {m.error}</span> : '취소함'}</div>}
  </div>
}

function Translate() {
  const [img, setImg] = useState(null); const [req, setReq] = useState(''); const p = app.get().project
  const run = () => {
    if (!img) return toast('이미지를 올려 주세요')
    if (!hasAI()) { toast('AI 키가 있어야 번역할 수 있습니다'); return openDialog('settings') }
    closeDialog()
    A.approve({ kind: 'image', title: '상세페이지 번역하기', detail: '디자인을 유지한 채 글자를 한국어로 바꾼 섹션을 만듭니다', thumbs: [img], run: async () => {
      const out = await aiImage({ prompt: `첨부한 쇼핑몰 상세페이지 이미지의 디자인·배치·사진·색을 그대로 유지하고, 이미지 안의 모든 외국어 글자를 자연스러운 한국어로 번역해 같은 자리에 같은 글자 크기·굵기로 다시 그린다. ${req || ''}`, refs: [img], ratio: '3:4' })
      const m = addMedia({ ...(await dataToMedia(out)), kind: 'ai', name: '번역한 섹션' })
      const sec = { id: uid(), name: '번역 섹션', type: 'blank', s: { display: 'flex', flexDirection: 'column', padding: '0', background: 'var(--bg)', position: 'relative', overflow: 'hidden' }, kids: [{ ...newImage('m:' + m.id), fit: 'none', s: { width: '100%', borderRadius: '0' } }] }
      A.addSection(sec, app.get().sel?.sec || p.sections[p.sections.length - 1]?.id)
      A.say({ role: 'ai', text: '번역한 섹션을 추가했습니다. 글자가 어색한 곳은 채팅에 "이 사진의 글자를 ○○로 고쳐 줘"처럼 요청해 주세요' })
    } })
  }
  const take = async (files) => { const f = [...files].find((x) => x.type.startsWith('image/')); if (f) setImg((await fileToMedia(f)).src) }
  useEffect(() => { const h = (e) => { if (e.clipboardData?.files?.length) take(e.clipboardData.files) }; window.addEventListener('paste', h); return () => window.removeEventListener('paste', h) }, [])
  return <Modal title="상세페이지 번역하기" onClose={closeDialog} footer={<><button className="btn" onClick={closeDialog}>취소</button><button className="btn primary" onClick={run}>변환하기</button></>}><div className="modal-b">
    <div className="drop" onClick={async () => take(await pickFiles('image/*', false))} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); take(e.dataTransfer.files) }}>{img ? <img src={img} alt="" style={{ maxHeight: 200, maxWidth: '100%', borderRadius: 8 }} /> : <><Ic n="Upload" size={20} /><div style={{ marginTop: 8 }}>변환할 상세페이지 이미지를 끌어다 놓거나 눌러서 고르세요</div><div style={{ fontSize: 13, marginTop: 4 }}><span className="kbd">Ctrl</span> <span className="kbd">V</span>로 붙여 넣어도 됩니다</div></>}</div>
    <Field label="추가 요청사항(선택)"><textarea className="textarea" rows={2} value={req} onChange={(e) => setReq(e.target.value)} placeholder="예: 중국어를 한국어로 전부 번역해 줘" /></Field>
    <p className="muted" style={{ fontSize: 13 }}>이미지가 너무 길면 정확도가 떨어집니다. 섹션 단위로 잘라서 올려 주세요</p>
  </div></Modal>
}

export function Chat() {
  const p = useApp((s) => s.project); const attach = useApp((s) => s.attach); const busy = useApp((s) => s.chatBusy); const dialog = useApp((s) => s.dialog)
  const [text, setText] = useState(''); const [imgs, setImgs] = useState([]); const [menu, setMenu] = useState(null)
  const listRef = useRef(null); const taRef = useRef(null)
  useEffect(() => { listRef.current?.scrollTo({ top: 1e9, behavior: 'smooth' }) }, [p.chat.length, busy])
  const send = () => { if (!text.trim()) return; A.sendChat(text, imgs); setText(''); setImgs([]) }
  const addFiles = async (files) => { for (const f of files) if (f.type.startsWith('image/')) { const m = addMedia(await fileToMedia(f)); setImgs((x) => [...x, m.src].slice(-3)) } }
  const onChange = (e) => { const v = e.target.value; setText(v); if (v.endsWith('@')) setMenu('sec') }
  const pickSec = (s, i) => { A.attachToChat({ type: 'section', id: s.id, label: `${i + 1}. ${s.name}` }); setText((t) => t.replace(/@$/, '')); setMenu(null) }
  const recent = p.media.filter((m) => m.kind !== 'video').slice(0, 6)
  return <aside className="chat">
    <div className="chat-h"><span>AI 채팅</span><button className="ibtn" title="대화 지우기" onClick={() => patchProject({ chat: [] })}><Ic n="Eraser" /></button></div>
    <div className="chat-list" ref={listRef}>
      {!p.chat.length && <div className="muted" style={{ fontSize: 13, lineHeight: '20px' }}>하고 싶은 수정을 말로 적어 주세요.<br />예: 사진 위에 제목을 겹쳐 줘 · 섹션 배경에 사진을 깔아 줘 · 칼로리 숫자가 0부터 올라가게 해 줘</div>}
      {p.chat.map((m) => m.role === 'approval' ? <Approval key={m.id} m={m} /> : <div key={m.id} className={'msg ' + m.role} style={m.error ? { color: 'var(--bad)' } : null}>
        {!!m.attach?.length && <div className="att">{m.attach.map((a, i) => <span key={i} className="chip" style={{ background: 'rgba(255,255,255,.16)', color: '#fff' }}>{a.label}</span>)}</div>}
        {m.text}
        {m.action === 'settings' && <div className="sg"><button onClick={() => openDialog('settings')}>AI 설정 열기</button></div>}
        {!!m.suggestions?.length && m === p.chat[p.chat.length - 1] && <div className="sg">{m.suggestions.map((s, i) => <button key={i} onClick={() => { setText(s); taRef.current?.focus() }}>{s}</button>)}</div>}
      </div>)}
      {busy && <div className="msg ai row muted"><Spinner size={14} />페이지를 살펴보고 고치는 중</div>}
    </div>
    <div className="chat-input" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); addFiles([...e.dataTransfer.files]) }}>
      {(!!attach.length || !!imgs.length) && <div className="att">
        {attach.map((a) => <span key={a.type + a.id} className="chip">{a.src && <img src={a.src} alt="" />}{a.label}<button onClick={() => app.set({ attach: attach.filter((x) => x !== a) })} aria-label="첨부 빼기"><Ic n="X" size={12} /></button></span>)}
        {imgs.map((s, i) => <span key={i} className="chip"><img src={s} alt="" />사진<button onClick={() => setImgs(imgs.filter((_, j) => j !== i))} aria-label="사진 빼기"><Ic n="X" size={12} /></button></span>)}
      </div>}
      <textarea ref={taRef} rows={2} value={text} onChange={onChange} placeholder="수정할 내용을 적어 주세요. @로 섹션을 고를 수 있습니다" onPaste={(e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs) } }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} aria-label="채팅 입력" />
      <div className="row between">
        <div className="row" style={{ position: 'relative' }}>
          <button className="ibtn" onClick={() => setMenu(menu === 'plus' ? null : 'plus')} aria-label="첨부"><Ic n="Plus" /></button>
          {menu === 'plus' && <Menu onClose={() => setMenu(null)} style={{ left: 0, bottom: 36 }} items={[{ icon: 'Upload', label: '내 PC에서 파일 업로드', on: async () => addFiles(await pickFiles('image/*')) }, ...recent.map((m) => ({ label: '최근 사진: ' + (m.name || '사진').slice(0, 14), right: <img src={m.thumb || m.src} alt="" style={{ width: 20, height: 20, borderRadius: 4, objectFit: 'cover' }} />, on: () => setImgs((x) => [...x, m.src].slice(-3)) })), '-', { icon: 'LayoutList', label: '특정 섹션 수정하기', on: () => setTimeout(() => setMenu('sec'), 0) }]} />}
          {menu === 'sec' && <Menu onClose={() => setMenu(null)} style={{ left: 0, bottom: 36, maxHeight: 280, overflow: 'auto' }} items={p.sections.map((s, i) => ({ label: `${i + 1}. ${s.name}`, on: () => pickSec(s, i) }))} />}
          {p.kind === 'detail' && <button className="btn sm ghost" onClick={() => openDialog('translate')}><Ic n="Languages" />상세페이지 번역하기</button>}
        </div>
        <button className="btn sm primary" disabled={busy || !text.trim()} onClick={send} aria-label="보내기"><Ic n="ArrowUp" /></button>
      </div>
    </div>
    {dialog === 'translate' && <Translate />}
  </aside>
}
