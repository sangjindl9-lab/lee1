import { CARD_VARIANTS, cardData, cardSigPayload, verifyInternal, type CardData } from '@kdna/core';
import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Seal, SealMark } from '@/components/seal';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false } };

const INK = '#101827'; const HANJI = '#F7F3EA'; const PAPER = '#FCFAF4'; const GOLD = '#B79A62';
const LINE_COLOR: Record<string, string> = { heart: '#B33A32', head: '#39766A', life: '#101827', fate: '#B79A62' };
const LINE_KO: Record<string, string> = { heart: '감정선', head: '지능선', life: '생명선', fate: '운명선' };
const SEASON_KO: Record<string, string> = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' };
const brush = { fontFamily: 'var(--font-brush)' } as const;

/** 결과 이미지(카드) 인쇄 화면. 워커가 단기 서명을 붙여 열 때만 응답하고, Chromium 이 [data-card] 를 찍어 PNG 로 저장한다. */
export default async function PrintCard({ params, searchParams }: { params: Promise<{ locale: string; entitlementId: string }>; searchParams: Promise<{ v?: string; sig?: string }> }) {
  const { locale, entitlementId } = await params;
  const { v = '', sig } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(entitlementId) || !verifyInternal(cardSigPayload(entitlementId, v), sig)) notFound();
  setRequestLocale(locale);
  const d = await cardData(entitlementId);
  if (!d || !CARD_VARIANTS[d.code]?.includes(v)) notFound();
  return (
    <main data-card-ready="1" style={{ background: '#fff', padding: 0 }}>
      <style dangerouslySetInnerHTML={{ __html: 'html,body{background:#fff;margin:0}' }} />
      {v === 'portrait' && <Portrait d={d} />}
      {v === 'palm' && <Palm d={d} />}
      {v === 'palette' && <Palette d={d} />}
      {(v === 'fourcut_hanji' || v === 'fourcut_ink') && <FourCut d={d} dark={v === 'fourcut_ink'} />}
      {(v === 'frame_seal' || v === 'single_hanji' || v === 'single_ink') && <Single d={d} variant={v} />}
    </main>
  );
}

function Mark({ dark = false, date }: { dark?: boolean; date: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: dark ? HANJI : INK }}>
      <SealMark size={24} /><span style={{ fontSize: 17, fontWeight: 600, letterSpacing: '0.08em' }}>KOREA DNA</span>
      <span style={{ fontSize: 15, opacity: 0.6, fontVariantNumeric: 'tabular-nums' }}>{date}</span>
    </div>
  );
}
const cover = (src: string, w: number, h: number, style: React.CSSProperties = {}) => (
  // eslint-disable-next-line @next/next/no-img-element
  <img src={src} alt="" width={w} height={h} style={{ width: w, height: h, objectFit: 'cover', display: 'block', ...style }} />
);

