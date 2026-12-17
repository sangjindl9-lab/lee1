import React, { useEffect, useRef, useState } from 'react'
import { app, useApp, go, toast, hasAI, saveKeys, loadProject, removeProject, patchMeta, duplicateProject, newProject, saveProject, openProject, fileToMedia, dataToMedia, loadImg, uid, find, walk } from './store.js'
import { Ic } from './render.jsx'
import { Logo, Modal, Field, Seg, Menu, Spinner, pickFiles, openDialog, closeDialog } from './ui.jsx'
import { analyze, planPage, aiImage, imagePrompt, fetchImage, loadConfig } from './ai.js'
import { buildPage, makeTheme } from './builders.js'
import { Page } from './render.jsx'
import { SAMPLES, sampleProject, copySample } from './samples.js'

const KINDS = [['detail', '상세페이지', 'PanelTop'], ['thumb', '썸네일', 'Image'], ['shorts', '쇼츠', 'Clapperboard']]
const HINT = { detail: '상품을 한 줄로 설명해 주세요. 예: 국산 햇생강으로 만든 무가당 생강청 500g', thumb: '썸네일로 만들 상품을 한 줄로 설명해 주세요', shorts: '쇼츠로 소개할 상품을 한 줄로 설명해 주세요' }
const PURPOSE = [['product', '상품 사진'], ['info', '상세정보'], ['ref', '참고 디자인']]

// 긴 캡처를 여백 기준으로 섹션별로 자른다.
export async function splitTall(src) {
  const img = await loadImg(src)
  const w = img.naturalWidth, h = img.naturalHeight
  if (h < w * 2.2) return [src]
  const k = Math.min(1, 200 / w); const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k)
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height)
  const d = g.getImageData(0, 0, c.width, c.height).data
  const flat = []
  for (let y = 0; y < c.height; y++) { let mn = 255, mx = 0; for (let x = 0; x < c.width; x += 2) { const i = (y * c.width + x) * 4; const v = (d[i] + d[i + 1] + d[i + 2]) / 3; if (v < mn) mn = v; if (v > mx) mx = v } flat.push(mx - mn < 10) }
  const cuts = [0]; const minSeg = Math.round(c.width * 1.1); let run = 0
  for (let y = 0; y < c.height; y++) { if (flat[y]) run++; else { if (run >= 6) { const mid = y - Math.round(run / 2); if (mid - cuts[cuts.length - 1] >= minSeg) cuts.push(mid) } run = 0 } }
  if (c.height - cuts[cuts.length - 1] < minSeg / 2 && cuts.length > 1) cuts.pop()
  cuts.push(c.height)
  if (cuts.length <= 2) { const n = Math.ceil(h / (w * 1.8)); cuts.length = 0; for (let i = 0; i <= n; i++) cuts.push(Math.round((c.height * i) / n)) }
  const out = []
  for (let i = 0; i < cuts.length - 1 && out.length < 24; i++) { const y0 = Math.round(cuts[i] / k), y1 = Math.round(cuts[i + 1] / k); const p = document.createElement('canvas'); p.width = w; p.height = y1 - y0; p.getContext('2d').drawImage(img, 0, y0, w, y1 - y0, 0, 0, w, y1 - y0); out.push(p.toDataURL('image/jpeg', 0.9)) }
  return out
}

