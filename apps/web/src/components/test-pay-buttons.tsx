'use client';

import { useState } from 'react';

export function TestPayButtons({ orderNo, labels }: { orderNo: string; labels: { approve: string; decline: string; cancel: string } }) {
  const [busy, setBusy] = useState(false);
  async function go(approve: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/mock-pg/authorize', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ orderNo, approve }) });
      const json = await res.json();
      if (json.redirectUrl) window.location.assign(json.redirectUrl);
      else setBusy(false);
    } catch { setBusy(false); }
  }
  return (
    <div className="mt-6 grid gap-3">
      <button type="button" className="btn btn-primary" onClick={() => go(true)} disabled={busy} data-testid="mock-approve">{labels.approve}</button>
      <button type="button" className="btn btn-quiet" onClick={() => go(false)} disabled={busy} data-testid="mock-decline">{labels.decline}</button>
    </div>
  );
}
