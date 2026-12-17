import { ACTIVE_ORDER_STATUSES, getOrderForSession, storage } from '@kdna/core';
import { and, db, eq, isNull, t } from '@kdna/db';
import { NextResponse } from 'next/server';
import { HttpError, fail, readSession } from '@/lib/server';

/** 파일 내려받기. 저장소 주소를 노출하지 않고, 주문의 주인인지 확인한 뒤 서버가 전달한다. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'not_found');
    const [row] = await db().select({ file: t.fileObjects, orderId: t.entitlements.orderId, entStatus: t.entitlements.status, resultDeleted: t.results.deletedAt })
      .from(t.fileObjects)
      .innerJoin(t.results, eq(t.results.id, t.fileObjects.resultId))
      .innerJoin(t.entitlements, eq(t.entitlements.id, t.results.entitlementId))
      .where(and(eq(t.fileObjects.id, id), isNull(t.fileObjects.deletedAt)));
    if (!row || row.resultDeleted || row.entStatus === 'REVOKED') throw new HttpError(404, 'not_found');
    if (row.file.expiresAt && row.file.expiresAt < new Date()) throw new HttpError(404, 'not_found');
    const order = await getOrderForSession(row.orderId, await readSession()); // 타인 주문이면 404
    if (!ACTIVE_ORDER_STATUSES.includes(order.status)) throw new HttpError(404, 'not_found');
    const body = await storage.get(row.file.objectKey);
    const ext = row.file.kind === 'pdf' ? 'pdf' : row.file.mime === 'image/png' ? 'png' : row.file.mime === 'image/jpeg' ? 'jpg' : 'bin';
    // 화면에 바로 보여주는 것은 이미지뿐이다(그 밖의 형식은 항상 내려받기).
    const inline = new URL(req.url).searchParams.get('inline') === '1' && row.file.mime.startsWith('image/');
    return new NextResponse(new Uint8Array(body), {
      headers: {
        'Content-Type': row.file.mime, 'Content-Length': String(body.byteLength),
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="korea-dna-${order.publicNo}.${ext}"`, 'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex',
      },
    });
  } catch (e) {
    return fail(e);
  }
}
