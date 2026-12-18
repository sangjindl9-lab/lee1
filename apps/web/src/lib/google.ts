// Google 로그인(OAuth 2.0 인가 코드 + PKCE). 키가 둘 다 설정돼 있을 때만 켜진다.
import { env } from '@kdna/core';

export const GOOGLE_COOKIE = 'kdna_g';
export const googleEnabled = () => !!env().GOOGLE_CLIENT_ID && !!env().GOOGLE_CLIENT_SECRET;
export const googleRedirectUri = () => `${new URL(env().APP_URL).origin}/api/auth/google/callback`;
/** 로그인 뒤 돌아갈 곳: 사이트 안의 경로만 받는다(외부로 보내는 주소는 버린다). */
export const safeNext = (next: string | null | undefined) => (next && /^\/[a-zA-Z0-9\-_/]*$/.test(next) && !next.startsWith('//') ? next : '/account');