export function PhotoModal({ kind, onDone, onClose, title = '사진 추가' }) {
  const [items, setItems] = useState([])
  const [tab, setTab] = useState('file')
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [big, setBig] = useState(null)
  const [refs, setRefs] = useState(null)
  const index = useApp((s) => s.index)
  const add = async (files) => { setBusy(true); for (const f of files) { try { if (!f.type.startsWith('image/') && !(kind === 'shorts' && f.type.startsWith('video/'))) continue; const m = await fileToMedia(f); setItems((x) => [...x, { ...m, key: uid() }]) } catch (e) { toast(e.message) } } setBusy(false) }
  useEffect(() => { const p = (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); add(fs) } }; window.addEventListener('paste', p); return () => window.removeEventListener('paste', p) }, [])
  useEffect(() => { if (tab !== 'ref' || refs) return; (async () => { const out = []; for (const m of index.slice(0, 12)) { const p = await loadProject(m.id); (p?.media || []).filter((x) => x.purpose === 'ref').forEach((x) => out.push(x)) } setRefs(out) })() }, [tab])
  const addUrl = async () => { if (!url.trim()) return; setBusy(true); try { const m = await dataToMedia(await fetchImage(url.trim()), { kind: 'upload', purpose: 'product', name: 'URL 사진' }); setItems((x) => [...x, { ...m, key: uid() }]); setUrl('') } catch (e) { toast(e.message) } setBusy(false) }
  const split = async (it) => { setBusy(true); try { const parts = await splitTall(it.src); if (parts.length < 2) toast('나눌 만큼 길지 않습니다'); else { const ms = []; for (const s of parts) ms.push({ ...(await dataToMedia(s, { kind: 'upload', purpose: it.purpose, name: it.name })), key: uid() }); setItems((x) => x.flatMap((y) => (y.key === it.key ? ms : [y]))); toast(`${parts.length}개 섹션으로 나눴습니다`) } } catch (e) { toast(e.message) } setBusy(false) }
  const tabs = [['file', '파일 업로드'], ...(kind === 'detail' ? [['url', 'URL 입력하기'], ['ref', '기존 레퍼런스']] : [])]
  return <Modal title={title} onClose={onClose} wide footer={<><span className="muted grow" style={{ fontSize: 13 }}>창을 닫으면 올린 사진은 담기지 않습니다</span><button className="btn" onClick={onClose}>취소</button><button className="btn primary" disabled={!items.length || busy} onClick={() => onDone(items)}>다 올렸어요</button></>}>
    <div className="modal-b">
      <Seg value={tab} onChange={setTab} options={tabs} />
      {tab === 'file' && <div className={'drop' + (over ? ' over' : '')} onClick={async () => add(await pickFiles(kind === 'shorts' ? 'image/*,video/mp4,video/quicktime' : 'image/*'))} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]) }}>
        <Ic n="Upload" size={20} /><div style={{ marginTop: 8, fontWeight: 500, color: 'var(--ink)' }}>{kind === 'shorts' ? '사진·영상을 끌어다 놓거나 눌러서 고르세요' : '사진을 끌어다 놓거나 눌러서 고르세요'}</div><div style={{ fontSize: 13, marginTop: 4 }}>캡처한 이미지는 <span className="kbd">Ctrl</span> <span className="kbd">V</span>로 붙여 넣을 수 있습니다</div>
      </div>}
      {tab === 'url' && <div className="row"><input className="input" placeholder="https://… 이미지 주소" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addUrl()} /><button className="btn" onClick={addUrl} disabled={busy}>가져오기</button></div>}
      {tab === 'ref' && (refs == null ? <div className="row muted"><Spinner />불러오는 중</div> : !refs.length ? <div className="empty">다른 프로젝트에 올린 참고 디자인이 없습니다</div> : <div className="four">{refs.map((m) => <button key={m.id} className="tile mtile" onClick={() => setItems((x) => [...x, { ...m, key: uid(), purpose: 'ref' }])}><img src={m.thumb || m.src} alt="" /></button>)}</div>)}
      <div className="grp"><div className="grp-t row between"><span>올릴 사진 <span className="mono">{items.length}</span></span>{busy && <span className="row"><Spinner size={14} />처리 중</span>}</div>
        {!items.length ? <div className="muted" style={{ fontSize: 13 }}>아직 없습니다</div> : <div className="uplist">{items.map((it) => <div className="upitem" key={it.key}>
          <div className="pthumb" style={{ flexShrink: 0 }}>{it.kind === 'video' ? <img src={it.thumb} alt="" /> : <img src={it.thumb || it.src} alt="" />}</div>
          <div className="grow"><div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.name || '사진'}</div>{it.h > it.w * 2.2 && <button className="btn sm ghost" style={{ padding: '0 4px', height: 24, color: 'var(--accent)' }} onClick={() => split(it)}><Ic n="Scissors" size={14} />긴 캡처를 섹션별로 나누기</button>}</div>
          {it.kind !== 'video' && <select className="select" style={{ width: 120 }} value={it.purpose} onChange={(e) => setItems((x) => x.map((y) => (y.key === it.key ? { ...y, purpose: e.target.value } : y)))}>{PURPOSE.filter(([v]) => kind === 'detail' || v !== 'ref').map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
          {it.kind !== 'video' && <button className="ibtn" title="크게 보기" onClick={() => setBig(it.src)}><Ic n="Maximize2" /></button>}
          <button className="ibtn" title="빼기" onClick={() => setItems((x) => x.filter((y) => y.key !== it.key))}><Ic n="Trash" /></button>
        </div>)}</div>}
      </div>
    </div>
    {big && <div className="modal-bg" style={{ zIndex: 300 }} onClick={() => setBig(null)}><img src={big} alt="" style={{ maxWidth: '92vw', maxHeight: '92vh', borderRadius: 8 }} /></div>}
  </Modal>
}

