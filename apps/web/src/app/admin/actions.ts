'use server';

import {
  AdminError, adminAnswerTicket, adminCreateCoupon, adminSetCouponActive, adminLogin, adminLogout, adminMfaVerify, adminRetryJob, adminSetLock, adminSetPrice, executeRefund, rejectRefundRequest, resendResultEmail,
} from '@kdna/core';
import { and, count, db, eq, inArray, t } from '@kdna/db';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { actionAdmin, adminToken, clearAdminCookie, setAdminCookie } from '@/lib/admin';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

export async function loginAction(f: FormData) {
  let token: string;
  try { ({ token } = await adminLogin(str(f, 'loginId'), String(f.get('password') ?? ''))); } catch (e) {
    redirect(`/admin/login?error=${e instanceof AdminError ? e.code : 'generic'}`);
  }
  await setAdminCookie(token);
  redirect('/admin/login?step=mfa');
}
export async function mfaAction(f: FormData) {
  const token = await adminToken();
  if (!token) redirect('/admin/login');
  try { await adminMfaVerify(token, str(f, 'code')); } catch (e) {
    redirect(`/admin/login?step=mfa&error=${e instanceof AdminError ? e.code : 'generic'}`);
  }
  redirect('/admin');
}
export async function logoutAction() {
  const token = await adminToken();
  if (token) await adminLogout(token);
  await clearAdminCookie();
  redirect('/admin/login');
}

export async function retryJobAction(f: FormData) {
  const admin = await actionAdmin('jobs.retry');
  await adminRetryJob(admin, str(f, 'jobId'));
  revalidatePath('/admin', 'layout');
}
/** 환불 실행: 사유가 있어야 하고, 같은 버튼을 여러 번 눌러도 결제사에는 한 번만 요청된다. */
export async function refundAction(f: FormData) {
  const admin = await actionAdmin('refunds.write');
  const orderId = str(f, 'orderId'); const entitlementId = str(f, 'entitlementId'); const reason = str(f, 'reason');
  if (reason.length < 2) redirect(`/admin/orders/${orderId}?msg=reason`);
  const outcome = await executeRefund({
    orderId, entitlementIds: entitlementId ? [entitlementId] : undefined, reason, requestedBy: `admin:${admin.adminId}`,
    dedupeKey: `admin:${orderId}:${entitlementId || 'all'}:${str(f, 'nonce')}`,
  });
  redirect(`/admin/orders/${orderId}?msg=refund_${outcome}`);
}
export async function rejectRefundAction(f: FormData) {
  const admin = await actionAdmin('refunds.write');
  const orderId = str(f, 'orderId');
  await rejectRefundRequest(orderId, `admin:${admin.adminId}`, str(f, 'answer') || '환불 요청을 받아들이지 않았습니다.');
  redirect(`/admin/orders/${orderId}?msg=rejected`);
}
export async function resendEmailAction(f: FormData) {
  await actionAdmin('emails.resend');
  const orderId = str(f, 'orderId'); const entitlementId = str(f, 'entitlementId');
  const [sent] = await db().select({ n: count() }).from(t.emailMessages).where(and(eq(t.emailMessages.orderId, orderId), inArray(t.emailMessages.template, ['result_ready', 'result_ready_generic'])));
  await resendResultEmail(entitlementId, (sent?.n ?? 0) + 100); // 고객 재발송 횟수와 겹치지 않는 번호
  redirect(`/admin/orders/${orderId}?msg=resent`);
}
export async function priceAction(f: FormData) {
  const admin = await actionAdmin('products.write');
  const dollars = Number(str(f, 'price'));
  if (!Number.isFinite(dollars)) redirect('/admin/products?msg=invalid');
  try { await adminSetPrice(admin, str(f, 'productId'), Math.round(dollars * 100)); } catch { redirect('/admin/products?msg=invalid'); }
  redirect('/admin/products?msg=saved');
}
export async function lockAction(f: FormData) {
  const admin = await actionAdmin('products.write');
  const unlock = str(f, 'op') === 'unlock'; const note = str(f, 'note');
  // 판매 시작에는 근거(검증·계약 확인 내용)를 반드시 적는다. 감사 로그에 남는다.
  if (note.length < 10) redirect('/admin/products?msg=note');
  await adminSetLock(admin, str(f, 'productId'), unlock ? null : note, note);
  redirect('/admin/products?msg=saved');
}
export async function answerTicketAction(f: FormData) {
  const admin = await actionAdmin('tickets.write');
  await adminAnswerTicket(admin, str(f, 'ticketId'), str(f, 'answer'));
  redirect('/admin/tickets?msg=saved');
}
export async function couponCreateAction(f: FormData) {
  const admin = await actionAdmin('products.write');
  const pct = str(f, 'percent'); const amt = str(f, 'amount'); const max = str(f, 'max'); const end = str(f, 'endsAt');
  try {
    await adminCreateCoupon(admin, { code: str(f, 'code'), percentOff: pct ? Number(pct) : null, amountOffMinor: amt ? Math.round(Number(amt) * 100) : null, maxRedemptions: max ? Number(max) : null, endsAt: end ? new Date(`${end}T23:59:59Z`) : null });
  } catch { redirect('/admin/coupons?msg=invalid'); }
  redirect('/admin/coupons?msg=saved');
}
export async function couponToggleAction(f: FormData) {
  const admin = await actionAdmin('products.write');
  await adminSetCouponActive(admin, str(f, 'id'), str(f, 'active') === '1');
  redirect('/admin/coupons?msg=saved');
}
