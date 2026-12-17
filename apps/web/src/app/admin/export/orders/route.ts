import { adminOrdersCsv, audit, requireAdmin } from '@kdna/core';
import { NextResponse } from 'next/server';
import { ADMIN_COOKIE } from '@/lib/admin';
import { fail } from '@/lib/server';

/** 주문 CSV. 권한(orders.export)을 서버에서 확인하고, 내보낸 사실을 감사 로그에 남긴다. 이메일은 가려서 내보낸다. */
export async function GET(req: Request) {
  try {
    const token = req.headers.get('cookie')?.match(new RegExp(`(?:^|; )${ADMIN_COOKIE}=([^;]+)`))?.[1];
    const admin = await requireAdmin(token, 'orders.export');
    const csv = await adminOrdersCsv();
    await audit(`admin:${admin.adminId}`, 'orders.exported', null, { rows: csv.split('\r\n').length - 1 });
    return new NextResponse(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="korea-dna-orders-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    return fail(e);
  }
}
