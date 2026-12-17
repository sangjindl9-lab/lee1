// 사진 기반 서비스(K-FACE·K-PALM·K-BEAUTY·K-PHOTO).
// 원칙: 결제한 이용권에만 사진을 받는다 / 올린 파일은 다시 인코딩해 위치·기기 정보를 지운다 / 결과가 저장되면 올린 사진을 지운다 /
//       얼굴에서 성격·지능·건강 등을 판정하지 않는다(K-FACE 는 기념 카드와 전통 용어 설명) / 손금은 사용자가 직접 표시한 선의 길이·모양만 잰다 /
//       퍼스널 컬러는 사용자가 찍은 지점의 색을 재는 참고용이다. 유료 외부 API 를 부르지 않는다.
import { and, db, eq, inArray, isNull, t } from '@kdna/db';
import type { ServiceCode } from '@kdna/engines/services';
import { translate } from '@kdna/i18n';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { signInternal, type SessionInfo } from './auth';
import { env } from './env';
import { storage } from './infra';
import { ACTIVE_ORDER_STATUSES, OrderError, getOrderForSession } from './orders';
import { getBrowser } from './pdf';
import type { Report, Section } from './reports';

export const PHOTO_SERVICES: readonly ServiceCode[] = ['kface', 'kpalm', 'kbeauty', 'kphoto'];
export const PHOTO_CONSENT_VERSION = '2026-12-draft';
export const UPLOAD_LIMITS = { maxBytes: 12 * 1024 * 1024, maxPixels: 50_000_000, minSide: 400, maxSide: 2000, perEntitlement: 8, keepHours: 24 };
const MAX_PHOTOS: Record<string, number> = { kface: 1, kpalm: 1, kbeauty: 1, kphoto: 4 };

export class UploadError extends Error {
  override name = 'UploadError';
  constructor(public code: 'consent_required' | 'too_large' | 'unsupported_type' | 'unreadable' | 'too_small' | 'too_many') { super(code); }
}

/** 파일 시그니처로 형식을 판별한다(확장자·Content-Type 은 믿지 않는다). */
export function sniffImage(b: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** 다시 인코딩(메타데이터 제거·방향 보정·크기 제한)하고 밝기·선명도를 잰다. */
export async function sanitizeImage(bytes: Buffer): Promise<{ jpeg: Buffer; width: number; height: number; quality: { brightness: number; sharpness: number; warnings: string[] } }> {
  if (bytes.byteLength > UPLOAD_LIMITS.maxBytes) throw new UploadError('too_large');
  if (!sniffImage(bytes)) throw new UploadError('unsupported_type');
  let out: { data: Buffer; info: sharp.OutputInfo };
  try {
    out = await sharp(bytes, { limitInputPixels: UPLOAD_LIMITS.maxPixels, failOn: 'error' }).rotate()
      .resize({ width: UPLOAD_LIMITS.maxSide, height: UPLOAD_LIMITS.maxSide, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 88, mozjpeg: true }).toBuffer({ resolveWithObject: true }); // 메타데이터는 기본으로 버려진다
  } catch { throw new UploadError('unreadable'); }
  if (Math.min(out.info.width, out.info.height) < UPLOAD_LIMITS.minSide) throw new UploadError('too_small');
  const small = sharp(out.data).resize({ width: 320, height: 320, fit: 'inside' }).greyscale();
  const brightness = (await small.clone().stats()).channels[0]!.mean;
  const sharpness = (await small.clone().convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0], scale: 1, offset: 128 }).stats()).channels[0]!.stdev;
  const warnings = [brightness < 55 ? 'too_dark' : null, brightness > 225 ? 'too_bright' : null, sharpness < 3 ? 'blurry' : null].filter((x): x is string => !!x);
  return { jpeg: out.data, width: out.info.width, height: out.info.height, quality: { brightness: Math.round(brightness), sharpness: Math.round(sharpness * 10) / 10, warnings } };
}

