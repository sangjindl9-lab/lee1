import React, { useState } from 'react'
import { app, useApp, addMedia, dataToMedia, loadImg, toast, download, hasAI, safeName, patchProject } from './store.js'
import { Ic } from './render.jsx'
import { Seg, Slider, Spinner, Field, pickFiles, openDialog } from './ui.jsx'
import { aiImage, imagePrompt } from './ai.js'
import * as A from './actions.js'
import { fileToMedia } from './store.js'

const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c }
async function adjust(src, v) {
  const img = await loadImg(src); const c = canvasOf(img.naturalWidth, img.naturalHeight); const g = c.getContext('2d')
  g.filter = `brightness(${v.brightness + v.exposure * 0.6}%) contrast(${v.contrast}%) saturate(${v.saturate}%)`; g.drawImage(img, 0, 0); g.filter = 'none'
  if (v.warmth) { g.globalCompositeOperation = 'soft-light'; g.globalAlpha = Math.abs(v.warmth) / 160; g.fillStyle = v.warmth > 0 ? '#ff9a3c' : '#3c8cff'; g.fillRect(0, 0, c.width, c.height) }
  return c.toDataURL('image/jpeg', 0.92)
}
async function crop(src, ratio, pos) {
  const img = await loadImg(src); const iw = img.naturalWidth, ih = img.naturalHeight; const [a, b] = ratio.split(':').map(Number); const r = a / b
  let w = iw, h = iw / r; if (h > ih) { h = ih; w = ih * r }
  const x = (iw - w) * (pos.x / 100), y = (ih - h) * (pos.y / 100); const c = canvasOf(w, h); c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h)
  return c.toDataURL(/^data:image\/png/.test(src) ? 'image/png' : 'image/jpeg', 0.92)
}
// 키 없이 쓰는 확장: 원본을 흐리게 늘려 바깥을 채운다
async function expandLocal(src, ratio) {
  const img = await loadImg(src); const iw = img.naturalWidth, ih = img.naturalHeight; const [a, b] = ratio.split(':').map(Number); const r = a / b
  let w = iw, h = iw / r; if (h < ih) { h = ih; w = ih * r }
  const c = canvasOf(w, h); const g = c.getContext('2d'); g.filter = `blur(${Math.round(Math.max(w, h) / 28)}px)`; const k = Math.max(w / iw, h / ih) * 1.15; g.drawImage(img, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k); g.filter = 'none'; g.drawImage(img, (w - iw) / 2, (h - ih) / 2)
  return c.toDataURL('image/jpeg', 0.92)
}
// 키 없이 쓰는 배경 제거: 가장자리 색과 비슷한 영역을 바깥에서부터 지운다(단색 배경용)
async function removeBgLocal(src, tol = 34) {
  const img = await loadImg(src); const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight)); const c = canvasOf(img.naturalWidth * k, img.naturalHeight * k); const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height)
  const d = g.getImageData(0, 0, c.width, c.height); const p = d.data; const W = c.width, H = c.height; const seen = new Uint8Array(W * H); const q = new Int32Array(W * H); let qh = 0, qt = 0
  const ref = [0, 0, 0]; let n = 0; for (let x = 0; x < W; x += 4) for (const y of [0, H - 1]) { const i = (y * W + x) * 4; ref[0] += p[i]; ref[1] += p[i + 1]; ref[2] += p[i + 2]; n++ } ref.forEach((_, i) => (ref[i] /= n))
  const near = (i) => Math.abs(p[i] - ref[0]) + Math.abs(p[i + 1] - ref[1]) + Math.abs(p[i + 2] - ref[2]) < tol * 3
  const push = (x, y) => { const j = y * W + x; if (seen[j]) return; seen[j] = 1; if (near(j * 4)) q[qt++] = j }
  for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1) } for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y) }
  while (qh < qt) { const j = q[qh++]; p[j * 4 + 3] = 0; const x = j % W, y = (j / W) | 0; if (x > 0) push(x - 1, y); if (x < W - 1) push(x + 1, y); if (y > 0) push(x, y - 1); if (y < H - 1) push(x, y + 1) }
  g.putImageData(d, 0, 0); return c.toDataURL('image/png')
}

