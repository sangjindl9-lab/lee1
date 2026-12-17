import { adminMfaBegin, getAdminSession } from '@kdna/core';
import { redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { SealMark } from '@/components/seal';
import { adminToken } from '@/lib/admin';
import { loginAction, mfaAction } from '../actions';

const ERR: Record<string, string> = {
  invalid_login: '아이디 또는 비밀번호가 맞지 않습니다', rate_limited: '여러 번 틀려서 10분 동안 잠겼습니다', invalid_code: '인증 코드가 맞지 않습니다',
  unauthenticated: '다시 로그인해 주세요', generic: '처리하지 못했습니다. 다시 시도해 주세요',
};

/** 관리자 로그인: 1단계 비밀번호, 2단계 인증 앱 코드(TOTP). 2단계를 통과해야 관리 화면이 열린다. */
export default async function AdminLogin({ searchParams }: { searchParams: Promise<{ step?: string; error?: string }> }) {
  const { step, error } = await searchParams;
  const token = await adminToken();
  const session = await getAdminSession(token);
  if (session?.mfaPassed) redirect('/admin');
  const mfa = step === 'mfa' && session;
  let enroll: { secret: string; qr: string } | null = null;
  if (mfa && !session.mfaEnrolled) {
    const b = await adminMfaBegin(token!);
    enroll = { secret: b.secret, qr: await QRCode.toString(b.uri, { type: 'svg', margin: 0, color: { dark: '#101827', light: '#0000' } }) };
  }
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-[400px] rounded-[14px] border border-line bg-white p-8">
        <div className="flex items-center gap-2"><SealMark size={22} /><span className="text-[15px] font-semibold tracking-[0.04em]">KOREA DNA</span><span className="text-fg-3">관리</span></div>
        <h1 className="mt-8 text-[22px] leading-7">{mfa ? (enroll ? '인증 앱 등록' : '인증 코드 입력') : '로그인'}</h1>
        {error && <p className="mt-3 text-seal-deep" role="alert">{ERR[error] ?? ERR.generic}</p>}
        {!mfa ? (
          <form action={loginAction} className="mt-6 grid gap-4">
            <div><label className="label" htmlFor="loginId">아이디</label><input id="loginId" name="loginId" className="field" autoComplete="username" required /></div>
            <div><label className="label" htmlFor="password">비밀번호</label><input id="password" name="password" type="password" className="field" autoComplete="current-password" required /></div>
            <button className="btn btn-primary mt-2">다음</button>
          </form>
        ) : (
          <form action={mfaAction} className="mt-6 grid gap-4">
            {enroll && (
              <>
                <p className="text-fg-2">인증 앱(Google Authenticator 등)으로 아래 QR을 읽은 뒤, 앱에 나오는 6자리 코드를 넣으세요. 이 화면은 등록을 마칠 때까지만 보입니다.</p>
                <div className="mx-auto h-[168px] w-[168px]" dangerouslySetInnerHTML={{ __html: enroll.qr }} />
                <p className="break-all rounded-[8px] bg-raised px-3 py-2 text-center font-mono text-[13px] tracking-[0.08em]">{enroll.secret}</p>
              </>
            )}
            <div><label className="label" htmlFor="code">6자리 코드</label><input id="code" name="code" className="field tnum text-[20px] tracking-[0.3em]" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" autoFocus required /></div>
            <button className="btn btn-primary mt-2">확인</button>
          </form>
        )}
      </div>
    </main>
  );
}
