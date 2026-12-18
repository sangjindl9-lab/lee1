// 라우트 핸들러 공통 도구: 세션 쿠키, 같은 출처 검사, 오류 응답.
import { AdminError, AuthError, MemberError, OrderError, env, getSession, type SessionInfo } from '@kdna/core';
import { ServiceInputError } from '@kdna/engines/services';
import { cookies, headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { ZodError } from 'zod';

export const SESSION_COOKIE = 'kdna_s';

export async function readSession(): Promise<SessionInfo | null> {
  return getSession((await cookies()).get(SESSION_COOKIE)?.value);
}

export async function setSessionCookie(token: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: env().APP_URL.startsWith('https://'), path: '/', maxAge: 60 * 60 * 24 * 30,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || null;
}

/** 상태를 바꾸는 요청은 같은 출처에서 온 것만 받는다(CSRF 방어: SameSite=Lax 쿠키 + Origin 검사). */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get('origin');
  if (!origin) return; // 브라우저가 아닌 호출(서버 간)에는 쿠키가 없다.
  const allowed = new Set([new URL(env().APP_URL).origin, new URL(req.url).origin]);
  if (!allowed.has(origin)) throw new HttpError(403, 'forbidden');
}

export class HttpError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

export function fail(e: unknown): NextResponse {
  if (e instanceof HttpError) return NextResponse.json({ error: e.code }, { status: e.status });
  if (e instanceof MemberError) return NextResponse.json({ error: e.code }, { status: e.code === 'rate_limited' ? 429 : e.code === 'unauthenticated' ? 401 : e.code === 'cart_duplicate' ? 409 : 400 });
  if (e instanceof AuthError) return NextResponse.json({ error: e.code }, { status: e.code === 'rate_limited' ? 429 : 400 });
  if (e instanceof OrderError) {
    if (e.code === 'invalid_coupon') return NextResponse.json({ error: e.code }, { status: 422 });
    const status = e.code === 'not_found' ? 404 : e.code === 'forbidden' ? 403 : 409;
    return NextResponse.json({ error: e.code }, { status });
  }
  if (e instanceof ServiceInputError) return NextResponse.json({ error: e.code }, { status: 422 });
  if (e instanceof AdminError) return NextResponse.json({ error: e.code }, { status: e.code === 'forbidden' ? 403 : 401 });
  if (e instanceof ZodError) return NextResponse.json({ error: 'invalid', issues: e.issues.map((i) => i.path.join('.')) }, { status: 400 });
  console.error(e);
  return NextResponse.json({ error: 'generic' }, { status: 500 });
}
