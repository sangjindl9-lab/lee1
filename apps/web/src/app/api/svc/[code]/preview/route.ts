import { consumeFree, previewReport } from '@kdna/core';
import { SERVICE_CODES, SPECS, parseServiceInput, type ServiceCode } from '@kdna/engines/services';
import { isLocale } from '@kdna/i18n/locales';
import { NextResponse } from 'next/server';
import { HttpError, assertSameOrigin, clientIp, fail } from '@/lib/server';

/** 입력 검증 + 무료 미리보기. 결제 전에는 DB 에 유료 데이터를 만들지 않고 언어 모델도 부르지 않는다. */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    assertSameOrigin(req);
    const { code } = await params;
    if (!(SERVICE_CODES as readonly string[]).includes(code) || code === 'kname') throw new HttpError(404, 'not_found');
    const body = (await req.json()) as { input?: unknown; locale?: string };
    const svc = code as ServiceCode;
    // 지원하지 않는 입력(경계 시각, 없는 음력 날짜 등)은 결제 전에 여기서 알려준다.
    parseServiceInput(svc, body.input);
    if (!SPECS[svc].freePreview) return NextResponse.json({ report: null });
    const quota = await consumeFree('svc_preview', await clientIp());
    if (!quota.allowed) return NextResponse.json({ error: 'limit_reached' }, { status: 429 });
    return NextResponse.json({ report: previewReport(svc, body.input, isLocale(String(body.locale)) ? String(body.locale) : 'en') });
  } catch (e) {
    return fail(e);
  }
}
