import React, { useState } from 'react'
import JSZip from 'jszip'
import { writePsd } from 'ag-psd'
import { renderToStaticMarkup } from 'react-dom/server'
import { app, useApp, patchProject, toast, download, blobURL, safeName, mediaSrc, walk } from './store.js'
import { Page, Ic, PAGE_CSS, secAnimLength } from './render.jsx'
import { Modal, Seg, Field, Spinner, closeDialog } from './ui.jsx'
import { W } from './builders.js'
import { mountStage, shot, canvasBlob, flatten, frames, encodeGif, encodeWebp } from './capture.js'

const WIDTHS = [['860', '네이버 스마트스토어 860px'], ['780', '쿠팡 780px'], ['860g', 'G마켓 860px'], ['1440', '오늘의집 1440px'], ['800', '11번가 800px'], ['custom', '직접 입력']]
const TSIZES = [['1000', '스마트스토어·쿠팡·G마켓/옥션·오늘의집 1000×1000'], ['800', '11번가 800×800'], ['850', '도매매 850×850'], ['custom', '커스텀']]
const FONT_LINKS = `<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Black+Han+Sans&family=Do+Hyeon&family=Gowun+Batang:wght@400;700&family=Gowun+Dodum&family=IBM+Plex+Mono:wght@400;500&family=Jua&family=Nanum+Myeongjo:wght@400;700;800&family=Nanum+Pen+Script&family=Noto+Serif+KR:wght@400;600;900&display=swap">`
const pad2 = (n) => String(n + 1).padStart(2, '0')
const dataBlob = async (d) => (await fetch(d)).blob()
const blobData = (b) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b) })

function pageHTML(p, sections, { map, title, note } = {}) {
  const proj = map ? { ...p, media: p.media.map((m) => ({ ...m, src: map[m.id] || m.src })) } : p
  const body = renderToStaticMarkup(<Page project={proj} sections={sections} ctx={{}} style={{ margin: '0 auto' }} />)
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=${W}"><title>${(title || p.name).replace(/[<>&]/g, '')}</title>${FONT_LINKS}<style>body{margin:0;background:#f4f4f5}${PAGE_CSS}.note{width:${W}px;margin:0 auto;padding:20px;font:400 22px/1.5 sans-serif;color:#737373;text-align:center;background:#fff}</style></head><body>${body}${note ? `<div class="note">${note}</div>` : ''}</body></html>`
}

