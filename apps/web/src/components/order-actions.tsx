'use client';

import { Copy } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from '@/i18n/navigation';

/** 궁합: 상대에게 보낼 초대 링크를 만든다. 링크는 이 화면에만 보이고 메일로 대신 보내지 않는다(보낼지는 본인이 정한다). */
export function LoveInvite({ entitlementId }: { entitlementId: string }) {
  const t = useTranslations('svc.common');
  const locale = useLocale();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const make = async () => {
    setBusy(true);
    const res = await fetch(`/api/entitlements/${entitlementId}/invite`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ locale }) }).catch(() => null);
    if (res?.ok) setUrl(((await res.json()) as { url: string }).url);
    setBusy(false);
  };
  return (
    <div className="max-w-[600px]">
      <p className="text-[15px] leading-6 text-fg-2">{t('inviteBody')}</p>
      {url ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input readOnly value={url} aria-label={t('inviteTitle')} className="field min-w-0 flex-1 text-[14px]" onFocus={(e) => e.currentTarget.select()} data-testid="invite-url" />
          <button type="button" className="btn btn-quiet" onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); } catch { /* 직접 복사 */ } }}>
            <Copy size={18} strokeWidth={1.5} aria-hidden="true" />{copied ? t('inviteCopied') : t('inviteCopy')}
          </button>
        </div>
      ) : (
        <button type="button" className="btn btn-primary mt-4" disabled={busy} onClick={make}>{t('inviteTitle')}</button>
      )}
    </div>
  );
}

/** 환불 요청: 접수만 한다. 확정은 결제사 응답 뒤에 이메일로 알린다. */
export function RefundRequest({ orderNo }: { orderNo: string }) {
  const t = useTranslations('order');
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  if (state === 'sent') return <p className="text-[14px] leading-5 text-fg-2" role="status">{t('refundSent')}</p>;
  if (!open) return <button type="button" className="text-[14px] leading-5 text-fg-2 underline decoration-line-strong underline-offset-4 hover:text-fg" onClick={() => setOpen(true)}>{t('refundTitle')}</button>;
  return (
    <form className="max-w-[600px]" onSubmit={async (e) => {
      e.preventDefault();
      if (reason.trim().length < 5) return;
      setState('busy');
      const res = await fetch(`/api/orders/${encodeURIComponent(orderNo)}/refund`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason, locale }) }).catch(() => null);
      setState(res?.ok ? 'sent' : 'idle');
      if (res?.ok) router.refresh();
    }}>
      <p className="text-[15px] leading-6 text-fg-2">{t('refundBody')}</p>
      <label className="label mt-4" htmlFor="refund-reason">{t('refundReason')}</label>
      <textarea id="refund-reason" className="field min-h-[96px]" maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
      <button type="submit" className="btn btn-quiet mt-4" disabled={state === 'busy' || reason.trim().length < 5}>{t('refundSend')}</button>
    </form>
  );
}
