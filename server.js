// 이음 상세스튜디오 서버 — 정적 파일 + AI 중계 + 웹 게시/이미지 호스팅
import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import dns from 'node:dns/promises'
import net from 'node:net'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = process.env.PORT || 3000
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data')
fs.mkdirSync(path.join(DATA, 'pub'), { recursive: true })
fs.mkdirSync(path.join(DATA, 'host'), { recursive: true })

const env = (k, d = '') => (process.env[k] || d).trim()
const MODELS = {
  geminiText: env('GEMINI_TEXT_MODEL', 'gemini-3.1-flash-lite'),
  geminiImage: env('GEMINI_IMAGE_MODEL', 'gemini-3.1-flash-image'),
  geminiTts: env('GEMINI_TTS_MODEL', 'gemini-2.5-flash-preview-tts'),
  openaiText: env('OPENAI_TEXT_MODEL', 'gpt-6.2-astra'),
  openaiImage: env('OPENAI_IMAGE_MODEL', 'gpt-image-2.5-sunburst'),
  openaiTts: env('OPENAI_TTS_MODEL', 'gpt-4o-mini-tts'),
}
const GEMINI_BASE = env('GEMINI_BASE_URL', 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '')
const OPENAI_BASE = env('OPENAI_BASE_URL', 'https://api.openai.com/v1').replace(/\/$/, '')

const app = express()
app.set('trust proxy', 1)
app.use(express.json({ limit: '40mb' }))

// ── 사용량 제한: 서버에 저장된 키를 쓸 때만 적용(본인 키를 넣은 사용자는 제한 없음)
const hits = new Map()
const HOURLY = Number(env('RATE_PER_HOUR', '120'))
function limited(req) {
  const ip = req.ip || 'x'
  const now = Date.now()
  const arr = (hits.get(ip) || []).filter((t) => now - t < 3600_000)
  if (arr.length >= HOURLY) return true
  arr.push(now)
  hits.set(ip, arr)
  return false
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some((t) => now - t < 3600_000)) hits.delete(k) }, 600_000).unref()

const redact = (s) => String(s).replace(/sk-[A-Za-z0-9_\-]{12,}/g, '[키 숨김]').replace(/AIza[A-Za-z0-9_\-]{20,}/g, '[키 숨김]')
class AiErr extends Error { constructor(m, status = 502) { super(m); this.status = status } }

async function post(url, init, timeoutMs = 120_000) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let res
  try { res = await fetch(url, { ...init, method: 'POST', signal: ctrl.signal }) }
  catch (e) { throw new AiErr(e?.name === 'AbortError' ? 'AI 응답 시간이 초과되었습니다' : 'AI 서버에 연결하지 못했습니다') }
  finally { clearTimeout(timer) }
  if (!res.ok) {
    let detail = ''
    try { detail = String((await res.json())?.error?.message || '').slice(0, 240) } catch {}
    const msg = res.status === 401 || res.status === 403 ? 'API 키가 올바르지 않거나 권한이 없습니다'
      : res.status === 404 ? '모델 이름이 올바르지 않습니다'
      : res.status === 429 ? 'AI 사용량 한도에 걸렸습니다. 잠시 후 다시 시도해 주세요'
      : `AI 요청이 거부되었습니다(${res.status})`
    throw new AiErr(redact(detail ? `${msg} — ${detail}` : msg), res.status === 429 ? 429 : 502)
  }
  return res
}

const parseData = (u) => { const m = /^data:([^;,]+);base64,(.+)$/s.exec(u || ''); return m ? { mime: m[1], b64: m[2] } : null }

// 키 고르기: 서버 환경변수 우선, 없으면 사용자가 앱 설정에 넣은 키
function keysOf(req) {
  const u = req.body?.keys || {}
  const g = env('GEMINI_API_KEY'), o = env('OPENAI_API_KEY')
  return { gemini: g || String(u.gemini || '').trim(), openai: o || String(u.openai || '').trim(), server: !!(g || o) }
}

