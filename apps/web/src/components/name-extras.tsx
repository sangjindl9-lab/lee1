'use client';

import { Download, Volume2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

/** 이름 듣기(기기의 한국어 음성, 외부 호출 없음)와 도장 SVG 저장. */
export function NameExtras({ hangul, sealId }: { hangul: string; sealId: string }) {
  const t = useTranslations('kname');
  const [canSpeak, setCanSpeak] = useState(false);
  useEffect(() => { setCanSpeak(typeof window !== 'undefined' && 'speechSynthesis' in window); }, []);
  const speak = () => {
    const u = new SpeechSynthesisUtterance(hangul);
    u.lang = 'ko-KR'; u.rate = 0.85;
    window.speechSynthesis.cancel(); window.speechSynthesis.speak(u);
  };
  const saveSeal = () => {
    const svg = document.querySelector(`#${sealId} svg`);
    if (!svg) return;
    const copy = svg.cloneNode(true) as SVGElement;
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); copy.setAttribute('width', '600'); copy.setAttribute('height', '600'); copy.removeAttribute('class');
    // 색 변수를 실제 값으로 바꿔 파일만으로 그려지게 한다.
    const text = new XMLSerializer().serializeToString(copy).replaceAll('var(--color-seal)', '#B33A32').replaceAll('var(--color-paper)', '#FCFAF4').replaceAll('var(--font-hanja)', "'Noto Serif KR', serif").replaceAll('var(--font-display)', "'Noto Serif KR', serif");
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' })); a.download = `korea-dna-seal-${hangul}.svg`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const cls = 'inline-flex h-8 items-center gap-1.5 text-[13px] text-fg-2 underline decoration-line-strong underline-offset-4 hover:text-fg';
  return (
    <p className="mt-3 flex flex-wrap gap-x-4">
      {canSpeak && <button type="button" className={cls} onClick={speak}><Volume2 size={15} strokeWidth={1.5} aria-hidden="true" />{t('speak')}</button>}
      <button type="button" className={cls} onClick={saveSeal}><Download size={15} strokeWidth={1.5} aria-hidden="true" />{t('saveSeal')}</button>
    </p>
  );
}
