import { UPLOAD_LIMITS, UploadError, saveUpload } from '@kdna/core';
import { NextResponse } from 'next/server';
import { HttpError, assertSameOrigin, fail, readSession } from '@/lib/server';

export const runtime = 'nodejs';

/** 사진 올리기: 결제한 본인의 대기 항목에만, 동의한 경우에만. 파일은 서버에서 다시 인코딩해 메타데이터를 지운 뒤 비공개 저장소에 둔다. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const session = await readSession();
    if (!session) throw new HttpError(401, 'unauthenticated');
    if (Number(req.headers.get('content-length') ?? 0) > UPLOAD_LIMITS.maxBytes + 64 * 1024) throw new HttpError(413, 'too_large');
    const form = await req.formData();
    const file = form.get('file');
    const entitlementId = String(form.get('entitlementId') ?? '');
    if (!(file instanceof File) || !/^[0-9a-f-]{36}$/i.test(entitlementId)) throw new HttpError(400, 'invalid');
    if (file.size > UPLOAD_LIMITS.maxBytes) throw new HttpError(413, 'too_large');
    const out = await saveUpload(session, entitlementId, Buffer.from(await file.arrayBuffer()), form.get('consent') === 'yes');
    return NextResponse.json(out, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    if (e instanceof UploadError) return NextResponse.json({ error: e.code }, { status: e.code === 'too_large' ? 413 : 422 });
    return fail(e);
  }
}
