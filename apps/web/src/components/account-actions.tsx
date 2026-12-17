'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

export function DeleteMyData() {
  const t = useTranslations('account');
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  if (state === 'done') return <p className="text-[15px] leading-6" role="status">{t('deleted')}</p>;
  return (
    <form className="mt-4 max-w-[360px]" onSubmit={async (e) => {
      e.preventDefault();
      if (text !== 'DELETE') return;
      setState('busy');
      const res = await fetch('/api/account', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: text }) }).catch(() => null);
      setState(res?.ok ? 'done' : 'idle');
    }}>
      <label className="label" htmlFor="del-confirm">{t('deleteConfirm')}</label>
      <input id="del-confirm" className="field" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
      <button type="submit" className="btn btn-quiet mt-4 text-seal-deep" disabled={text !== 'DELETE' || state === 'busy'}>{t('delete')}</button>
    </form>
  );
}