async function ownedPhotoEntitlement(entitlementId: string, session: SessionInfo | null) {
  const [ent] = await db().select().from(t.entitlements).where(eq(t.entitlements.id, entitlementId));
  if (!ent || !PHOTO_SERVICES.includes(ent.serviceCode as ServiceCode)) throw new OrderError('not_found');
  const order = await getOrderForSession(ent.orderId, session); // 타인 주문이면 not_found
  if (!ACTIVE_ORDER_STATUSES.includes(order.status) || ent.status !== 'WAITING_INPUT') throw new OrderError('invalid_state');
  return { ent, order };
}

/** 사진 올리기. 결제한 본인의 대기 이용권에만, 동의한 경우에만 받는다. */
export async function saveUpload(session: SessionInfo | null, entitlementId: string, bytes: Buffer, consent: boolean) {
  if (!consent) throw new UploadError('consent_required');
  const { ent } = await ownedPhotoEntitlement(entitlementId, session);
  const live = await db().select({ id: t.uploads.id }).from(t.uploads).where(and(eq(t.uploads.entitlementId, ent.id), isNull(t.uploads.deletedAt)));
  if (live.length >= UPLOAD_LIMITS.perEntitlement) throw new UploadError('too_many');
  const img = await sanitizeImage(bytes);
  const id = randomUUID();
  const objectKey = `uploads/${ent.id}/${id}.jpg`;
  await storage.put(objectKey, img.jpeg, 'image/jpeg');
  await db().insert(t.uploads).values({
    id, guestId: session!.userId ? null : session!.guestId, userId: session!.userId, purpose: ent.serviceCode, objectKey, mime: 'image/jpeg', bytes: img.jpeg.byteLength,
    width: img.width, height: img.height, quality: img.quality, consentVersion: PHOTO_CONSENT_VERSION, entitlementId: ent.id, expiresAt: new Date(Date.now() + UPLOAD_LIMITS.keepHours * 3600_000),
  });
  return { id, width: img.width, height: img.height, warnings: img.quality.warnings };
}

const uploadIdsOf = (input: Record<string, unknown>): string[] => {
  const one = (input.photo as { uploadId?: string } | undefined)?.uploadId;
  const many = ((input.photos as { uploadId: string }[] | undefined) ?? []).map((p) => p.uploadId);
  return many.length ? [...new Set(many)] : one ? [one] : [];
};
/** 입력에 적힌 사진이 이 이용권에 올린 것인지 확인한다(남의 사진 ID 를 끼워 넣지 못하게). */
export async function assertUploadsBelong(entitlementId: string, input: Record<string, unknown>): Promise<void> {
  const [ent] = await db().select().from(t.entitlements).where(eq(t.entitlements.id, entitlementId));
  if (!ent || !PHOTO_SERVICES.includes(ent.serviceCode as ServiceCode)) return;
  const ids = uploadIdsOf(input);
  if (ids.length === 0 || ids.length > (MAX_PHOTOS[ent.serviceCode] ?? 1)) throw new OrderError('invalid_state', 'photo required');
  const rows = await db().select({ id: t.uploads.id }).from(t.uploads).where(and(inArray(t.uploads.id, ids), eq(t.uploads.entitlementId, entitlementId), isNull(t.uploads.deletedAt)));
  if (rows.length !== new Set(ids).size) throw new OrderError('invalid_state', 'unknown upload');
}

async function loadPhotos(entitlementId: string, input: Record<string, unknown>) {
  const ids = uploadIdsOf(input);
  const rows = await db().select().from(t.uploads).where(and(inArray(t.uploads.id, ids), eq(t.uploads.entitlementId, entitlementId), isNull(t.uploads.deletedAt)));
  const ordered = ids.map((id) => rows.find((r) => r.id === id)).filter((r) => !!r);
  if (ordered.length !== ids.length) throw new Error('올린 사진을 찾을 수 없습니다(이미 지워졌을 수 있습니다).');
  return Promise.all(ordered.map(async (r) => ({ row: r, bytes: await storage.get(r.objectKey) })));
}