export function ExportModal() {
  const p = useApp((s) => s.project); const init = useApp((s) => s.dialogData)
  const thumb = p.kind === 'thumb'
  const [tab, setTab] = useState(init?.tab || 'image')
  const [picked, setPicked] = useState(() => new Set(p.sections.map((s) => s.id)))
  const [mode, setMode] = useState('each'); const [wsel, setWsel] = useState(thumb ? '1000' : '860'); const [custom, setCustom] = useState(thumb ? 1000 : 860)
  const [fmt, setFmt] = useState('png'); const [bg, setBg] = useState('#ffffff'); const [transparent, setTransparent] = useState(false); const [anim, setAnim] = useState('webp')
  const [busy, setBusy] = useState(null); const [psdScale, setPsdScale] = useState(2); const [code, setCode] = useState('')
  const width = wsel === 'custom' ? Math.max(200, Math.min(3000, Number(custom) || 860)) : parseInt(wsel)
  const secs = p.sections.filter((s) => picked.has(s.id))
  const moving = (s) => !thumb && secAnimLength(s) > 0
  const base = safeName(p.name)
  const guard = async (fn) => { if (!secs.length) return toast('내보낼 섹션을 골라 주세요'); setBusy('준비 중'); try { await fn() } catch (e) { toast('내보내지 못했습니다 — ' + e.message) } setBusy(null) }

  const exportImages = () => guard(async () => {
    const stage = await mountStage(p, secs, { still: true })
    try {
      const files = []; const type = fmt === 'png' ? 'image/png' : 'image/jpeg'; const back = fmt === 'png' && transparent ? undefined : bg
      const one = async (el, name) => { const c = await shot(stage, el, { width, bg: back }); files.push({ name: `${name}.${fmt}`, blob: await canvasBlob(fmt === 'jpg' ? flatten(c, bg) : c, type, 0.92) }) }
      const still = secs.filter((s) => !moving(s)), mov = secs.filter(moving)
      if (mode === 'one' && !thumb) {
        const h = stage.page.getBoundingClientRect().height * (width / W)
        if (h > 30000) throw new Error('한 장으로 묶기에는 너무 깁니다. 개별 파일로 받아 주세요')
        setBusy('한 장으로 묶는 중'); await one(stage.page, base)
      } else for (let i = 0; i < still.length; i++) { setBusy(`이미지 ${i + 1}/${still.length}`); await one(stage.secEl(still[i].id), `${base}-${pad2(p.sections.indexOf(still[i]))}`) }
      stage.destroy()
      if (mov.length) {
        const st2 = await mountStage(p, mov, { t: 0 })
        try { for (let i = 0; i < mov.length; i++) { const len = Math.min(6, secAnimLength(mov[i]) + 0.4); const fps = 10; const fr = await frames(st2, mov[i].id, len, fps, Math.min(width, 860), (k) => setBusy(`움직이는 섹션 ${i + 1}/${mov.length} — ${Math.round(k * 100)}%`)); files.push({ name: `${base}-${pad2(p.sections.indexOf(mov[i]))}.${anim}`, blob: anim === 'gif' ? encodeGif(fr, fps) : await encodeWebp(fr, fps) }) } } finally { st2.destroy() }
      }
      if (files.length === 1) download(blobURL(files[0].blob), files[0].name)
      else { const zip = new JSZip(); files.sort((a, b) => a.name.localeCompare(b.name)).forEach((f) => zip.file(f.name, f.blob)); download(blobURL(await zip.generateAsync({ type: 'blob' })), `${base}.zip`) }
      toast(`${files.length}개 파일을 저장했습니다`)
    } finally { try { stage.destroy() } catch {} }
  })

  const exportPsd = () => guard(async () => {
    const k = psdScale === 2 ? 1 : 0.5; const wpx = Math.round(W * k)
    const stage = await mountStage(p, secs, { still: true })
    try {
      const pr = stage.page.getBoundingClientRect(); const children = []
      const rgb = (c) => { const m = /(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(c) || [0, 0, 0, 0]; return { r: +m[1], g: +m[2], b: +m[3] } }
      const flat = { position: 'static', margin: '0', left: 'auto', top: 'auto', transform: 'none', animation: 'none' }
      for (let i = 0; i < secs.length; i++) {
        setBusy(`섹션 ${i + 1}/${secs.length} 레이어 나누는 중`)
        const el = stage.secEl(secs[i].id); const layers = []
        const leaves = [...el.querySelectorAll('.nd-text,.nd-img,.nd-video')]
        const shots = []
        for (const n of leaves) { const r = n.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue; const c = await shot(stage, n, { width: wpx, extra: flat }); const isText = n.classList.contains('nd-text'); const cs = getComputedStyle(n); shots.push({ name: isText ? (n.innerText || '글자').slice(0, 30) : '사진', left: Math.round((r.left - pr.left) * k), top: Math.round((r.top - pr.top) * k), canvas: c, ...(isText && !/gradient/.test(cs.backgroundImage) ? { text: { text: n.innerText, transform: [1, 0, 0, 1, Math.round((r.left - pr.left) * k), Math.round((r.top - pr.top) * k + parseFloat(cs.fontSize) * k)], style: { font: { name: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim() }, fontSize: parseFloat(cs.fontSize) * k, fillColor: rgb(cs.color) }, shapeType: 'box', boxBounds: [0, 0, Math.round(r.width * k), Math.round(r.height * k)] } } : {}) }) }
        await stage.set(undefined, true)
        const r = el.getBoundingClientRect(); const back = await shot(stage, stage.secEl(secs[i].id), { width: wpx })
        await stage.set(undefined, false)
        layers.push({ name: '배경·도형', left: 0, top: Math.round((r.top - pr.top) * k), canvas: back }, ...shots)
        children.push({ name: `${pad2(p.sections.indexOf(secs[i]))} ${secs[i].name}`, opened: false, children: layers })
      }
      const height = Math.round(pr.height * k)
      setBusy('합친 미리보기 만드는 중'); const whole = await shot(stage, stage.page, { width: wpx, bg: '#ffffff' })
      const buf = writePsd({ width: wpx, height, canvas: whole, children: children.reverse() }, { psb: height > 30000 })
      download(blobURL(new Blob([buf], { type: 'application/octet-stream' })), `${base}.${height > 30000 ? 'psb' : 'psd'}`)
      toast('포토샵 파일을 저장했습니다')
    } finally { stage.destroy() }
  })

  const usedMedia = () => { const ids = new Set(); secs.forEach((s) => walk(s.kids, (n) => { if (n.src?.startsWith('m:')) ids.add(n.src.slice(2)) })); return p.media.filter((m) => ids.has(m.id)) }
  const exportZip = () => guard(async () => {
    const zip = new JSZip(); const map = {}
    for (const m of usedMedia()) { const b = await dataBlob(m.src); const ext = (b.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace('quicktime', 'mov'); const name = `assets/${m.id}.${ext}`; zip.file(name, b); map[m.id] = name }
    zip.file('index.html', pageHTML(p, secs, { map }))
    download(blobURL(await zip.generateAsync({ type: 'blob' })), `${base}-html.zip`); toast('HTML 파일을 저장했습니다')
  })
  const hostImages = async (label) => {
    const stage = await mountStage(p, secs, { still: true }); const images = []
    try { for (let i = 0; i < secs.length; i++) { setBusy(`${label} ${i + 1}/${secs.length}`); const c = flatten(await shot(stage, stage.secEl(secs[i].id), { width: Math.min(width, 1000) }), '#ffffff'); images.push(await blobData(await canvasBlob(c, 'image/jpeg', 0.9))) } } finally { stage.destroy() }
    setBusy('올리는 중')
    const res = await fetch('/api/host', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ images, id: p.hosted?.id, token: p.hosted?.token }) })
    const j = await res.json(); if (!res.ok) throw new Error(j.error)
    patchProject({ hosted: { id: j.id, token: j.token, n: j.files.length } })
    return j.files.map((f) => location.origin + f)
  }
  const host = () => guard(async () => { const urls = await hostImages('섹션 이미지'); setCode(`<div style="max-width:860px;margin:0 auto">\n${urls.map((u) => `<img src="${u}" alt="" style="display:block;width:100%">`).join('\n')}\n</div>`); toast('이미지 코드를 만들었습니다') })
  const publish = () => guard(async () => {
    setBusy('게시하는 중')
    const res = await fetch('/api/publish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ html: pageHTML(p, secs, { note: '이음 상세스튜디오로 만든 페이지입니다' }), id: p.published?.id, token: p.published?.token }) })
    const j = await res.json(); if (!res.ok) throw new Error(j.error)
    patchProject({ published: { id: j.id, token: j.token, at: Date.now() } }); toast(p.published ? '업데이트했습니다' : '웹 주소를 만들었습니다')
  })
  const copy = (t) => navigator.clipboard.writeText(t).then(() => toast('복사했습니다'), () => toast('복사하지 못했습니다'))
  const url = p.published ? `${location.origin}/p/${p.published.id}` : ''

  const Picker = <div className="grp"><span className="grp-t row between"><span>{thumb ? '썸네일' : '섹션'} 선택 <span className="mono">{secs.length}/{p.sections.length}</span></span><button onClick={() => setPicked(picked.size ? new Set() : new Set(p.sections.map((s) => s.id)))}>{picked.size ? '모두 해제' : '모두 선택'}</button></span>
    <div className="slist" style={{ maxHeight: 180, overflow: 'auto' }}>{p.sections.map((s, i) => <label key={s.id} className="sitem"><input type="checkbox" checked={picked.has(s.id)} onChange={() => { const n = new Set(picked); n.has(s.id) ? n.delete(s.id) : n.add(s.id); setPicked(n) }} /><span className="no">{i + 1}</span><span className="grow">{s.name}</span><span className="chip mono">{moving(s) ? anim.toUpperCase() : fmt.toUpperCase()}</span></label>)}</div></div>
  const tabs = thumb ? [['image', '이미지 내보내기', 'Image']] : [['image', '이미지 내보내기', 'Image'], ['psd', 'PSD(포토샵)', 'Layers'], ['html', 'HTML 파일(ZIP)', 'FileCode'], ['host', '이미지 호스팅', 'Link'], ['web', '웹 페이지 게시·Figma', 'Globe']]
  return <Modal title="내보내기" onClose={busy ? undefined : closeDialog} wide>
    <div className="exp">
      <div className="exp-nav">{tabs.map(([k, l, ic]) => <button key={k} className={'nav' + (tab === k ? ' on' : '')} onClick={() => { setTab(k); setCode('') }}><Ic n={ic} />{l}</button>)}</div>
      <div className="exp-b">
        {tab === 'image' && <>{Picker}
          {!thumb && <div className="grp"><span className="grp-t">내보내기 모드</span><Seg value={mode} onChange={setMode} options={[['each', '개별 파일'], ['one', '하나의 이미지']]} /></div>}
          <Field label={thumb ? '출력 크기' : '이미지 너비'}><select className="select" value={wsel} onChange={(e) => setWsel(e.target.value)}>{(thumb ? TSIZES : WIDTHS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          {wsel === 'custom' && <Field label={thumb ? '가로·세로(px)' : '너비(px)'}><input className="input mono" type="number" value={custom} onChange={(e) => setCustom(e.target.value)} /></Field>}
          <div className="two"><div className="grp"><span className="grp-t">포맷</span><Seg value={fmt} onChange={setFmt} options={[['png', 'PNG'], ['jpg', 'JPG']]} /></div><div className="grp"><span className="grp-t">배경</span><div className="row"><input type="color" value={bg} onChange={(e) => setBg(e.target.value)} disabled={transparent && fmt === 'png'} />{fmt === 'png' && <label className="row" style={{ fontSize: 13 }}><input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} />투명</label>}</div></div></div>
          {secs.some(moving) && <div className="grp"><span className="grp-t">움직이는 섹션 포맷</span><Seg value={anim} onChange={setAnim} options={[['webp', 'WebP — 쿠팡'], ['gif', 'GIF — 스마트스토어']]} /><span className="muted" style={{ fontSize: 12 }}>WebP는 용량이 작고 색이 자연스럽습니다. GIF는 어디서나 재생되지만 256색이고 용량이 큽니다. 움직이는 섹션은 따로 저장됩니다</span></div>}
          <button className="btn primary" disabled={!!busy} onClick={exportImages}>{busy ? <><Spinner />{busy}</> : '이미지 내보내기'}</button></>}
        {tab === 'psd' && <>{Picker}
          <div className="grp"><span className="grp-t">해상도</span><Seg value={psdScale} onChange={setPsdScale} options={[[1, '1배 (가로 430px)'], [2, '2배 (가로 860px)']]} /></div>
          <ul className="muted" style={{ fontSize: 13, lineHeight: '20px', paddingLeft: 16, margin: 0 }}><li>섹션마다 폴더로 묶이고 글자는 텍스트 레이어, 사진은 이미지 레이어로 나뉩니다</li><li>포토샵에서 열 때 텍스트 레이어 업데이트 창이 뜨면 업데이트를 눌러 주세요</li><li>폰트는 들어 있지 않습니다. 디자인에 쓴 폰트를 설치해야 같은 모양이 나옵니다</li><li>애니메이션과 영상은 한 장면으로 들어갑니다</li></ul>
          <button className="btn primary" disabled={!!busy} onClick={exportPsd}>{busy ? <><Spinner />{busy}</> : 'PSD 내보내기'}</button></>}
        {tab === 'html' && <>{Picker}
          <p className="sub">글자가 이미지가 아닌 실제 글자로 들어가 검색엔진이 읽을 수 있습니다. 자사몰에 맞습니다. 오픈마켓은 글꼴·스타일 코드를 막는 경우가 많으니 이미지 호스팅 코드를 쓰세요</p>
          <div className="row"><button className="btn primary" disabled={!!busy} onClick={exportZip}>{busy ? <><Spinner />{busy}</> : 'ZIP 다운로드'}</button></div></>}
        {tab === 'host' && <>{Picker}
          <p className="sub">섹션을 이미지로 올려 두고, 쇼핑몰 상세설명 HTML 입력란에는 아래 코드만 붙여 넣습니다. 디자인을 고친 뒤 다시 내보내기를 누르면 같은 주소의 이미지가 바뀝니다</p>
          <div className="row"><button className="btn primary" disabled={!!busy} onClick={host}>{busy ? <><Spinner />{busy}</> : p.hosted ? '다시 내보내기' : '내보내기'}</button>{code && <button className="btn" onClick={() => copy(code)}><Ic n="Copy" />전체 복사</button>}</div>
          {code && <div className="code">{code}</div>}</>}
        {tab === 'web' && <>{Picker}
          <p className="sub">상세페이지 전용 웹 주소를 만듭니다. 공유하거나, Figma의 html.to.design 플러그인에 주소를 넣어 불러올 수 있습니다. 수정한 뒤에는 업데이트를 눌러야 반영됩니다</p>
          <div className="row"><button className="btn primary" disabled={!!busy} onClick={publish}>{busy ? <><Spinner />{busy}</> : p.published ? '업데이트' : '웹 게시'}</button></div>
          {url && <><Field label="웹사이트 URL"><div className="row"><input className="input mono" readOnly value={url} /><button className="btn" onClick={() => copy(url)}><Ic n="Copy" />복사</button><a className="btn" href={url} target="_blank" rel="noopener noreferrer"><Ic n="ExternalLink" />열기</a></div></Field>
            <Field label="iframe 코드"><div className="row"><input className="input mono" readOnly value={`<iframe src="${url}" style="width:100%;max-width:860px;height:1600px;border:0"></iframe>`} /><button className="btn" onClick={() => copy(`<iframe src="${url}" style="width:100%;max-width:860px;height:1600px;border:0"></iframe>`)}><Ic n="Copy" />복사</button></div></Field></>}</>}
      </div>
    </div>
  </Modal>
}
