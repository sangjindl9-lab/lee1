'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from '@/i18n/navigation';

/** 꿈 일기 쓰기. 상징은 직접 고르거나, 적은 글에서 사전 대조로 찾는다. */
export function DreamEntryForm({ symbols, today }: { symbols: { id: string; label: string }[]; today: string }) {
  const t = useTranslations('dreams');
  const router = useRouter();
  const [date, setDate] = useState(today);
  const [body, setBody] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle');
  return (
    <form className="max-w-[600px]" onSubmit={async (e) => {
      e.preventDefault();
      if (body.trim().length < 3 || state === 'busy') return;
      setState('busy');
      const res = await fetch('/api/dreams', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dreamDate: date, body, symbols: picked }) }).catch(() => null);
      if (res?.ok) { setBody(''); setPicked([]); setState('saved'); router.refresh(); } else setState('idle');
    }}>
      <div className="grid gap-6">
        <div className="sm:max-w-[240px]"><label className="label" htmlFor="dream-date">{t('date')}</label><input id="dream-date" type="date" className="field" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></div>
        <div><label className="label" htmlFor="dream-body">{t('text')}</label><textarea id="dream-body" className="field min-h-[140px]" maxLength={4000} value={body} onChange={(e) => { setBody(e.target.value); setState('idle'); }} /></div>
        <fieldset>
          <legend className="label">{t('symbols')}</legend>
          <div className="flex flex-wrap gap-2">
            {symbols.map((s) => { const on = picked.includes(s.id); return <button key={s.id} type="button" className="chip" aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== s.id) : [...picked, s.id].slice(0, 8))}>{s.label}</button>; })}
          </div>
        </fieldset>
      </div>
      <div className="mt-6 flex items-center gap-4">
        <button type="submit" className="btn btn-primary" disabled={state === 'busy' || body.trim().length < 3}>{t('save')}</button>
        {state === 'saved' && <span className="text-[14px] text-jade" role="status">{t('saved')}</span>}
      </div>
    </form>
  );
}

export function DeleteDream({ id }: { id: string }) {
  const t = useTranslations('dreams');
  const router = useRouter();
  const locale = useLocale();
  return (
    <button type="button" lang={locale} className="text-[13px] leading-5 text-fg-3 underline decoration-line-strong underline-offset-4 hover:text-fg" onClick={async () => {
      const res = await fetch(`/api/dreams?id=${id}`, { method: 'DELETE' }).catch(() => null);
      if (res?.ok) router.refresh();
    }}>{t('delete')}</button>
  );
}