export function Settings() {
  const keys = useApp((s) => s.keys); const cfg = useApp((s) => s.cfg)
  const [g, setG] = useState(keys.gemini || ''); const [o, setO] = useState(keys.openai || '')
  return <Modal title="AI 설정" onClose={closeDialog} footer={<><button className="btn" onClick={closeDialog}>닫기</button><button className="btn primary" onClick={() => { saveKeys({ gemini: g.trim(), openai: o.trim() }); toast('저장했습니다'); closeDialog() }}>저장</button></>}>
    <div className="modal-b">
      <p className="sub">사진 분석, 문구 작성, 채팅 수정, 사진 생성에 AI 키를 씁니다. 키가 없어도 틀과 직접 편집, 내보내기는 쓸 수 있습니다</p>
      <div className="card" style={{ padding: 12, fontSize: 13 }}>서버에 저장된 키: Gemini <b>{cfg.server.gemini ? '있음' : '없음'}</b> · OpenAI <b>{cfg.server.openai ? '있음' : '없음'}</b><div className="muted" style={{ marginTop: 4 }}>서버 키가 있으면 아래 칸을 비워 두어도 됩니다</div></div>
      <Field label="Google Gemini API 키" hint="이 브라우저에만 저장되고, 요청할 때만 서버를 거쳐 Google로 전달됩니다"><input className="input mono" type="password" autoComplete="off" value={g} onChange={(e) => setG(e.target.value)} placeholder="AIza…" /></Field>
      <Field label="OpenAI API 키"><input className="input mono" type="password" autoComplete="off" value={o} onChange={(e) => setO(e.target.value)} placeholder="sk-…" /></Field>
      <div className="muted" style={{ fontSize: 12 }}>쓰는 모델: 글 {cfg.models.geminiText} / {cfg.models.openaiText} · 사진 {cfg.models.geminiImage} / {cfg.models.openaiImage}</div>
    </div>
  </Modal>
}

function ProjectPicker({ kindFilter = 'detail', onPick, onClose }) {
  const index = useApp((s) => s.index).filter((x) => x.kind === kindFilter)
  return <Modal title="기존 프로젝트에서 시작하기" onClose={onClose} wide><div className="modal-b">
    {!index.length ? <div className="empty">먼저 상세페이지 프로젝트를 만들어 주세요</div> : <div className="grid">{index.map((m) => <button key={m.id} className="pcard" onClick={() => onPick(m.id)}><div className="cov">{m.cover ? <img src={m.cover} alt="" /> : <Ic n="Image" size={20} />}</div><div className="meta"><span className="nm">{m.name}</span></div></button>)}</div>}
  </div></Modal>
}

