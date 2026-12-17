import { Seal } from './seal';

export type ScrollName = { fullHangul: string; fullHanja: string; romanized: string };

/**
 * 족자: 한지 위에 붓글씨 한글 이름, 오른쪽에 한자, 왼쪽 아래에 로마자와 도장.
 * revealKey 가 바뀌면 이름이 위에서 아래로 써지듯 드러난다(모션 감소 설정에서는 바로 보인다).
 */
export function Scroll({ name, label, revealKey, size = 'lg', className = '' }: {
  name: ScrollName; label: string; revealKey?: string; size?: 'lg' | 'md' | 'sm'; className?: string;
}) {
  const dims = { lg: { w: 288, paperH: 468, brush: 108, hanja: 26 }, md: { w: 232, paperH: 372, brush: 84, hanja: 22 }, sm: { w: 168, paperH: 264, brush: 60, hanja: 17 } }[size];
  const chars = [...name.fullHangul];
  const brush = chars.length > 3 ? dims.brush * 0.8 : dims.brush;
  return (
    <figure className={`relative shrink-0 ${className}`} style={{ width: dims.w }} role="img" aria-label={label}>
      {/* 윗축과 끈 */}
      <div className="relative mx-auto h-[14px]" style={{ width: dims.w * 0.42 }} aria-hidden="true">
        <svg viewBox="0 0 100 14" className="absolute inset-0 h-full w-full" preserveAspectRatio="none"><path d="M2 14 L50 1 L98 14" fill="none" stroke="var(--color-gold)" strokeWidth="1" /></svg>
      </div>
      <div className="relative -mx-2 h-2 rounded-[4px] bg-ink-deep" aria-hidden="true">
        <span className="absolute -left-1 top-0 h-2 w-2 rounded-[2px] bg-gold" /><span className="absolute -right-1 top-0 h-2 w-2 rounded-[2px] bg-gold" />
      </div>
      {/* 비단 장황 */}
      <div className="bg-ink-3 px-4 pb-8 pt-6" style={{ boxShadow: 'inset 0 0 0 1px rgb(183 154 98 / 0.35)' }}>
        <div className="relative bg-paper" style={{ height: dims.paperH, boxShadow: 'inset 0 0 0 1px rgb(16 24 39 / 0.08)' }}>
          <div key={revealKey} className={revealKey ? 'ink-reveal absolute inset-0' : 'absolute inset-0'}>
            {/* 한자: 오른쪽 위 작은 줄 */}
            <p className="vertical absolute right-4 top-6 text-fg-2" style={{ fontFamily: 'var(--font-hanja)', fontSize: dims.hanja, lineHeight: 1.1, letterSpacing: '0.18em', fontWeight: 500 }} lang="ko-Hani">
              {name.fullHanja}
            </p>
            {/* 붓글씨 한글: 가운데 큰 줄 */}
            <div className="absolute inset-0 flex items-center justify-center">
              <p className="vertical whitespace-nowrap text-ink" style={{ fontFamily: 'var(--font-brush)', fontSize: brush, lineHeight: 1.02 }} lang="ko">
                {name.fullHangul}
              </p>
            </div>
            {/* 로마자: 왼쪽 가장자리 */}
            <p className="vertical-latin absolute bottom-6 left-4 text-fg-3" style={{ fontSize: size === 'sm' ? 10 : 12, letterSpacing: '0.08em', transform: 'rotate(180deg)' }} lang="en">
              {name.romanized}
            </p>
          </div>
          <div key={`seal-${revealKey}`} className={`absolute bottom-5 right-4 ${revealKey ? 'stamp-in' : ''}`} style={{ transform: 'rotate(-4deg)' }}>
            <Seal name={name.fullHangul} size={size === 'sm' ? 40 : size === 'md' ? 54 : 64} />
          </div>
        </div>
      </div>
      {/* 아랫축 */}
      <div className="relative -mx-3 h-3 rounded-[5px] bg-ink-deep" aria-hidden="true">
        <span className="absolute -left-1.5 top-0 h-3 w-3 rounded-[3px] bg-gold" /><span className="absolute -right-1.5 top-0 h-3 w-3 rounded-[3px] bg-gold" />
      </div>
    </figure>
  );
}
