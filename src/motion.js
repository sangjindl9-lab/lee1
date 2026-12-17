// 사진을 카메라가 움직이는 영상으로 만든다(브라우저에서 바로 녹화).
import { loadImg } from './store.js'

export const MOTIONS = [['in', '줌 인'], ['out', '줌 아웃'], ['panL', '왼쪽으로 팬'], ['panR', '오른쪽으로 팬'], ['none', '정지']]
export function drawCover(g, img, W, H, k = 0, motion = 'in') {
  const iw = img.naturalWidth || img.videoWidth || img.width, ih = img.naturalHeight || img.videoHeight || img.height
  if (!iw) return
  const base = Math.max(W / iw, H / ih)
  let z = 1, ox = 0
  if (motion === 'in') z = 1 + 0.14 * k; else if (motion === 'out') z = 1.14 - 0.14 * k; else if (motion === 'panL') { z = 1.14; ox = (0.5 - k) * 0.12 } else if (motion === 'panR') { z = 1.14; ox = (k - 0.5) * 0.12 }
  const w = iw * base * z, h = ih * base * z
  g.drawImage(img, (W - w) / 2 + ox * W, (H - h) / 2, w, h)
}
export const recMime = () => ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => window.MediaRecorder?.isTypeSupported(m)) || ''
export const blobToData = (b) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b) })

export async function motionVideo(src, seconds = 4, ratio = '9:16', motion = 'in', onProgress) {
  const mime = recMime(); if (!mime) throw new Error('이 브라우저는 영상 녹화를 지원하지 않습니다')
  const img = await loadImg(src)
  const [a, b] = ratio === 'auto' ? [img.naturalWidth, img.naturalHeight] : ratio.split(':').map(Number)
  const H = a >= b ? 720 : 1280, Wd = Math.round((H * a) / b / 2) * 2
  const c = document.createElement('canvas'); c.width = Wd; c.height = H; const g = c.getContext('2d')
  const rec = new MediaRecorder(c.captureStream(30), { mimeType: mime, videoBitsPerSecond: 5_000_000 }); const chunks = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  const done = new Promise((res) => (rec.onstop = res))
  rec.start()
  const t0 = performance.now()
  await new Promise((res) => { const f = () => { const k = Math.min(1, (performance.now() - t0) / 1000 / seconds); g.fillStyle = '#000'; g.fillRect(0, 0, Wd, H); drawCover(g, img, Wd, H, k, motion); onProgress?.(k); k < 1 ? requestAnimationFrame(f) : res() }; f() })
  rec.stop(); await done
  const blob = new Blob(chunks, { type: mime.split(';')[0] })
  c.getContext('2d').drawImage(img, 0, 0, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, Wd, H); drawCover(g, img, Wd, H, 0, motion)
  const t = document.createElement('canvas'); t.width = 240; t.height = Math.round((240 * H) / Wd); t.getContext('2d').drawImage(c, 0, 0, t.width, t.height)
  return { src: await blobToData(blob), thumb: t.toDataURL('image/jpeg', 0.7), w: Wd, h: H }
}
