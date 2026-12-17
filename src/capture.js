// 화면 밖에 페이지를 그려 놓고 이미지로 찍는다.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { toCanvas } from 'html-to-image'
import { GIFEncoder, quantize, applyPalette } from 'gifenc'
import { Page } from './render.jsx'
import { W } from './builders.js'

const raf2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
const fontCache = new Map()
const toData = (blob) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob) })
function inRange(range, cps) {
  if (!range) return true
  return range.split(',').some((part) => { const m = /U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/i.exec(part.trim()); if (!m) return false; const lo = parseInt(m[1].replace(/\?/g, '0'), 16), hi = m[2] ? parseInt(m[2], 16) : parseInt(m[1].replace(/\?/g, 'f'), 16); for (const c of cps) if (c >= lo && c <= hi) return true; return false })
}
// 실제로 쓰인 글자가 들어 있는 폰트 조각만 골라 넣는다(한글 폰트는 조각이 수백 개라 전부 넣으면 너무 느리다).
async function fontCSS(el) {
  const text = el.innerText || ''; const cps = new Set(); for (const ch of text) cps.add(ch.codePointAt(0))
  const fams = new Set(); el.querySelectorAll('*').forEach((n) => getComputedStyle(n).fontFamily.split(',').forEach((f) => fams.add(f.trim().replace(/^["']|["']$/g, '').toLowerCase())))
  const rules = []
  for (const sheet of document.styleSheets) { let list; try { list = sheet.cssRules } catch { continue } for (const r of list) if (r.constructor.name === 'CSSFontFaceRule' || r.type === 5) { const fam = r.style.getPropertyValue('font-family').replace(/["']/g, '').trim().toLowerCase(); if (fams.has(fam) && inRange(r.style.getPropertyValue('unicode-range'), cps)) rules.push({ r, base: sheet.href || location.href }) } }
  const out = await Promise.all(rules.slice(0, 400).map(async ({ r, base }) => {
    const src = r.style.getPropertyValue('src'); const m = /url\(["']?([^"')]+)["']?\)/.exec(src); if (!m) return ''
    const url = new URL(m[1], base).href
    if (!fontCache.has(url)) fontCache.set(url, fetch(url).then((x) => x.blob()).then(toData).catch(() => null))
    const data = await fontCache.get(url); if (!data) return ''
    return `@font-face{font-family:${r.style.getPropertyValue('font-family')};font-style:${r.style.getPropertyValue('font-style') || 'normal'};font-weight:${r.style.getPropertyValue('font-weight') || '400'};src:url(${data}) format("woff2");unicode-range:${r.style.getPropertyValue('unicode-range') || 'U+0-10FFFF'}}`
  }))
  return out.join('\n')
}

export async function mountStage(project, sections, opt = {}) {
  const host = document.createElement('div')
  host.style.cssText = `position:fixed;left:-30000px;top:0;width:${W}px;pointer-events:none;z-index:-1`
  document.body.appendChild(host)
  const root = createRoot(host)
  const render = (t, hide) => flushSync(() => root.render(React.createElement(Page, { project, sections, t, ctx: { hide, noAnim: opt.still }, style: opt.style })))
  render(opt.t ?? (opt.still ? undefined : 1e6), opt.hide)
  await document.fonts.ready; await raf2()
  await Promise.all([...host.querySelectorAll('img')].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r }))))
  const fonts = await fontCSS(host)
  await raf2()
  return {
    host, page: host.firstChild, fonts,
    set: async (t, hide) => { render(t, hide); await raf2() },
    secEl: (id) => host.querySelector(`[data-sec="${id}"]`),
    destroy: () => { root.unmount(); host.remove() },
  }
}
export async function shot(stage, el, { width = W, bg, extra } = {}) {
  // 배경색은 찍은 뒤에 깐다(옵션으로 주면 요소 자신의 배경을 덮어써 버린다)
  const c = await toCanvas(el, { pixelRatio: width / W, fontEmbedCSS: stage.fonts, cacheBust: false, style: extra })
  return bg ? flatten(c, bg) : c
}
export const canvasBlob = (c, type = 'image/png', q = 0.92) => new Promise((res) => c.toBlob(res, type, q))
export function flatten(c, bg = '#ffffff') { const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const g = o.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, 0, 0); return o }

// 섹션 하나를 시간에 따라 여러 장 찍는다.
export async function frames(stage, secId, seconds, fps, width, onProgress) {
  const out = []; const n = Math.max(2, Math.round(seconds * fps))
  for (let i = 0; i < n; i++) { await stage.set(i / fps); out.push(flatten(await shot(stage, stage.secEl(secId), { width }), '#ffffff')); onProgress?.((i + 1) / n) }
  await stage.set(1e6)
  return out
}
export function encodeGif(list, fps) {
  const gif = GIFEncoder(); const { width, height } = list[0]
  list.forEach((c, i) => { const d = c.getContext('2d').getImageData(0, 0, width, height).data; const pal = quantize(d, 256); gif.writeFrame(applyPalette(d, pal), width, height, { palette: pal, delay: i === list.length - 1 ? 1400 : Math.round(1000 / fps) }) })
  gif.finish()
  return new Blob([gif.bytes()], { type: 'image/gif' })
}
// 프레임마다 WebP로 인코딩한 뒤 애니메이션 컨테이너(VP8X·ANIM·ANMF)로 묶는다.
export async function encodeWebp(list, fps, q = 0.85) {
  const u24 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255]
  const u32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255]
  const chunk = (tag, data) => { const pad = data.length % 2; const b = new Uint8Array(8 + data.length + pad); b.set([...tag].map((c) => c.charCodeAt(0)), 0); b.set(u32(data.length), 4); b.set(data, 8); return b }
  const { width, height } = list[0]; const parts = []; let alpha = false
  for (let i = 0; i < list.length; i++) {
    const buf = new Uint8Array(await (await canvasBlob(list[i], 'image/webp', q)).arrayBuffer())
    if (String.fromCharCode(...buf.slice(8, 12)) !== 'WEBP') throw new Error('이 브라우저는 WebP 저장을 지원하지 않습니다')
    const inner = []; let o = 12
    while (o + 8 <= buf.length) { const tag = String.fromCharCode(...buf.slice(o, o + 4)); const size = buf[o + 4] | (buf[o + 5] << 8) | (buf[o + 6] << 16) | (buf[o + 7] << 24); const end = o + 8 + size + (size % 2); if (['VP8 ', 'VP8L', 'ALPH'].includes(tag)) { inner.push(buf.slice(o, Math.min(end, buf.length))); if (tag !== 'VP8 ') alpha = true } o = end }
    const body = inner.reduce((n, x) => n + x.length + (x.length % 2), 0)
    const data = new Uint8Array(16 + body); const dur = i === list.length - 1 ? 1400 : Math.round(1000 / fps)
    data.set([...u24(0), ...u24(0), ...u24(width - 1), ...u24(height - 1), ...u24(dur), 0], 0)
    let p = 16; for (const x of inner) { data.set(x, p); p += x.length + (x.length % 2) }
    parts.push(chunk('ANMF', data))
  }
  const vp8x = chunk('VP8X', new Uint8Array([0x02 | (alpha ? 0x10 : 0), 0, 0, 0, ...u24(width - 1), ...u24(height - 1)]))
  const anim = chunk('ANIM', new Uint8Array([255, 255, 255, 255, 0, 0]))
  const total = 4 + vp8x.length + anim.length + parts.reduce((n, x) => n + x.length, 0)
  const head = new Uint8Array(12); head.set([82, 73, 70, 70, ...u32(total), 87, 69, 66, 80], 0)
  return new Blob([head, vp8x, anim, ...parts], { type: 'image/webp' })
}