// ───────────── 계산(결정론적) ─────────────
type Pt = [number, number];
export type PalmLine = { id: 'heart' | 'head' | 'life' | 'fate'; marked: boolean; length: number; lengthClass: 'long' | 'medium' | 'short'; shape: 'straight' | 'curved' };
/** 사용자가 표시한 선의 길이와 굽은 정도. 좌표는 0~1 이고, 길이는 사진 가로를 1 로 본 값이다. */
export function palmFacts(lines: Record<string, Pt[] | undefined>, aspect: number): PalmLine[] {
  return (['heart', 'head', 'life', 'fate'] as const).map((id) => {
    const pts = lines[id] ?? [];
    if (pts.length < 2) return { id, marked: false, length: 0, lengthClass: 'short', shape: 'straight' };
    const d = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], (b[1] - a[1]) / aspect);
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += d(pts[i - 1]!, pts[i]!);
    const chord = d(pts[0]!, pts[pts.length - 1]!);
    return { id, marked: true, length: Math.round(length * 1000) / 1000, lengthClass: length >= 0.45 ? 'long' : length >= 0.28 ? 'medium' : 'short', shape: length > 0 && chord / length >= 0.95 ? 'straight' : 'curved' };
  });
}

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
const PALETTES: Record<Season, { wear: [string, string][]; lip: [string, string][]; avoid: [string, string][] }> = {
  spring: { wear: [['Coral', '#F27A5E'], ['Peach', '#F8B48F'], ['Warm ivory', '#F6EAD3'], ['Leaf green', '#8DBA5A'], ['Aqua', '#5CC2B8'], ['Camel', '#C99A5B']], lip: [['Coral pink', '#EE6F68'], ['Apricot', '#F0926A'], ['Warm rose', '#D9606A']], avoid: [['Charcoal', '#3A3F47'], ['Icy lavender', '#CFCBE6']] },
  summer: { wear: [['Rose pink', '#E8A0B4'], ['Lavender', '#B7A6D9'], ['Powder blue', '#A9C4E4'], ['Soft white', '#F3F2F0'], ['Blue grey', '#8A98AB'], ['Mauve', '#B58BA0']], lip: [['Rose', '#D4718A'], ['Berry pink', '#C25A7C'], ['Mauve pink', '#C98592']], avoid: [['Orange', '#EF7F1A'], ['Mustard', '#C9A227']] },
  autumn: { wear: [['Brick', '#A94A32'], ['Mustard', '#C9A227'], ['Olive', '#7B7A3A'], ['Cream', '#F1E3C6'], ['Teal', '#2F6F73'], ['Chocolate', '#5B3A29']], lip: [['Terracotta', '#B8573F'], ['Brick red', '#A2392C'], ['Warm brown', '#9A5B45']], avoid: [['Fuchsia', '#D4317E'], ['Icy blue', '#CFE3F5']] },
  winter: { wear: [['True red', '#C1172C'], ['Royal blue', '#1F3FA6'], ['Pure white', '#FFFFFF'], ['Black', '#16181D'], ['Emerald', '#0F7B5F'], ['Fuchsia', '#D4317E']], lip: [['Cherry red', '#B5122E'], ['Plum', '#7E2452'], ['Cool pink', '#D6457F']], avoid: [['Beige', '#D8C3A0'], ['Orange brown', '#B86B2B']] },
};
const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
/** sRGB → CIELAB(D65) */
export function rgbToLab(r: number, g: number, b: number): { L: number; a: number; b: number } {
  const lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const f = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const [x, y, z] = [f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), f(0.2126 * R + 0.7152 * G + 0.0722 * B), f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883)];
  return { L: 116 * y - 16, a: 500 * (x - y), b: 200 * (y - z) };
}
export type BeautyFacts = { skin: string; hair: string | null; eye: string | null; lab: { L: number; a: number; b: number }; undertone: 'warm' | 'cool'; depth: 'light' | 'deep'; season: Season; palette: (typeof PALETTES)[Season] };
async function sampleColor(img: Buffer, w: number, h: number, pts: Pt[]): Promise<[number, number, number] | null> {
  if (pts.length === 0) return null;
  const acc = [0, 0, 0];
  for (const [x, y] of pts) {
    const size = Math.max(6, Math.round(Math.min(w, h) * 0.02));
    const left = Math.min(Math.max(0, Math.round(x * w - size / 2)), w - size); const top = Math.min(Math.max(0, Math.round(y * h - size / 2)), h - size);
    const st = await sharp(img).extract({ left, top, width: size, height: size }).stats();
    st.channels.slice(0, 3).forEach((c, i) => { acc[i]! += c.mean; });
  }
  return acc.map((v) => v / pts.length) as [number, number, number];
}
/** 찍은 지점의 평균색으로 따뜻함/차가움, 밝기를 나눈다. 기준값은 결과에 함께 싣는다(조명에 따라 달라지는 참고값). */
export async function beautyFacts(img: Buffer, w: number, h: number, lines: { skin: Pt[]; hair?: Pt[]; eye?: Pt[] }): Promise<BeautyFacts> {
  const skin = (await sampleColor(img, w, h, lines.skin))!;
  const hair = await sampleColor(img, w, h, lines.hair ?? []); const eye = await sampleColor(img, w, h, lines.eye ?? []);
  const lab = rgbToLab(...skin);
  const undertone = lab.b - lab.a >= 4 ? 'warm' : 'cool';
  const depth = lab.L >= 62 ? 'light' : 'deep';
  const season: Season = undertone === 'warm' ? (depth === 'light' ? 'spring' : 'autumn') : depth === 'light' ? 'summer' : 'winter';
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return { skin: hex(...skin), hair: hair ? hex(...hair) : null, eye: eye ? hex(...eye) : null, lab: { L: r1(lab.L), a: r1(lab.a), b: r1(lab.b) }, undertone, depth, season, palette: PALETTES[season] };
}

