// 관리자 화면 공통: 쿠키에서 관리자 세션을 읽고 권한을 서버에서 확인한다.
import { AdminError, can, env, getAdminSession, requireAdmin, type AdminSession, type Permission } from '@kdna/core';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

export const ADMIN_COOKIE = 'kdna_a';

export async function adminToken(): Promise<string | undefined> {
  return (await cookies()).get(ADMIN_COOKIE)?.value;
}
export async function setAdminCookie(token: string): Promise<void> {
  (await cookies()).set(ADMIN_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: env().APP_URL.startsWith('https://'), path: '/admin', maxAge: 8 * 3600 });
}
export async function clearAdminCookie(): Promise<void> {
  (await cookies()).delete({ name: ADMIN_COOKIE, path: '/admin' });
}
/** 화면용: 로그인·MFA 가 안 됐으면 로그인으로 보내고, 권한이 없으면 null 을 돌려준다(화면이 "권한 없음"을 그린다). */
export async function pageAdmin(permission: Permission): Promise<AdminSession | null> {
  const s = await getAdminSession(await adminToken());
  if (!s) redirect('/admin/login');
  if (!s.mfaPassed) redirect('/admin/login?step=mfa');
  return can(s.role, permission) ? s : null;
}
/** 조치용: 권한이 없으면 예외(감사 로그에 남는다). */
export async function actionAdmin(permission: Permission): Promise<AdminSession> {
  try { return await requireAdmin(await adminToken(), permission); } catch (e) {
    if (e instanceof AdminError && e.code !== 'forbidden') redirect('/admin/login');
    throw e;
  }
}
export const won = (minor: number, currency = 'USD') => new Intl.NumberFormat('ko-KR', { style: 'currency', currency, maximumFractionDigits: ['KRW', 'JPY'].includes(currency) ? 0 : 2 }).format(['KRW', 'JPY'].includes(currency) ? minor : minor / 100);
export const when = (d: Date | null | undefined) => (d ? new Intl.DateTimeFormat('ko-KR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Seoul' }).format(d) : '');
