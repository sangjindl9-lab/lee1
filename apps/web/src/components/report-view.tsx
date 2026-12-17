import type { Report, Section } from '@kdna/core';

export type ReportLabels = { tradition: string; fact: string; fiction: string; note: string; source: string; save?: string };

/** 서비스 결과 보고서. 화면과 PDF 가 같은 구성을 쓴다(compact = 인쇄용 치수). */
export function ReportView({ report, labels, compact = false, imageSrc }: { report: Pick<Report, 'sections'>; labels: ReportLabels; compact?: boolean; imageSrc?: Record<string, string> }) {
  const h = compact ? 'text-[13pt] leading-snug' : 'text-[22px] leading-7';
  const gap = compact ? 'mt-[8mm]' : 'mt-12';
  return (
    <div>
      {report.sections.map((s, i) => (
        <section key={i} className={`${i ? gap : ''} ${compact ? 'print-keep' : ''}`}>
          <h3 className={`font-[family-name:var(--font-display)] ${h}`}>{s.heading}</h3>
          <div className={compact ? 'mt-2' : 'mt-4'}><Body s={s} labels={labels} compact={compact} imageSrc={imageSrc} /></div>
        </section>
      ))}
    </div>
  );
}

function Body({ s, labels, compact, imageSrc }: { s: Section; labels: ReportLabels; compact: boolean; imageSrc?: Record<string, string> }) {
  const small = compact ? 'text-[8.5pt] leading-snug' : 'text-[13px] leading-5';
  const body = compact ? '' : 'text-[15px] leading-6';
  switch (s.kind) {
    case 'text':
      return (
        <div className="max-w-[640px]">
          {s.tag && s.tag !== 'note' && <p className={`${small} mb-1 font-medium ${s.tag === 'fiction' ? 'text-seal-deep' : 'text-jade'}`}>{labels[s.tag]}</p>}
          <p className={`${body} ${s.tag === 'note' ? 'text-fg-2' : ''} whitespace-pre-line`}>{s.body}</p>
          {s.source && <p className={`${small} mt-2 text-fg-3`}>{labels.source}: {s.source}</p>}
        </div>
      );
    case 'pillars':
      return (
        <div>
          <div className={`grid grid-cols-4 border border-line bg-paper ${compact ? '' : 'max-w-[560px] rounded-[14px]'} overflow-hidden`}>
            {s.items.map((p, i) => (
              <div key={i} className={`flex flex-col items-center px-2 text-center ${compact ? 'py-3' : 'py-5'} ${i ? 'border-s border-line' : ''}`}>
                <span className={`${small} text-fg-3`}>{p.label}</span>
                <span className={`${compact ? 'text-[26pt]' : 'text-[44px]'} mt-2 leading-[1.15]`} style={{ fontFamily: 'var(--font-hanja)', writingMode: 'vertical-rl', textOrientation: 'upright' }} lang="ko-Hani">{p.han}</span>
                <span className={`${compact ? 'text-[10pt]' : 'text-[16px]'} mt-2 font-medium`} lang="ko">{p.read}</span>
                <span className={`${small} mt-1 text-fg-2`}>{p.element}</span>
                <span className={`${small} mt-1 ${p.god === '—' ? 'text-fg-3' : 'text-seal-deep'}`}>{p.god}</span>
              </div>
            ))}
          </div>
          {s.note && <p className={`${small} mt-3 max-w-[560px] text-fg-2`}>{s.note}</p>}
        </div>
      );
    case 'bars':
      // 값이 하나뿐이면(예: 조화 점수) 숫자 자체를 크게 보여준다.
      if (s.items.length === 1) {
        const b = s.items[0]!;
        return (
          <div className="max-w-[560px]">
            <p className="flex items-baseline gap-3 font-[family-name:var(--font-display)]">
              <span className={`tnum ${compact ? 'text-[40pt]' : 'text-[88px]'} leading-none tracking-[-0.02em]`}>{b.value}</span>
              <span className={`tnum ${compact ? 'text-[12pt]' : 'text-[22px]'} text-fg-3`}>/ {b.max}</span>
            </p>
            <span className={`mt-4 block ${compact ? 'h-[1.5mm]' : 'h-1.5'} overflow-hidden rounded-[2px] bg-raised`}><span className="block h-full bg-seal" style={{ width: `${Math.round((b.value / Math.max(b.max, 1)) * 100)}%` }} /></span>
            {s.note && <p className={`${small} mt-3 text-fg-2`}>{s.note}</p>}
          </div>
        );
      }
      return (
        <div className="max-w-[560px]">
          <ul className="grid gap-2">
            {s.items.map((b, i) => (
              <li key={i} className={`grid grid-cols-[minmax(88px,auto)_1fr_auto] items-center gap-3 ${compact ? 'text-[9.5pt]' : 'text-[14px]'}`}>
                <span>{b.label}</span>
                <span className={`block ${compact ? 'h-[3mm]' : 'h-3'} overflow-hidden rounded-[3px] bg-raised`}><span className="block h-full bg-ink" style={{ width: `${Math.round((b.value / Math.max(b.max, 1)) * 100)}%` }} /></span>
                <span className="tnum w-8 text-end">{b.value}</span>
              </li>
            ))}
          </ul>
          {s.note && <p className={`${small} mt-3 text-fg-2`}>{s.note}</p>}
        </div>
      );
    case 'table':
      return (
        <div className={compact ? '' : s.columns.length <= 2 ? 'max-w-[640px]' : 'max-w-[920px]'}>
          <div className="overflow-x-auto">
            <table className={`w-full ${compact ? 'text-[9pt]' : 'min-w-[480px] text-[14px]'} text-start`}>
              <thead><tr>{s.columns.map((c) => <th key={c} scope="col" className={`border-b border-line-strong ${compact ? 'py-1' : 'py-2'} pe-4 text-start font-normal text-fg-3`}>{c}</th>)}</tr></thead>
              <tbody>{s.rows.map((r, i) => <tr key={i} className="align-top">{r.map((c, j) => <td key={j} className={`border-b border-line ${compact ? 'py-1' : 'py-2'} pe-4 ${j === 0 ? 'font-medium' : 'text-fg-2'}`}>{c}</td>)}</tr>)}</tbody>
            </table>
          </div>
          {s.note && <p className={`${small} mt-3 max-w-[640px] text-fg-2`}>{s.note}</p>}
        </div>
      );
    case 'list':
      return (
        <ul className="max-w-[640px] border-t border-line">
          {s.items.map((it, i) => (
            <li key={i} className={`border-b border-line ${compact ? 'py-2' : 'py-4'}`}>
              <p className={`font-medium ${body}`}>{it.href && !compact ? <a href={it.href} target="_blank" rel="noopener noreferrer" className="underline decoration-line-strong underline-offset-4 hover:decoration-fg">{it.title}</a> : it.title}</p>
              <p className={`${body} mt-1 text-fg-2`}>{it.body}</p>
              {it.meta && <p className={`${small} mt-1 text-fg-3`}>{it.meta}</p>}
            </li>
          ))}
        </ul>
      );
    case 'swatches':
      return (
        <div>
          <ul className="flex flex-wrap gap-4">
            {s.items.map((c, i) => (
              <li key={i} className={`flex items-center gap-3 ${compact ? 'text-[9.5pt]' : 'text-[14px]'}`}>
                <span className={`${compact ? 'h-[9mm] w-[9mm]' : 'h-10 w-10'} shrink-0 rounded-[8px] border border-line`} style={{ background: c.hex }} />
                <span>{c.name}<span className="tnum block text-fg-3">{c.hex.toUpperCase()}</span></span>
              </li>
            ))}
          </ul>
          {s.note && <p className={`${small} mt-3 text-fg-2`}>{s.note}</p>}
        </div>
      );
    case 'images':
      return (
        <ul className="flex flex-wrap gap-6">
          {s.items.map((im) => (
            <li key={im.fileId}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageSrc?.[im.fileId] ?? `/api/files/${im.fileId}?inline=1`} alt={im.caption} className={`${compact ? (s.items.length > 1 ? 'max-h-[92mm]' : 'max-h-[150mm]') : 'max-h-[560px]'} rounded-[6px] border border-line`} />
              <p className={`${small} mt-2 flex items-center justify-between gap-4 text-fg-3`}>
                <span>{im.caption}</span>
                {!compact && labels.save && <a href={`/api/files/${im.fileId}`} className="text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg">{labels.save}</a>}
              </p>
            </li>
          ))}
        </ul>
      );
  }
}