function Card({ m }) {
  const [menu, setMenu] = useState(false); const [ren, setRen] = useState(false); const [name, setName] = useState(m.name)
  const open = async () => { const p = await loadProject(m.id); if (p) openProject(p) }
  const label = KINDS.find((k) => k[0] === m.kind)?.[1]
  return <div className="pcard">
    <button className="cov" style={{ width: '100%' }} onClick={open} aria-label={m.name + ' 열기'}>{m.cover ? <img src={m.cover} alt="" /> : <Ic n="Image" size={20} />}</button>
    <div className="meta">
      <div className="grow">{ren ? <input className="input" style={{ height: 28 }} autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={() => { setRen(false); if (name.trim() && name !== m.name) patchMeta(m.id, { name: name.trim() }) }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /> : <div className="nm">{m.name}</div>}<div className="muted" style={{ fontSize: 12 }}>{label} · {new Date(m.updatedAt).toLocaleDateString('ko-KR')}</div></div>
      <button className="ibtn" title="즐겨찾기" onClick={() => patchMeta(m.id, { fav: !m.fav })} style={m.fav ? { color: 'var(--accent)' } : null}><Ic n="Star" style={m.fav ? { fill: 'currentColor' } : null} /></button>
      <div style={{ position: 'relative' }}><button className="ibtn" onClick={() => setMenu(!menu)} aria-label="더보기"><Ic n="Ellipsis" /></button>
        {menu && <Menu onClose={() => setMenu(false)} style={{ right: 0, bottom: 36 }} items={[{ icon: 'Pencil', label: '이름 수정', on: () => setRen(true) }, { icon: 'Copy', label: '복제하기', on: async () => { await duplicateProject(m.id); toast('복제했습니다') } }, '-', { icon: 'Trash', label: '삭제', danger: true, on: () => { if (confirm(`'${m.name}' 프로젝트를 삭제할까요? 되돌릴 수 없습니다`)) removeProject(m.id) } }]} />}
      </div>
    </div>
  </div>
}

function SampleCard({ s, onOpen }) {
  const p = sampleProject(s.key)
  return <button className="scard" onClick={onOpen} aria-label={s.name + ' 예시 보기'}>
    <div className="scard-view"><div style={{ zoom: 0.3, pointerEvents: 'none' }}><Page project={p} sections={p.sections.slice(0, 3)} ctx={{ noAnim: true }} /></div></div>
    <div className="scard-meta"><div><div className="nm">{s.name}</div><div className="muted" style={{ fontSize: 12 }}>{s.tag} · <span className="mono">{s.count}</span>개 섹션</div></div><Ic n="ArrowUpRight" /></div>
  </button>
}
function SampleModal({ k, onClose }) {
  const p = sampleProject(k); const [busy, setBusy] = useState(false)
  const z = Math.min(0.62, (window.innerWidth - 48) / 860)
  return <Modal title={p.name + ' — 생성 예시'} onClose={onClose} wide footer={<><span className="muted grow" style={{ fontSize: 13 }}>가상의 상품으로 만든 예시이고, 사진 자리는 그림입니다</span><button className="btn" onClick={onClose}>닫기</button><button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); const c = await copySample(k); await saveProject(c); closeDialog(); openProject(c) }}>이 예시로 편집해 보기</button></>}>
    <div className="modal-b" style={{ padding: 0, background: 'var(--raised)', alignItems: 'center' }}><div style={{ zoom: z, margin: '24px 0', boxShadow: '0 8px 24px rgba(0,0,0,.08)' }}><Page project={p} ctx={{}} /></div></div>
  </Modal>
}

