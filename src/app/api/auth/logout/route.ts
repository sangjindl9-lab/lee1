import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { destroySession, SESSION_COOKIE } from "@/lib/auth";

export async function POST() {
  const store = await cookies();
  await destroySession(store.get(SESSION_COOKIE)?.value);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}

/** 링크로 로그아웃 (관리자 화면에서 계정 바꾸기용). 같은 사이트 경로로만 이동한다. */
export async function GET(req: NextRequest) {
  const store = await cookies();
  await destroySession(store.get(SESSION_COOKIE)?.value);
  const next = req.nextUrl.searchParams.get("next") ?? "/login";
  const safe = next.startsWith("/") && !next.startsWith("//") ? next : "/login";
  const res = new NextResponse(null, { status: 303, headers: { Location: safe } });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}