// ───────────── 카드 렌더링(인쇄 화면을 Chromium 으로 찍는다: 글꼴·도장이 화면과 같다) ─────────────
export const CARD_VARIANTS: Record<string, string[]> = {
  kface: ['portrait'], kpalm: ['palm'], kbeauty: ['palette'],
  kphoto: ['fourcut_hanji', 'fourcut_ink', 'frame_seal', 'single_hanji', 'single_ink'],
};
export type CardData = { code: ServiceCode; locale: string; orderNo: string; date: string; input: Record<string, unknown>; photos: { src: string; width: number; height: number }[]; palm?: PalmLine[]; beauty?: BeautyFacts };
/** 카드 인쇄 화면이 쓰는 자료. 사진은 data URL 로 넣는다(저장소 주소를 밖에 내지 않는다). 서명 검증은 화면이 한다. */
export async function cardData(entitlementId: string): Promise<CardData | null> {
  const [row] = await db().select({ ent: t.entitlements, order: t.orders }).from(t.entitlements).innerJoin(t.orders, eq(t.orders.id, t.entitlements.orderId)).where(eq(t.entitlements.id, entitlementId));
  if (!row || !row.ent.input || !PHOTO_SERVICES.includes(row.ent.serviceCode as ServiceCode)) return null;
  const input = row.ent.input;
  const photos = await loadPhotos(entitlementId, input);
  const first = photos[0]!;
  return {
    code: row.ent.serviceCode as ServiceCode, locale: row.order.locale, orderNo: row.order.publicNo, date: (row.order.paidAt ?? row.order.createdAt).toISOString().slice(0, 10), input,
    photos: photos.map((p) => ({ src: `data:image/jpeg;base64,${p.bytes.toString('base64')}`, width: p.row.width, height: p.row.height })),
    palm: row.ent.serviceCode === 'kpalm' ? palmFacts(input.lines as Record<string, Pt[]>, first.row.width / first.row.height) : undefined,
    beauty: row.ent.serviceCode === 'kbeauty' ? await beautyFacts(first.bytes, first.row.width, first.row.height, input.lines as { skin: Pt[] }) : undefined,
  };
}
export const cardSigPayload = (entitlementId: string, variant: string) => `card:${entitlementId}:${variant}`;