export function Home() {
  const index = useApp((s) => s.index); const route = useApp((s) => s.route); const dialog = useApp((s) => s.dialog)
  const [kind, setKind] = useState('detail'); const [text, setText] = useState(''); const [photos, setPhotos] = useState([])
  const filter = route.filter || 'all'
  const start = () => {
    if (!photos.length) return toast('사진을 먼저 올려 주세요')
    go(kind === 'detail' ? 'plan' : kind === 'thumb' ? 'thumbPlan' : 'shortsPlan', { draft: { kind, oneLine: text.trim(), photos } })
  }
  const fromProject = async (id) => {
    closeDialog(); const p = await loadProject(id); if (!p) return
    const ph = p.media.filter((m) => m.purpose !== 'ref' && m.purpose !== 'info').slice(0, 12)
    go(kind === 'thumb' ? 'thumbPlan' : kind === 'shorts' ? 'shortsPlan' : 'plan', { draft: { kind, oneLine: p.product.oneLine, photos: ph, product: p.product, from: p.id } })
  }
  const list = index.filter((m) => filter === 'all' || m.kind === filter).sort((a, b) => (b.fav - a.fav) || b.updatedAt - a.updatedAt)
  const count = (k) => index.filter((m) => m.kind === k).length
  return <div className="shell">
    <aside className="side">
      <Logo />
      <button className={'nav' + (filter === 'all' ? ' on' : '')} onClick={() => go('home')}><Ic n="House" size={18} />홈</button>
      <div className="side-label">내 프로젝트</div>
      {KINDS.map(([k, l, ic]) => <button key={k} className={'nav' + (filter === k ? ' on' : '')} onClick={() => go('home', { filter: k })}><Ic n={ic} size={18} />{l}<span className="cnt">{count(k)}</span></button>)}
      <div className="grow" />
      <button className="nav" onClick={() => go('guide')}><Ic n="BookOpen" size={18} />사용법 가이드</button>
      <button className="nav" onClick={() => openDialog('settings')}><Ic n="KeyRound" size={18} />AI 설정<span className="cnt">{hasAI() ? '연결됨' : '키 없음'}</span></button>
    </aside>
    <main className="main">
      <div className="mhead"><Logo small /><div className="row"><button className="ibtn" onClick={() => go('guide')} aria-label="사용법"><Ic n="BookOpen" size={18} /></button><button className="ibtn" onClick={() => openDialog('settings')} aria-label="AI 설정"><Ic n="KeyRound" size={18} /></button></div></div>
      <div className="page">
        <div className="home-top">
          <div>
            <h1 className="home-title">상품 사진과 한 줄 설명으로<br />상세페이지 초안을 만듭니다</h1>
            <div className="maker">
              <div className="maker-tabs" role="tablist">{KINDS.map(([k, l, ic]) => <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}><Ic n={ic} />{l}</button>)}</div>
              <textarea placeholder={HINT[kind]} value={text} onChange={(e) => setText(e.target.value)} aria-label="상품 한 줄 설명" />
              {!!photos.length && <div className="maker-photos">{photos.map((p) => <div className="pthumb" key={p.key}><img src={p.thumb || p.src} alt="" /><span className="tag">{p.kind === 'video' ? '영상' : PURPOSE.find((x) => x[0] === p.purpose)?.[1]}</span><button className="x" onClick={() => setPhotos((x) => x.filter((y) => y.key !== p.key))} aria-label="빼기"><Ic n="X" size={12} /></button></div>)}</div>}
              <div className="maker-foot">
                <button className="btn" onClick={() => openDialog('photos')}><Ic n="ImagePlus" />{kind === 'shorts' ? '사진·영상 추가' : '사진 추가'}</button>
                <button className="btn ghost" onClick={() => openDialog('pick')}><Ic n="FolderOpen" />기존 프로젝트에서 시작하기</button>
                <div className="grow" />
                <button className="btn primary" disabled={!photos.length} onClick={start}>만들기<Ic n="ArrowRight" /></button>
              </div>
            </div>
            {!hasAI() && <div className="row muted" style={{ marginTop: 12, fontSize: 13 }}><Ic n="Info" size={14} />AI 키가 없어 문구와 연출 사진은 빈 틀로 만들어집니다 <button style={{ color: 'var(--accent)', fontWeight: 500 }} onClick={() => openDialog('settings')}>키 넣기</button></div>}
          </div>
          <div className="specimen-wrap crop-marks" aria-hidden="true"><div className="specimen">
            <div style={{ height: 150, background: '#1f5f4a', padding: 20, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 6 }}><div style={{ width: 72, height: 6, borderRadius: 3, background: '#e0a53a' }} /><div style={{ font: "600 20px/1.25 'Noto Serif KR',serif", color: '#fff' }}>햇생강을 그대로<br />달이지 않은 생강청</div></div>
            <div style={{ padding: 20, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>{['국산 햇생강', '무가당', '저온 숙성', '500g'].map((t) => <div key={t} style={{ padding: '12px 10px', borderRadius: 8, background: '#e9f1ec', font: '500 12px/16px var(--ui)', color: '#16201c' }}>{t}</div>)}</div>
            <div style={{ padding: '0 20px', font: '400 11px/16px var(--mono)', color: 'var(--muted)' }}>860 × 12,480 px · 14 섹션</div>
          </div></div>
        </div>
        {filter === 'all' && <><div className="sec-h"><h2>샘플 페이지 생성 예시</h2><span className="muted" style={{ fontSize: 13 }}>눌러서 전체를 보고, 그대로 가져와 편집할 수 있습니다</span></div>
          <div className="sgrid">{SAMPLES.map((s) => <SampleCard key={s.key} s={s} onOpen={() => openDialog('sample', s.key)} />)}</div></>}
        <div className="sec-h"><h2>{filter === 'all' ? '최근 프로젝트' : KINDS.find((k) => k[0] === filter)[1]}</h2><span className="muted mono" style={{ fontSize: 12 }}>{list.length}개</span></div>
        {!list.length ? <div className="empty">아직 프로젝트가 없습니다. 위에서 사진을 올리고 만들기를 눌러 보세요</div> : <div className="grid">{list.map((m) => <Card key={m.id} m={m} />)}</div>}
      </div>
    </main>
    {dialog === 'photos' && <PhotoModal kind={kind} onClose={closeDialog} onDone={(items) => { setPhotos((x) => [...x, ...items]); closeDialog() }} />}
    {dialog === 'pick' && <ProjectPicker onPick={fromProject} onClose={closeDialog} />}
    {dialog === 'settings' && <Settings />}
    {dialog === 'sample' && <SampleModal k={app.get().dialogData} onClose={closeDialog} />}
  </div>
}

// ── 기획서
export function PlanHeader({ title, sub, onBack }) {
  return <div><button className="btn ghost sm" style={{ marginLeft: -12, marginBottom: 16 }} onClick={onBack || (() => go('home'))}><Ic n="ArrowLeft" />홈으로</button><h1>{title}</h1>{sub && <p className="sub" style={{ marginTop: 8 }}>{sub}</p>}</div>
}
export function ProductFields({ v, set }) {
  const feats = v.features
  return <>
    <div className="two"><Field label="상품명"><input className="input" value={v.name} onChange={(e) => set({ name: e.target.value })} /></Field><Field label="카테고리"><input className="input" value={v.category} onChange={(e) => set({ category: e.target.value })} placeholder="예: 식품 > 차·음료" /></Field></div>
    <div className="grp"><span className="label" style={{ margin: 0 }}>상품 특징</span>
      {feats.map((f, i) => <div className="feat" key={i}><input className="input" value={f} onChange={(e) => set({ features: feats.map((x, j) => (j === i ? e.target.value : x)) })} /><button className="ibtn" onClick={() => set({ features: feats.filter((_, j) => j !== i) })} aria-label="특징 삭제"><Ic n="X" /></button></div>)}
      <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => set({ features: [...feats, ''] })}><Ic n="Plus" />특징 추가</button>
    </div>
    <Field label="주 구매층"><input className="input" value={v.target} onChange={(e) => set({ target: e.target.value })} /></Field>
    <Field label="가격·구성·인증 등 꼭 들어갈 사실" hint="여기에 적은 수치와 사실만 페이지에 쓰입니다. 적지 않은 수치는 만들지 않습니다"><textarea className="textarea" rows={2} value={v.price || ''} onChange={(e) => set({ price: e.target.value })} placeholder="예: 500g 18,900원, HACCP 인증, 유통기한 12개월" /></Field>
  </>
}
export function usePlan(draft) {
  const [v, setV] = useState(draft.product ? { ...draft.product } : { oneLine: draft.oneLine, name: '', category: '', features: [], target: '', mood: '', price: '' })
  const [loading, setLoading] = useState(!draft.product)
  const [photos, setPhotos] = useState(draft.photos)
  useEffect(() => { if (draft.product) return; (async () => {
    try { const imgs = draft.photos.filter((p) => p.kind !== 'video').map((p) => p.src); const r = await analyze(imgs, draft.oneLine)
      setV((x) => ({ ...x, name: r.name, category: r.category, features: r.features.length ? r.features : [''], target: r.target, mood: r.mood }))
      if (r.purposes?.length) { let i = 0; setPhotos((ps) => ps.map((p) => (p.kind === 'video' ? p : { ...p, purpose: p.purpose !== 'product' ? p.purpose : ['product', 'info', 'ref'].includes(r.purposes[i++]) ? r.purposes[i - 1] : 'product' }))) }
    } catch (e) { toast('사진 분석에 실패했습니다. 직접 입력해 주세요 — ' + e.message); setV((x) => ({ ...x, features: [''] })) }
    setLoading(false) })() }, [])
  return { v, set: (p) => setV((x) => ({ ...x, ...p })), loading, photos }
}

