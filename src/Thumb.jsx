import React, { useState } from 'react'
import { useApp, go, toast, hasAI, newProject, saveProject, openProject, uid, dataToMedia } from './store.js'
import { Ic } from './render.jsx'
import { Field, Spinner } from './ui.jsx'
import { PlanHeader, ProductFields, usePlan } from './Home.jsx'
import { THUMB_TYPES, buildThumb, makeTheme } from './builders.js'
import { planThumbs, aiImage, imagePrompt } from './ai.js'

const SCENE = { product: '상품만 화면 가득, 밝은 단색 배경의 스튜디오 제품 사진', usage: '사람이 이 상품을 실제로 사용하는 장면', benefit: '상품이 한쪽에 크게 놓이고 반대쪽에 글자 넣을 여백이 있는 제품 사진', usp: '상품이 오른쪽에 놓이고 왼쪽이 비어 있는 밝은 단색 배경 제품 사진', modelFull: '모델이 이 상품을 착용하거나 들고 선 전신 사진', modelPart: '모델의 손이나 얼굴 가까이에서 이 상품을 쓰는 클로즈업', promo: '상품이 화면 위쪽에 크게 놓이고 아래쪽이 어둡게 비어 있는 사진', cert: '상품이 가운데 놓인 흰 배경 제품 사진' }
export function ThumbPlan() {
  const draft = useApp((s) => s.route.draft)
  const { v, set, loading, photos } = usePlan(draft)
  const [step, setStep] = useState(1); const [counts, setCounts] = useState({}); const [auto, setAuto] = useState(4); const [extra, setExtra] = useState(''); const [busy, setBusy] = useState(null)
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  const n = total || auto
  const submit = async () => {
    setBusy('컷 구성을 짜고 있습니다')
    try {
      const product = { ...v, features: v.features.map((f) => f.trim()).filter(Boolean) }
      const p = newProject('thumb', { name: (product.name || '상품') + ' 썸네일', product, theme: makeTheme({}) })
      p.media = photos.filter((m) => m.kind !== 'video').map((m) => ({ id: uid(), at: Date.now(), kind: m.kind || 'upload', purpose: m.purpose || 'product', src: m.src, thumb: m.thumb, w: m.w, h: m.h, name: m.name }))
      const prod = p.media.filter((m) => m.purpose === 'product'); const pool = prod.length ? prod : p.media
      const plan = (await planThumbs(product, total ? counts : { _auto: auto }, extra, pool.map((m) => m.src))).slice(0, 12)
      if (!plan.length) throw new Error('컷을 만들지 못했습니다')
      for (let i = 0; i < plan.length; i++) {
        const t = plan[i]; let ref = 'm:' + pool[i % pool.length].id
        if (hasAI()) { setBusy(`썸네일 ${i + 1}/${plan.length}`); try { const img = await aiImage({ prompt: imagePrompt(p, `${t.content?.imagePrompt || SCENE[t.type]}. 정사각형 쇼핑몰 대표 이미지. ${extra}`), refs: pool.slice(0, 2).map((m) => m.src), ratio: '1:1', pref: 'default' }); const m = { id: uid(), at: Date.now(), ...(await dataToMedia(img)), kind: 'ai', purpose: 'product', name: 'AI 썸네일 컷' }; p.media.unshift(m); ref = 'm:' + m.id } catch (e) { if (i === 0) toast('사진 생성에 실패해 올린 사진으로 채웁니다 — ' + e.message) } }
        p.sections.push(buildThumb(t.type, { ...t.content, imagePrompt: undefined }, ref))
      }
      p.chat.push({ id: uid(), role: 'ai', at: Date.now(), text: `썸네일 ${p.sections.length}장을 만들었습니다. 사진을 누르면 배경 제거·자르기·반전·교체를 할 수 있고, 왼쪽 에셋에서 배지를 넣을 수 있습니다`, suggestions: ['1번 썸네일 배경을 더 밝게 바꿔 줘', '2번 썸네일 문구를 더 짧게 줄여 줘', '모든 썸네일에 상품명을 작게 넣어 줘'] })
      await saveProject(p); openProject(p)
    } catch (e) { toast(e.message); setBusy(null) }
  }
  if (loading) return <div className="form"><PlanHeader title="사진을 살펴보고 있습니다" /><div className="steps-bar"><i style={{ width: '45%' }} /></div></div>
  if (busy) return <div className="form" style={{ paddingTop: 120 }}><h1>썸네일을 만들고 있습니다</h1><p className="sub row"><Spinner />{busy}</p><p className="muted" style={{ fontSize: 13 }}>이 화면을 닫지 말아 주세요</p></div>
  return <div className="main" style={{ height: '100%' }}><div className="form">
    <PlanHeader title={step === 1 ? '상품 기획' : '촬영 타입'} sub={step === 1 ? '상품명, 사진, 특징을 확인해 주세요' : '만들 컷의 종류와 장수를 골라 주세요. 건너뛰면 AI가 상품에 맞게 고릅니다'} />
    {step === 1 ? <>
      <div className="maker-photos" style={{ padding: 0 }}>{photos.map((p, i) => <div className="pthumb" key={i}><img src={p.thumb || p.src} alt="" /></div>)}</div>
      <ProductFields v={v} set={set} />
      <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary lg" onClick={() => (v.name.trim() ? setStep(2) : toast('상품명을 적어 주세요'))}>다음<Ic n="ArrowRight" /></button></div>
    </> : <>
      <div className="row between"><span className="muted">만들 장수</span><span className="mono" style={{ fontSize: 18, fontWeight: 500 }}>{n}장</span></div>
      <div className="two">{THUMB_TYPES.map((t) => <div key={t.key} className="card" style={{ padding: 16 }}><div style={{ fontWeight: 500 }}>{t.label}</div><div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>{t.desc}</div><div className="row"><button className="ibtn" style={{ boxShadow: 'inset 0 0 0 1px var(--line2)' }} onClick={() => setCounts({ ...counts, [t.key]: Math.max(0, (counts[t.key] || 0) - 1) })} aria-label="줄이기"><Ic n="Minus" /></button><span className="mono" style={{ width: 24, textAlign: 'center' }}>{counts[t.key] || 0}</span><button className="ibtn" style={{ boxShadow: 'inset 0 0 0 1px var(--line2)' }} onClick={() => setCounts({ ...counts, [t.key]: Math.min(4, (counts[t.key] || 0) + 1) })} aria-label="늘리기"><Ic n="Plus" /></button></div></div>)}</div>
      {!total && <div className="card row between" style={{ padding: 16 }}><div><div style={{ fontWeight: 500 }}>AI가 알아서 고르기</div><div className="muted" style={{ fontSize: 13 }}>장수만 정하면 상품에 맞는 컷으로 채웁니다</div></div><div className="row"><button className="ibtn" style={{ boxShadow: 'inset 0 0 0 1px var(--line2)' }} onClick={() => setAuto(Math.max(1, auto - 1))} aria-label="줄이기"><Ic n="Minus" /></button><span className="mono" style={{ width: 24, textAlign: 'center' }}>{auto}</span><button className="ibtn" style={{ boxShadow: 'inset 0 0 0 1px var(--line2)' }} onClick={() => setAuto(Math.min(10, auto + 1))} aria-label="늘리기"><Ic n="Plus" /></button></div></div>}
      <Field label="추가 요청사항"><textarea className="textarea" rows={2} value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="예: 배경은 밝은 베이지 톤으로" /></Field>
      {hasAI() ? <p className="muted" style={{ fontSize: 13 }}>장수만큼 사진 생성 API 비용이 듭니다</p> : <p className="muted" style={{ fontSize: 13 }}>AI 키가 없어 올린 사진으로 틀만 만듭니다</p>}
      <div className="row between"><button className="btn" onClick={() => setStep(1)}><Ic n="ArrowLeft" />이전</button><button className="btn primary lg" onClick={submit}>제출하기<Ic n="ArrowRight" /></button></div>
    </>}
  </div></div>
}
