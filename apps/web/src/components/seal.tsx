import { sealLayout } from '@kdna/engines/kname';

/** 이름 도장(음각): 붉은 바탕에 종이색 글자. 위→아래, 오른쪽→왼쪽으로 읽는다. */
export function Seal({ name, size = 72, className = '', title }: { name: string; size?: number; className?: string; title?: string }) {
  const layout = sealLayout(name);
  const tall = layout.cols === 1;
  const w = tall ? 62 : 100;
  const cellW = (w - 16) / layout.cols;
  const cellH = 84 / layout.rows;
  const fontSize = tall ? 36 : 35;
  const id = `seal-rough-${[...name].map((c) => c.codePointAt(0)!.toString(36)).join('')}`;
  return (
    <svg viewBox={`0 0 ${w} 100`} width={(size * w) / 100} height={size} className={className} role="img" aria-label={title ?? name}>
      <defs>
        {/* 인주가 종이에 눌린 듯 가장자리를 조금 거칠게 */}
        <filter id={id} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" />
        </filter>
      </defs>
      <g filter={`url(#${id})`}>
        <rect x="2" y="2" width={w - 4} height="96" rx="7" fill="var(--color-seal)" />
        <rect x="6.5" y="6.5" width={w - 13} height="87" rx="4" fill="none" stroke="var(--color-paper)" strokeWidth="1.4" opacity="0.9" />
        {layout.cells.map((c) => (
          <text
            key={`${c.col}-${c.row}`}
            x={8 + cellW * c.col + cellW / 2}
            y={8 + cellH * c.row + cellH / 2}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={fontSize}
            fontWeight={700}
            fill="var(--color-paper)"
            style={{ fontFamily: 'var(--font-hanja)' }}
          >
            {c.ch}
          </text>
        ))}
      </g>
    </svg>
  );
}

/** 브랜드 표식: 도장 안에 "한"(韓). 로고로만 쓴다. */
export function SealMark({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 28 28" width={size} height={size} aria-hidden="true">
      <rect x="1" y="1" width="26" height="26" rx="5" fill="var(--color-seal)" />
      <text x="14" y="14.5" textAnchor="middle" dominantBaseline="central" fontSize="17" fontWeight={700} fill="var(--color-paper)" style={{ fontFamily: 'var(--font-hanja)' }}>韓</text>
    </svg>
  );
}