/** K-FACE: 족자 초상. 사진을 담을 뿐 얼굴에서 아무것도 읽지 않는다. */
function Portrait({ d }: { d: CardData }) {
  return (
    <div data-card style={{ width: 1080, height: 1440, background: HANJI, position: 'relative', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 150, top: 0, width: 780, height: 54, background: INK }} />
      <div style={{ position: 'absolute', left: 126, top: 54, width: 828, height: 1180, background: PAPER, boxShadow: `inset 0 0 0 1px ${GOLD}` }}>
        <div style={{ position: 'absolute', left: 54, top: 60, boxShadow: `0 0 0 1px ${GOLD}, 0 0 0 10px ${PAPER}, 0 0 0 11px rgba(183,154,98,.5)` }}>{cover(d.photos[0]!.src, 720, 900)}</div>
        <div style={{ position: 'absolute', left: 54, right: 54, bottom: 56, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <span lang="ko" style={{ ...brush, fontSize: 132, lineHeight: 0.9, color: INK }}>초상</span>
          <Seal name="초상" size={112} className="-rotate-3" />
        </div>
      </div>
      <div style={{ position: 'absolute', left: 102, top: 1234, width: 876, height: 30, background: INK, borderRadius: 4 }} />
      <div style={{ position: 'absolute', left: 126, bottom: 70 }}><Mark date={d.date} /></div>
    </div>
  );
}

/** K-PALM: 사용자가 직접 따라 그린 선을 사진 위에 올린다. */
function Palm({ d }: { d: CardData }) {
  const lines = d.input.lines as Record<string, [number, number][]>;
  const p = d.photos[0]!;
  const scale = Math.min(936 / p.width, 1010 / p.height);
  const w = Math.round(p.width * scale); const h = Math.round(p.height * scale);
  return (
    <div data-card style={{ width: 1080, height: 1440, background: HANJI, position: 'relative', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 72, top: 64, right: 72, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <span lang="ko" style={{ ...brush, fontSize: 112, lineHeight: 0.9, color: INK }}>손금</span>
        <Mark date={d.date} />
      </div>
      <div style={{ position: 'absolute', left: (1080 - w) / 2, top: 200 + (1010 - h) / 2, width: w, height: h, boxShadow: `0 0 0 1px ${GOLD}` }}>
        {cover(p.src, w, h)}
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
          {Object.entries(lines).filter(([, pts]) => pts.length > 1).map(([id, pts]) => (
            <g key={id}>
              <polyline points={pts.map(([x, y]) => `${x * 1000},${y * 1000}`).join(' ')} fill="none" stroke={PAPER} strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" opacity="0.85" />
              <polyline points={pts.map(([x, y]) => `${x * 1000},${y * 1000}`).join(' ')} fill="none" stroke={LINE_COLOR[id]} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </g>
          ))}
        </svg>
      </div>
      <div style={{ position: 'absolute', left: 72, right: 72, bottom: 64, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 34 }}>
          {(d.palm ?? []).filter((l) => l.marked).map((l) => (
            <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 24, color: INK }}>
              <span style={{ width: 34, height: 6, borderRadius: 3, background: LINE_COLOR[l.id] }} /><span lang="ko">{LINE_KO[l.id]}</span>
              <span style={{ fontSize: 20, opacity: 0.6, fontVariantNumeric: 'tabular-nums' }}>{l.length.toFixed(2)}</span>
            </div>
          ))}
        </div>
        <Seal name="손금" size={96} className="-rotate-3" />
      </div>
    </div>
  );
}

/** K-BEAUTY: 사진과 계절 팔레트. */
function Palette({ d }: { d: CardData }) {
  const b = d.beauty!;
  return (
    <div data-card style={{ width: 1080, height: 1440, background: HANJI, position: 'relative', overflow: 'hidden' }}>
      {cover(d.photos[0]!.src, 1080, 760)}
      <div style={{ position: 'absolute', left: 72, top: 690, width: 140, height: 140, borderRadius: 70, background: b.skin, boxShadow: `0 0 0 8px ${HANJI}` }} />
      <div style={{ position: 'absolute', left: 72, right: 72, top: 850, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div>
          <span lang="ko" style={{ ...brush, fontSize: 150, lineHeight: 0.85, color: INK }}>{SEASON_KO[b.season]}</span>
          <p style={{ margin: '14px 0 0', fontSize: 22, color: '#46505F', fontVariantNumeric: 'tabular-nums' }}>L {b.lab.L}, a {b.lab.a}, b {b.lab.b}, {b.skin}</p>
        </div>
        <Seal name="색" size={104} className="-rotate-3" />
      </div>
      <div style={{ position: 'absolute', left: 72, right: 72, top: 1090, display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 12 }}>
        {b.palette.wear.map(([name, hex]) => (
          <div key={hex}>
            <div style={{ height: 150, background: hex, borderRadius: 10, boxShadow: 'inset 0 0 0 1px rgba(16,24,39,.12)' }} />
            <p style={{ margin: '10px 0 0', fontSize: 18, color: INK }}>{name}</p>
            <p style={{ margin: 0, fontSize: 15, color: '#626A77', fontVariantNumeric: 'tabular-nums' }}>{hex}</p>
          </div>
        ))}
      </div>
      <div style={{ position: 'absolute', left: 72, bottom: 54 }}><Mark date={d.date} /></div>
    </div>
  );
}

const captionOf = (d: CardData) => String(d.input.caption ?? '').trim() || 'KOREA DNA';

/** K-PHOTO: 네 컷. 사진이 네 장보다 적으면 돌아가며 채운다. */
function FourCut({ d, dark }: { d: CardData; dark: boolean }) {
  const shots = Array.from({ length: 4 }, (_, i) => d.photos[i % d.photos.length]!);
  const fg = dark ? HANJI : INK;
  return (
    <div data-card style={{ width: 720, height: 2160, background: dark ? INK : HANJI, position: 'relative', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', inset: 18, boxShadow: `inset 0 0 0 1px ${dark ? 'rgba(183,154,98,.7)' : GOLD}` }} />
      <div style={{ position: 'absolute', left: 48, top: 48, display: 'grid', gap: 24 }}>
        {shots.map((s, i) => <div key={i} style={{ boxShadow: `0 0 0 1px ${dark ? 'rgba(247,243,234,.25)' : 'rgba(16,24,39,.14)'}` }}>{cover(s.src, 624, 444)}</div>)}
      </div>
      <div style={{ position: 'absolute', left: 48, right: 48, bottom: 52, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div style={{ minWidth: 0 }}>
          <p style={{ ...brush, margin: 0, fontSize: 76, lineHeight: 1, color: fg, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 480 }}>{captionOf(d)}</p>
          <div style={{ marginTop: 18 }}><Mark dark={dark} date={d.date} /></div>
        </div>
        <Seal name="기념" size={104} className="-rotate-3" />
      </div>
    </div>
  );
}

function Single({ d, variant }: { d: CardData; variant: string }) {
  const dark = variant === 'single_ink';
  const frame = variant === 'frame_seal';
  const photo = d.photos[frame ? 0 : Math.min(1, d.photos.length - 1)]!;
  const fg = dark ? HANJI : INK;
  const W = 1080; const H = frame ? 1350 : 1080;
  return (
    <div data-card style={{ width: W, height: H, background: dark ? INK : HANJI, position: 'relative', overflow: 'hidden' }}>
      {frame && <div style={{ position: 'absolute', inset: 30, boxShadow: `inset 0 0 0 1px ${GOLD}, inset 0 0 0 9px ${HANJI}, inset 0 0 0 10px rgba(183,154,98,.5)` }} />}
      <div style={{ position: 'absolute', left: frame ? 120 : 60, top: frame ? 120 : 60, boxShadow: `0 0 0 1px ${dark ? 'rgba(247,243,234,.25)' : 'rgba(16,24,39,.14)'}` }}>{cover(photo.src, frame ? 840 : 960, frame ? 900 : 780)}</div>
      <div style={{ position: 'absolute', left: frame ? 120 : 60, right: frame ? 120 : 60, bottom: frame ? 96 : 52, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div style={{ minWidth: 0 }}>
          <p style={{ ...brush, margin: 0, fontSize: frame ? 104 : 84, lineHeight: 1, color: fg, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 640 }}>{captionOf(d)}</p>
          <div style={{ marginTop: 16 }}><Mark dark={dark} date={d.date} /></div>
        </div>
        <Seal name="기념" size={frame ? 132 : 104} className="-rotate-3" />
      </div>
    </div>
  );
}