async function renderCard(entitlementId: string, locale: string, variant: string): Promise<Buffer> {
  const url = `${env().APP_URL}/${locale}/print/card/${entitlementId}?v=${variant}&sig=${encodeURIComponent(signInternal(cardSigPayload(entitlementId, variant)))}`;
  const ctx = await (await getBrowser()).newContext({ viewport: { width: 1200, height: 1600 }, deviceScaleFactor: 1 });
  try {
    const page = await ctx.newPage();
    const res = await page.goto(url, { waitUntil: 'networkidle', timeout: 45_000 });
    if (!res || !res.ok()) throw new Error(`카드 화면 응답 ${res?.status() ?? '없음'}`);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.waitForSelector('[data-card-ready="1"]', { timeout: 15_000 });
    return await page.locator('[data-card]').screenshot({ type: 'png' });
  } finally { await ctx.close(); }
}

/** 사진 서비스의 계산 단계: 카드 이미지를 만들어 비공개 저장소에 넣고 보고서를 짠다. 다시 실행해도 같은 파일을 덮어쓴다. */
export async function processPhotoService(code: ServiceCode, entitlementId: string, input: Record<string, unknown>, locale: string): Promise<Report> {
  const data = await cardData(entitlementId);
  if (!data) throw new Error('사진 입력이 없습니다.');
  const [row] = await db().select({ retainUntil: t.orders.retainUntil }).from(t.entitlements).innerJoin(t.orders, eq(t.orders.id, t.entitlements.orderId)).where(eq(t.entitlements.id, entitlementId));
  const tr = (k: string, v?: Record<string, string | number>) => translate(locale, `rep.${k}`, v);
  const images: { fileId: string; caption: string }[] = [];
  const chosen = String(input.style ?? '');
  const variants = [...CARD_VARIANTS[code]!].sort((a, b) => Number(b === chosen) - Number(a === chosen)); // 고른 양식을 맨 앞에
  for (const v of variants) {
    const png = await renderCard(entitlementId, locale, v);
    const key = `outputs/${entitlementId}/${v}.png`;
    const put = await storage.put(key, png, 'image/png');
    const [f] = await db().insert(t.fileObjects).values({ kind: 'card_png', bucket: storage.bucket(), objectKey: key, mime: 'image/png', bytes: put.bytes, sha256: put.sha256, expiresAt: row?.retainUntil ?? null })
      .onConflictDoUpdate({ target: [t.fileObjects.bucket, t.fileObjects.objectKey], set: { bytes: put.bytes, sha256: put.sha256, deletedAt: null } }).returning({ id: t.fileObjects.id });
    images.push({ fileId: f!.id, caption: tr(`card.${v}`) });
  }
  const sections: Section[] = [{ kind: 'images', heading: tr(`${code}.hCard`), items: images }];
  let lead = tr(`${code}.lead`);
  if (code === 'kface') {
    sections.push(
      { kind: 'text', heading: tr('kface.hTradition'), body: tr('kface.tradition'), tag: 'tradition', source: tr('kface.source') },
      { kind: 'table', heading: tr('kface.hTerms'), columns: [tr('kface.cTerm'), tr('kface.cMeaning')], rows: ['samjeong', 'ogwan', 'sibigung'].map((k) => [tr(`kface.term.${k}`), tr(`kface.termDesc.${k}`)]) },
      { kind: 'text', heading: tr('kface.hNot'), body: tr('kface.not'), tag: 'note' },
    );
  } else if (code === 'kpalm') {
    const palm = data.palm!;
    sections.push(
      { kind: 'table', heading: tr('kpalm.hLines'), columns: [tr('kpalm.cLine'), tr('kpalm.cMarked'), tr('kpalm.cTradition')],
        rows: palm.map((l) => [tr(`kpalm.line.${l.id}`), l.marked ? `${tr(`kpalm.len.${l.lengthClass}`)}, ${tr(`kpalm.shape.${l.shape}`)} (${l.length.toFixed(2)})` : tr('kpalm.notMarked'), tr(`kpalm.tradition.${l.id}`)]),
        note: tr('kpalm.measureNote') },
      { kind: 'text', heading: tr('kpalm.hTradition'), body: tr('kpalm.traditionBody', { hand: tr(`kpalm.hand.${String(input.hand)}`) }), tag: 'tradition', source: tr('kpalm.source') },
      { kind: 'text', heading: tr('kpalm.hNot'), body: tr('kpalm.not'), tag: 'note' },
    );
  } else if (code === 'kbeauty') {
    const b = data.beauty!;
    lead = tr('kbeauty.leadSeason', { season: tr(`kbeauty.season.${b.season}`) });
    const sw = (list: [string, string][]) => list.map(([name, h]) => ({ name, hex: h }));
    sections.push(
      { kind: 'swatches', heading: tr('kbeauty.hMeasured'), items: [{ name: tr('kbeauty.skin'), hex: b.skin }, ...(b.hair ? [{ name: tr('kbeauty.hair'), hex: b.hair }] : []), ...(b.eye ? [{ name: tr('kbeauty.eye'), hex: b.eye }] : [])],
        note: tr('kbeauty.measuredNote', { L: b.lab.L, a: b.lab.a, b: b.lab.b, undertone: tr(`kbeauty.tone.${b.undertone}`), depth: tr(`kbeauty.depth.${b.depth}`) }) },
      { kind: 'swatches', heading: tr('kbeauty.hWear'), items: sw(b.palette.wear) },
      { kind: 'swatches', heading: tr('kbeauty.hLip'), items: sw(b.palette.lip) },
      { kind: 'swatches', heading: tr('kbeauty.hAvoid'), items: sw(b.palette.avoid), note: tr('kbeauty.avoidNote') },
      { kind: 'list', heading: tr('kbeauty.hShop'), items: ['base', 'lip', 'cheek', 'eye'].map((k) => ({ title: tr(`kbeauty.shop.${k}`), body: tr(`kbeauty.shopBody.${k}.${b.undertone}`) })) },
      { kind: 'text', heading: tr('kbeauty.hHow'), body: tr('kbeauty.how'), tag: 'note' },
    );
  } else {
    sections.push({ kind: 'text', heading: tr('kphoto.hUse'), body: tr('kphoto.use'), tag: 'note' });
  }
  return {
    schemaVersion: 'report/1', service: code, tier: 'standard', locale, title: translate(locale, `services.${code === 'kpalm' ? 'kface' : code}.name`), subject: '', lead, sections,
    disclaimer: tr(`disclaimer.${code}`), generatedBy: { provider: 'local-render', model: 'none', isTestDouble: false },
  };
}

/** 결과가 저장된 뒤: 올린 사진을 저장소에서 지운다(결과 이미지만 남는다). */
export async function purgeUploads(entitlementId: string): Promise<number> {
  const rows = await db().select().from(t.uploads).where(and(eq(t.uploads.entitlementId, entitlementId), isNull(t.uploads.deletedAt)));
  for (const r of rows) {
    await storage.delete(r.objectKey).catch(() => undefined);
    await db().update(t.uploads).set({ deletedAt: new Date() }).where(eq(t.uploads.id, r.id));
  }
  return rows.length;
}
/** 정리 작업: 기한이 지난(결제 뒤 제출하지 않은) 사진을 지운다. */
export async function purgeExpiredUploads(): Promise<number> {
  const rows = await db().select().from(t.uploads).where(isNull(t.uploads.deletedAt));
  let n = 0;
  for (const r of rows.filter((x) => x.expiresAt < new Date())) {
    await storage.delete(r.objectKey).catch(() => undefined);
    await db().update(t.uploads).set({ deletedAt: new Date() }).where(eq(t.uploads.id, r.id));
    n++;
  }
  return n;
}