export function Plan() {
  const draft = useApp((s) => s.route.draft)
  const { v, set, loading, photos } = usePlan(draft)
  const [shots, setShots] = useState(hasAI() ? 4 : 0)
  if (loading) return <div className="form"><PlanHeader title="사진을 살펴보고 있습니다" sub="상품명과 특징을 미리 채워 드립니다" /><div className="steps-bar"><i style={{ width: '45%' }} /></div></div>
  const submit = () => { if (!v.name.trim()) return toast('상품명을 적어 주세요'); go('generating', { job: { draft: { ...draft, photos }, product: { ...v, features: v.features.map((f) => f.trim()).filter(Boolean) }, shots } }) }
  return <div className="main" style={{ height: '100%' }}><div className="form">
    <PlanHeader title="기획서" sub="AI가 채운 내용을 확인하고 고칠 부분만 고쳐 주세요" />
    <div className="maker-photos" style={{ padding: 0 }}>{photos.map((p) => <div className="pthumb" key={p.key || p.id}><img src={p.thumb || p.src} alt="" /><span className="tag">{PURPOSE.find((x) => x[0] === p.purpose)?.[1] || '상품 사진'}</span></div>)}</div>
    <ProductFields v={v} set={set} />
    <Field label="원하는 디자인 분위기"><textarea className="textarea" rows={2} value={v.mood} onChange={(e) => set({ mood: e.target.value })} placeholder="예: 따뜻한 한옥 부엌 느낌, 베이지와 짙은 녹색" /></Field>
    <div className="grp"><span className="label" style={{ margin: 0 }}>AI 연출 사진</span><div className="row wrap"><Seg value={shots} onChange={setShots} options={[[0, '만들지 않음'], [2, '2장'], [4, '4장'], [6, '6장']]} />{!hasAI() && <span className="muted" style={{ fontSize: 13 }}>AI 키가 있어야 만들 수 있습니다</span>}</div><span className="muted" style={{ fontSize: 12 }}>상품 사진을 참고해 사용하는 장면을 그립니다. 장수만큼 사진 생성 API 비용이 듭니다</span></div>
    <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary lg" onClick={submit}>제출하기<Ic n="ArrowRight" /></button></div>
  </div></div>
}