const TOOLS = [['quick', '빠른 편집', 'Wand'], ['scene', '사용 장면 컷', 'Images'], ['mock', '목업', 'Box'], ['tune', '세부 조정', 'SlidersHorizontal'], ['crop', '자르기', 'Crop'], ['expand', '확장', 'Expand'], ['cut', '배경 제거', 'Eraser'], ['dl', '다운로드', 'Download']]
export function Studio() {
  const p = useApp((s) => s.project)
  const imgs = p.media.filter((m) => m.kind !== 'video' && m.purpose !== 'model')
  const [id, setId] = useState(imgs[0]?.id); const [tool, setTool] = useState(null); const [busy, setBusy] = useState(false)
  const [prompt, setPrompt] = useState(''); const [tune, setTune] = useState({ brightness: 100, exposure: 0, contrast: 100, saturate: 100, warmth: 0 }); const [ratio, setRatio] = useState('1:1'); const [pos, setPos] = useState({ x: 50, y: 50 })
  const cur = imgs.find((m) => m.id === id)
  const put = async (src, name, kind = 'ai') => { const m = addMedia({ ...(await dataToMedia(src)), kind, name }); const list = app.get().project.media; const i = list.findIndex((x) => x.id === id); if (i > 0) { const rest = list.filter((x) => x.id !== m.id); const j = rest.findIndex((x) => x.id === id); rest.splice(j, 0, m); patchProject({ media: rest }) } setId(m.id); toast('원본 옆에 새 사진으로 저장했습니다') }
  const run = async (fn) => { setBusy(true); try { await fn() } catch (e) { toast(e.message) } setBusy(false) }
  const needAI = () => { if (hasAI()) return true; toast('AI 키가 있어야 쓸 수 있습니다'); openDialog('settings'); return false }
  const ai = (title, pr, r = '1:1', count = 1) => { if (!needAI()) return; A.approve({ kind: 'image', title, detail: pr.slice(0, 120), thumbs: [cur.src], run: async () => { for (let i = 0; i < count; i++) await put(await aiImage({ prompt: pr + (count > 1 ? ` (${i + 1}번째 컷: 구도와 장소를 서로 다르게)` : ''), refs: [cur.src], ratio: r }), title) } }); if (!p.approve?.image) { app.set({ view: 'page', mobilePane: 'chat' }); toast('채팅의 승인 카드에서 승인을 눌러 주세요') } }
  return <div className="studio">
    <div className="studio-grid" onDragOver={(e) => e.preventDefault()}>
      <button className="simg" style={{ background: 'var(--card)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--sub)' }} onClick={async () => { for (const f of await pickFiles('image/*')) addMedia(await fileToMedia(f)) }}><Ic n="Upload" size={20} />사진 올리기</button>
      {imgs.map((m) => <button key={m.id} className={'simg' + (m.id === id ? ' on' : '')} onClick={() => setId(m.id)}><img src={m.src} alt={m.name || ''} />{m.kind === 'ai' && <span className="chip" style={{ position: 'absolute', left: 6, top: 6 }}>AI</span>}</button>)}
    </div>
    <div className="studio-tools">
      {!cur ? <div className="muted">사진을 골라 주세요</div> : <>
        <div className="row wrap">{TOOLS.map(([k, l, ic]) => <button key={k} className={'btn sm' + (tool === k ? ' primary' : '')} onClick={() => { if (k === 'dl') return download(cur.src, `${safeName(cur.name || p.name)}.${/^data:image\/png/.test(cur.src) ? 'png' : 'jpg'}`); setTool(tool === k ? null : k) }}><Ic n={ic} />{l}</button>)}{busy && <span className="row muted"><Spinner />처리 중</span>}</div>
        {tool === 'quick' && <div className="row" style={{ alignItems: 'flex-end' }}><div className="grow"><Field label="원하는 모습을 글로 적어 주세요"><input className="input" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="예: 배경을 대리석 식탁으로 바꿔 줘" /></Field></div><button className="btn primary" disabled={!prompt.trim()} onClick={() => ai('빠른 편집', `첨부한 사진을 다음처럼 고친다: ${prompt}. 상품의 모양·색·라벨은 그대로 유지한다.`)}>만들기</button></div>}
        {tool === 'scene' && <div className="row between wrap"><span className="sub">상품을 실제로 쓰는 장면을 서로 다른 구도로 4장 만듭니다</span><button className="btn primary" onClick={() => ai('사용 장면 컷 4장', imagePrompt(p, '일상에서 이 상품을 실제로 사용하는 자연스러운 장면. 휴대폰으로 찍은 듯 꾸밈없는 구도'), '1:1', 4)}>4장 만들기</button></div>}
        {tool === 'mock' && <div className="row between wrap"><span className="sub">배경과 조명을 정리해 깔끔한 제품 사진으로 다듬습니다</span><button className="btn primary" onClick={() => ai('목업', '첨부한 사진의 상품을 모양·색·라벨 그대로 유지하고, 밝고 부드러운 스튜디오 조명과 연한 무지 배경 위에 그림자와 함께 놓인 깔끔한 제품 사진으로 만든다. 글자를 새로 넣지 않는다.')}>다듬기</button></div>}
        {tool === 'tune' && <><div className="four" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))' }}><Slider label="밝기" value={tune.brightness} min={50} max={150} onChange={(v) => setTune({ ...tune, brightness: v })} /><Slider label="노출" value={tune.exposure} min={-50} max={50} onChange={(v) => setTune({ ...tune, exposure: v })} /><Slider label="대비" value={tune.contrast} min={50} max={150} onChange={(v) => setTune({ ...tune, contrast: v })} /><Slider label="채도" value={tune.saturate} min={0} max={200} onChange={(v) => setTune({ ...tune, saturate: v })} /><Slider label="색온도" value={tune.warmth} min={-50} max={50} onChange={(v) => setTune({ ...tune, warmth: v })} /></div><div className="row"><button className="btn primary" disabled={busy} onClick={() => run(async () => put(await adjust(cur.src, tune), '세부 조정', cur.kind))}>적용해서 저장</button><button className="btn" onClick={() => setTune({ brightness: 100, exposure: 0, contrast: 100, saturate: 100, warmth: 0 })}>초기화</button></div></>}
        {(tool === 'crop' || tool === 'expand') && <><div className="row wrap"><Seg value={ratio} onChange={setRatio} options={[['1:1', '1:1'], ['4:3', '4:3'], ['3:4', '3:4'], ['16:9', '16:9'], ['9:16', '9:16']]} />{tool === 'crop' && <><div style={{ width: 140 }}><Slider label="가로 위치" value={pos.x} onChange={(v) => setPos({ ...pos, x: v })} /></div><div style={{ width: 140 }}><Slider label="세로 위치" value={pos.y} onChange={(v) => setPos({ ...pos, y: v })} /></div></>}</div>
          <div className="row">{tool === 'crop' ? <button className="btn primary" disabled={busy} onClick={() => run(async () => put(await crop(cur.src, ratio, pos), '자르기', cur.kind))}>자르기</button> : <><button className="btn primary" onClick={() => ai('확장', `첨부한 사진을 ${ratio} 비율이 되도록 바깥 영역을 자연스럽게 이어 그려 넓힌다. 원래 사진의 내용은 바꾸지 않는다.`, ratio)}>AI로 이어 그리기</button><button className="btn" disabled={busy} onClick={() => run(async () => put(await expandLocal(cur.src, ratio), '확장', cur.kind))}>흐린 배경으로 넓히기</button></>}</div></>}
        {tool === 'cut' && <div className="row wrap"><button className="btn primary" onClick={() => ai('배경 제거', '첨부한 사진에서 상품만 남기고 배경을 완전히 흰색(#FFFFFF) 단색으로 바꾼다. 상품의 모양·색·라벨·가장자리는 그대로 유지하고 그림자는 넣지 않는다.')}>AI로 배경 지우기</button><button className="btn" disabled={busy} onClick={() => run(async () => put(await removeBgLocal(cur.src), '배경 제거', cur.kind))}>단색 배경 바로 지우기(투명)</button><span className="muted" style={{ fontSize: 13 }}>흰색·단색 배경 사진은 오른쪽 버튼이 빠르고 투명하게 저장됩니다</span></div>}
      </>}
    </div>
  </div>
}