async function geminiText(key, { system, text, images, maxTokens, json }) {
  const body = {
    contents: [{ role: 'user', parts: [...images.map((i) => ({ inline_data: { mime_type: i.mime, data: i.b64 } })), { text }] }],
    systemInstruction: { parts: [{ text: system }] },
    generationConfig: { maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) },
  }
  const res = await post(`${GEMINI_BASE}/models/${encodeURIComponent(MODELS.geminiText)}:generateContent`, { headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) })
  const j = await res.json()
  const out = (j?.candidates?.[0]?.content?.parts || []).map((p) => p?.text || '').join('')
  if (!out) throw new AiErr('AI가 빈 응답을 보냈습니다')
  return out
}
async function openaiText(key, { system, text, images, maxTokens, json }) {
  const body = {
    model: MODELS.openaiText, max_completion_tokens: maxTokens,
    ...(json ? { response_format: { type: 'json_object' } } : {}),
    messages: [{ role: 'system', content: system }, { role: 'user', content: [...images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mime};base64,${i.b64}` } })), { type: 'text', text }] }],
  }
  const res = await post(`${OPENAI_BASE}/chat/completions`, { headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body) })
  const out = String((await res.json())?.choices?.[0]?.message?.content || '')
  if (!out) throw new AiErr('AI가 빈 응답을 보냈습니다')
  return out
}
const RATIO_OPENAI = { '1:1': '1024x1024', '3:4': '1024x1536', '9:16': '1024x1536', '4:3': '1536x1024', '16:9': '1536x1024' }
async function geminiImage(key, { prompt, refs, ratio }) {
  const body = { contents: [{ role: 'user', parts: [{ text: prompt }, ...refs.map((i) => ({ inline_data: { mime_type: i.mime, data: i.b64 } }))] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], ...(ratio ? { imageConfig: { aspectRatio: ratio } } : {}) } }
  const res = await post(`${GEMINI_BASE}/models/${encodeURIComponent(MODELS.geminiImage)}:generateContent`, { headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) }, 180_000)
  const j = await res.json()
  const part = (j?.candidates?.[0]?.content?.parts || []).find((p) => p?.inlineData?.data || p?.inline_data?.data)
  const d = part?.inlineData || part?.inline_data
  if (!d?.data) throw new AiErr(`이미지가 만들어지지 않았습니다 ${String(j?.candidates?.[0]?.finishReason || j?.promptFeedback?.blockReason || '').slice(0, 60)}`)
  return `data:${d.mimeType || d.mime_type || 'image/png'};base64,${d.data}`
}
async function openaiImage(key, { prompt, refs, ratio, fast }) {
  const size = RATIO_OPENAI[ratio] || '1024x1024'
  let res
  if (refs.length) {
    const form = new FormData()
    form.append('model', MODELS.openaiImage); form.append('prompt', prompt); form.append('size', size); form.append('quality', fast ? 'low' : 'medium')
    refs.forEach((i, n) => form.append('image[]', new Blob([Buffer.from(i.b64, 'base64')], { type: i.mime }), `ref-${n + 1}.${i.mime.split('/')[1] || 'png'}`))
    res = await post(`${OPENAI_BASE}/images/edits`, { headers: { authorization: `Bearer ${key}` }, body: form }, 180_000)
  } else {
    res = await post(`${OPENAI_BASE}/images/generations`, { headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ model: MODELS.openaiImage, prompt, size, quality: fast ? 'low' : 'medium' }) }, 180_000)
  }
  const b64 = (await res.json())?.data?.[0]?.b64_json
  if (!b64) throw new AiErr('이미지가 만들어지지 않았습니다')
  return `data:image/png;base64,${b64}`
}

const wrap = (fn) => async (req, res) => {
  try { await fn(req, res) } catch (e) { res.status(e?.status || 500).json({ error: redact(e?.message || '서버 오류') }) }
}

app.get('/api/config', (req, res) => {
  const g = !!env('GEMINI_API_KEY'), o = !!env('OPENAI_API_KEY')
  res.json({ server: { gemini: g, openai: o }, models: MODELS })
})

app.post('/api/ai/text', wrap(async (req, res) => {
  const k = keysOf(req)
  if (!k.gemini && !k.openai) throw new AiErr('AI 키가 없습니다. 설정에서 키를 넣어 주세요', 400)
  if (k.server && limited(req)) throw new AiErr('요청이 너무 많습니다. 잠시 후 다시 시도해 주세요', 429)
  const r = { system: String(req.body.system || ''), text: String(req.body.text || ''), images: (req.body.images || []).map(parseData).filter(Boolean).slice(0, 8), maxTokens: Math.min(Number(req.body.maxTokens) || 8000, 32000), json: !!req.body.json }
  const order = req.body.pref === 'openai' ? ['openai', 'gemini'] : ['gemini', 'openai']
  let last
  for (const p of order) {
    if (!k[p]) continue
    try { return res.json({ text: await (p === 'gemini' ? geminiText : openaiText)(k[p], r), provider: p }) } catch (e) { last = e }
  }
  throw last
}))

app.post('/api/ai/image', wrap(async (req, res) => {
  const k = keysOf(req)
  if (!k.gemini && !k.openai) throw new AiErr('AI 키가 없습니다. 설정에서 키를 넣어 주세요', 400)
  if (k.server && limited(req)) throw new AiErr('요청이 너무 많습니다. 잠시 후 다시 시도해 주세요', 429)
  const r = { prompt: String(req.body.prompt || '').slice(0, 4000), refs: (req.body.refs || []).map(parseData).filter(Boolean).slice(0, 5), ratio: String(req.body.ratio || ''), fast: req.body.pref === 'fast' }
  const order = req.body.pref === 'openai' ? ['openai', 'gemini'] : ['gemini', 'openai']
  let last
  for (const p of order) {
    if (!k[p]) continue
    try { return res.json({ image: await (p === 'gemini' ? geminiImage : openaiImage)(k[p], r), provider: p }) } catch (e) { last = e }
  }
  throw last
}))

// 나레이션 음성. OpenAI는 mp3, Gemini는 PCM을 WAV로 감싸 돌려준다.
function wav(pcm, rate = 24000) {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22)
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([h, pcm])
}
const VOICES = { gemini: { 여성1: 'Kore', 여성2: 'Aoede', 남성1: 'Puck', 남성2: 'Charon' }, openai: { 여성1: 'nova', 여성2: 'shimmer', 남성1: 'onyx', 남성2: 'echo' } }
app.post('/api/tts', wrap(async (req, res) => {
  const k = keysOf(req)
  if (!k.gemini && !k.openai) throw new AiErr('AI 키가 없습니다', 400)
  if (k.server && limited(req)) throw new AiErr('요청이 너무 많습니다', 429)
  const text = String(req.body.text || '').slice(0, 600), voice = String(req.body.voice || '여성1')
  let last
  for (const p of ['gemini', 'openai']) {
    if (!k[p]) continue
    try {
      if (p === 'gemini') {
        const r = await post(`${GEMINI_BASE}/models/${encodeURIComponent(MODELS.geminiTts)}:generateContent`, { headers: { 'content-type': 'application/json', 'x-goog-api-key': k.gemini }, body: JSON.stringify({ contents: [{ parts: [{ text }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICES.gemini[voice] || 'Kore' } } } } }) })
        const d = (await r.json())?.candidates?.[0]?.content?.parts?.find((x) => x.inlineData?.data)?.inlineData
        if (!d) throw new AiErr('음성이 만들어지지 않았습니다')
        const rate = Number(/rate=(\d+)/.exec(d.mimeType || '')?.[1]) || 24000
        return res.json({ audio: `data:audio/wav;base64,${wav(Buffer.from(d.data, 'base64'), rate).toString('base64')}` })
      }
      const r = await post(`${OPENAI_BASE}/audio/speech`, { headers: { 'content-type': 'application/json', authorization: `Bearer ${k.openai}` }, body: JSON.stringify({ model: MODELS.openaiTts, voice: VOICES.openai[voice] || 'nova', input: text, response_format: 'mp3' }) })
      return res.json({ audio: `data:audio/mpeg;base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}` })
    } catch (e) { last = e }
  }
  throw last
}))

// URL로 사진 가져오기. 내부망 주소는 막는다.
const isPrivate = (ip) => {
  if (net.isIPv6(ip)) return ip === '::1' || /^f[cd]/i.test(ip) || /^fe80/i.test(ip) || ip.startsWith('::ffff:') && isPrivate(ip.slice(7))
  const [a, b] = ip.split('.').map(Number)
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127) || a >= 224
}
app.post('/api/fetch-image', wrap(async (req, res) => {
  if (limited(req)) throw new AiErr('요청이 너무 많습니다', 429)
  let u
  try { u = new URL(String(req.body.url || '')) } catch { throw new AiErr('주소가 올바르지 않습니다', 400) }
  if (!/^https?:$/.test(u.protocol)) throw new AiErr('http 또는 https 주소만 됩니다', 400)
  const addrs = await dns.lookup(u.hostname, { all: true }).catch(() => [])
  if (!addrs.length || addrs.some((a) => isPrivate(a.address))) throw new AiErr('이 주소는 가져올 수 없습니다', 400)
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 15000)
  let r
  try { r = await fetch(u, { signal: ctrl.signal, redirect: 'error', headers: { 'user-agent': 'Mozilla/5.0 EumDetailStudio' } }) } catch { throw new AiErr('사진을 가져오지 못했습니다', 400) } finally { clearTimeout(timer) }
  const type = (r.headers.get('content-type') || '').split(';')[0]
  if (!r.ok || !/^image\/(png|jpe?g|webp|gif)$/.test(type)) throw new AiErr('이미지 주소가 아닙니다', 400)
  const buf = Buffer.from(await r.arrayBuffer())
  if (buf.length > 15 * 1024 * 1024) throw new AiErr('사진이 너무 큽니다(15MB 이하)', 400)
  res.json({ image: `data:${type};base64,${buf.toString('base64')}` })
}))

// 웹 게시: 받은 HTML을 저장해 /p/:id 로 보여 준다. 스크립트는 실행되지 않게 샌드박스로 연다.
const okId = (s) => /^[a-z0-9]{8,24}$/.test(s)
const metaPath = (dir, id) => path.join(DATA, dir, `${id}.json`)
function ownerCheck(dir, id, token) {
  if (!id) return { id: crypto.randomBytes(6).toString('hex'), token: crypto.randomBytes(16).toString('hex') }
  if (!okId(id) || !fs.existsSync(metaPath(dir, id))) throw new AiErr('게시물을 찾을 수 없습니다', 404)
  const m = JSON.parse(fs.readFileSync(metaPath(dir, id), 'utf8'))
  if (m.token !== token) throw new AiErr('수정 권한이 없습니다', 403)
  return { id, token }
}
app.post('/api/publish', wrap(async (req, res) => {
  if (limited(req)) throw new AiErr('요청이 너무 많습니다', 429)
  const html = String(req.body.html || '')
  if (!html || html.length > 38 * 1024 * 1024) throw new AiErr('내용이 없거나 너무 큽니다', 400)
  const { id, token } = ownerCheck('pub', req.body.id, req.body.token)
  fs.writeFileSync(path.join(DATA, 'pub', `${id}.html`), html)
  fs.writeFileSync(metaPath('pub', id), JSON.stringify({ token, at: Date.now() }))
  res.json({ id, token })
}))
app.get('/p/:id', (req, res) => {
  const f = path.join(DATA, 'pub', `${req.params.id}.html`)
  if (!okId(req.params.id) || !fs.existsSync(f)) return res.status(404).send('게시된 페이지가 없습니다')
  res.set('Content-Security-Policy', "sandbox allow-popups; default-src 'none'; img-src data: https:; media-src data: https:; style-src 'unsafe-inline' https:; font-src https: data:")
  res.set('X-Content-Type-Options', 'nosniff')
  res.type('html').send(fs.readFileSync(f))
})

// 이미지 호스팅: 섹션 이미지를 올려 두고 쇼핑몰에는 <img> 코드만 붙인다.
app.post('/api/host', wrap(async (req, res) => {
  if (limited(req)) throw new AiErr('요청이 너무 많습니다', 429)
  const imgs = (req.body.images || []).map(parseData).filter((d) => d && /^image\/(png|jpeg|webp|gif)$/.test(d.mime)).slice(0, 60)
  if (!imgs.length) throw new AiErr('이미지가 없습니다', 400)
  const { id, token } = ownerCheck('host', req.body.id, req.body.token)
  const dir = path.join(DATA, 'host', id)
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true })
  const names = imgs.map((d, n) => { const name = `${String(n + 1).padStart(2, '0')}.${d.mime.split('/')[1].replace('jpeg', 'jpg')}`; fs.writeFileSync(path.join(dir, name), Buffer.from(d.b64, 'base64')); return name })
  fs.writeFileSync(metaPath('host', id), JSON.stringify({ token, at: Date.now() }))
  res.json({ id, token, files: names.map((n) => `/h/${id}/${n}`) })
}))
app.get('/h/:id/:name', (req, res) => {
  if (!okId(req.params.id) || !/^\d{2}\.(png|jpg|webp|gif)$/.test(req.params.name)) return res.status(404).end()
  const f = path.join(DATA, 'host', req.params.id, req.params.name)
  if (!fs.existsSync(f)) return res.status(404).end()
  res.set('Cache-Control', 'public, max-age=300'); res.set('X-Content-Type-Options', 'nosniff')
  res.sendFile(f)
})

app.get('/healthz', (req, res) => res.send('ok'))
const dist = path.join(__dirname, 'dist')
app.use(express.static(dist, { index: false, maxAge: '1h' }))
app.get(/^\/(?!api\/|p\/|h\/).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')))

app.listen(PORT, () => console.log(`이음 상세스튜디오 http://localhost:${PORT}`))