export function Generating() {
  const job = useApp((s) => s.route.job)
  const [step, setStep] = useState({ pct: 5, label: '구성과 문구를 쓰고 있습니다' })
  const [err, setErr] = useState(null)
  const ran = useRef(false)
  useEffect(() => { if (ran.current) return; ran.current = true; (async () => {
    try {
      const p = newProject('detail', { name: job.product.name, product: job.product })
      p.media = job.draft.photos.map((m) => ({ id: uid(), at: Date.now(), kind: m.kind || 'upload', purpose: m.purpose || 'product', src: m.src, thumb: m.thumb, w: m.w, h: m.h, name: m.name }))
      const prod = p.media.filter((m) => m.kind !== 'video' && m.purpose === 'product'), info = p.media.filter((m) => m.purpose === 'info'), refs = p.media.filter((m) => m.purpose === 'ref')
      const spec = await planPage(job.product, [...prod, ...info].map((m) => m.src), refs.map((m) => m.src))
      setStep({ pct: 45, label: '섹션을 짓고 있습니다' })
      p.theme = makeTheme(spec.theme)
      p.sections = buildPage(spec.sections, (prod.length ? prod : info).map((m) => m.id))
      const slots = []; for (const s of p.sections) walk(s.kids, (n) => { if (n.t === 'img' && n.prompt) slots.push(n) })
      const n = Math.min(job.shots, slots.length)
      let made = 0
      if (n && hasAI() && prod.length) for (let i = 0; i < n; i++) {
        setStep({ pct: 50 + Math.round((45 * i) / n), label: `연출 사진을 만들고 있습니다 ${i + 1}/${n}` })
        try { const img = await aiImage({ prompt: imagePrompt(p, slots[i].prompt), refs: prod.slice(0, 2).map((m) => m.src), ratio: i === 0 ? '3:4' : '4:3', pref: 'default' }); const m = { id: uid(), at: Date.now(), ...(await dataToMedia(img)), kind: 'ai', purpose: 'product', name: 'AI 연출 사진' }; p.media.unshift(m); slots[i].src = 'm:' + m.id; made++ } catch (e) { if (!made && i === 0) p.chat.push({ id: uid(), role: 'ai', text: '연출 사진을 만들지 못해 올린 사진으로 채웠습니다. ' + e.message, error: true }) }
      }
      p.chat.push({ id: uid(), role: 'ai', at: Date.now(), text: `${p.sections.length}개 섹션으로 상세페이지를 만들었습니다${made ? `. 연출 사진 ${made}장을 넣었습니다` : ''}. 글자나 사진을 눌러 직접 고치거나, 여기에 말로 요청해 주세요`, suggestions: ['히어로 제목을 더 짧고 강하게 바꿔 줘', '전체 색을 차분한 톤으로 바꿔 줘', 'FAQ 섹션을 맨 아래에 추가해 줘'] })
      setStep({ pct: 100, label: '완성했습니다' })
      await saveProject(p); openProject(p)
    } catch (e) { setErr(e.message) }
  })() }, [])
  return <div className="form" style={{ paddingTop: 120 }}>
    <h1>{err ? '만들지 못했습니다' : '상세페이지를 만들고 있습니다'}</h1>
    {err ? <><p className="sub">{err}</p><div className="row"><button className="btn" onClick={() => go('plan', { draft: { ...job.draft, product: job.product } })}>기획서로 돌아가기</button></div></> : <><p className="sub">{step.label}</p><div className="steps-bar" role="progressbar" aria-valuenow={step.pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: step.pct + '%' }} /></div><p className="muted" style={{ fontSize: 13 }}>보통 1~3분 걸립니다. 이 화면을 닫지 말아 주세요</p></>}
  </div>
}
