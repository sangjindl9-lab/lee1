'use client';

import { Check, LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from '@/i18n/navigation';

type Step = { name: string; state: string };

/** 결제 확인·생성 진행을 실제 단계로 보여준다. 2초마다 상태를 묻고, 국면이 바뀌면 화면을 새로 그린다. */
export function OrderLive({ orderNo, initialPhase, initialSteps, initialDelayed, initialSig = '', generic = false, quiet = false }: { orderNo: string; initialPhase: string; initialSteps: Step[]; initialDelayed: boolean; initialSig?: string; generic?: boolean; quiet?: boolean }) {
  const t = useTranslations('order');
  const router = useRouter();
  const [steps, setSteps] = useState(initialSteps);
  const [delayed, setDelayed] = useState(initialDelayed);
  const phase = useRef(initialPhase);
  const sig = useRef(initialSig);
  useEffect(() => {
    let stop = false;
    let wait = 2000;
    const tick = async () => {
      if (stop) return;
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(orderNo)}/status`, { cache: 'no-store' });
        if (res.ok) {
          const json = (await res.json()) as { phase: string; steps: Step[]; delayed: boolean; sig: string };
          setSteps(json.steps); setDelayed(json.delayed);
          if (json.phase !== phase.current || json.sig !== sig.current) { phase.current = json.phase; sig.current = json.sig; router.refresh(); }
          if (quiet) wait = 5000;
          else wait = 2000;
        }
      } catch { wait = Math.min(wait * 2, 15000); } // 느린 연결·오프라인: 간격을 늘려 다시 시도
      if (!stop) setTimeout(tick, wait);
    };
    const id = setTimeout(tick, 1200);
    return () => { stop = true; clearTimeout(id); };
  }, [orderNo, router]);

  if (quiet) return null;
  if (initialPhase === 'verifying') {
    return (
      <div className="flex items-start gap-4" role="status">
        <LoaderCircle size={20} strokeWidth={1.5} className="mt-1 shrink-0 animate-spin text-fg-2" aria-hidden="true" />
        <p className="text-[15px] leading-6 text-fg-2">{t('verifyingBody')}</p>
      </div>
    );
  }
  return (
    <div role="status" aria-live="polite">
      <ol className="border-t border-line">
        {steps.map((s) => (
          <li key={s.name} className={`flex min-h-[44px] items-center gap-3 border-b border-line py-2 text-[15px] ${s.state === 'pending' ? 'text-fg-3' : 'text-fg'}`} data-step={s.name} data-state={s.state}>
            <span className="flex h-5 w-5 shrink-0 items-center justify-center">
              {s.state === 'done' ? <Check size={18} strokeWidth={1.5} className="text-jade" aria-hidden="true" />
                : s.state === 'running' ? <LoaderCircle size={18} strokeWidth={1.5} className="animate-spin text-fg-2" aria-hidden="true" />
                : <span className="h-1.5 w-1.5 rounded-full bg-line-strong" aria-hidden="true" />}
            </span>
            {t(`${generic ? 'gstep' : 'step'}_${s.name}`)}
          </li>
        ))}
      </ol>
      {delayed && <p className="mt-4 text-[14px] leading-5 text-fg-2">{t('delayed')}</p>}
    </div>
  );
}

export function ResendButton({ orderNo, itemId }: { orderNo: string; itemId?: string }) {
  const t = useTranslations('order');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  return (
    <button type="button" className="btn btn-quiet" disabled={state !== 'idle'} onClick={async () => {
      setState('busy');
      const res = await fetch(`/api/orders/${encodeURIComponent(orderNo)}/resend${itemId ? `?item=${itemId}` : ''}`, { method: 'POST' }).catch(() => null);
      setState(res?.ok ? 'sent' : 'idle');
    }}>{state === 'sent' ? t('resent') : t('resend')}</button>
  );
}
