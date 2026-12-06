import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import { createSession, SESSION_COOKIE } from "@/lib/auth";
import { fail, handleRouteError } from "@/lib/api";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
    const email = (body.email ?? "").trim().toLowerCase();
    const password = body.password ?? "";
    if (!email || !password) return fail("MISSING_CREDENTIALS", "이메일과 비밀번호를 입력해 주세요.");

    let user = await prisma.user.findUnique({ where: { email } });
    // 운영자 전용 아이디 'admin': 비밀번호는 서버 환경변수(ADMIN_PASSWORD_HASH)에 해시로만 둔다
    const adminHash = process.env.ADMIN_PASSWORD_HASH ?? "";
    if (email === "admin" && adminHash && verifyPassword(password, adminHash)) {
      user = await prisma.user.upsert({
        where: { email: "admin" },
        update: { isAdmin: true, passwordHash: adminHash },
        create: { email: "admin", name: "관리자", passwordHash: adminHash, isAdmin: true },
      });
    }
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return fail("INVALID_CREDENTIALS", "이메일 또는 비밀번호가 올바르지 않습니다.", 401);
    }
    if (user.suspendedAt) return fail("SUSPENDED", "이용이 정지된 계정입니다. 문의: pm999@naver.com", 403);
    const { token, expiresAt } = await createSession(user.id);
    const res = NextResponse.json({
      ok: true,
      user: { id: user.id, email: user.email, name: user.name, role: user.role, relation: user.relation, isAdmin: user.isAdmin },
    });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      expires: expiresAt,
      secure: process.env.NODE_ENV === "production",
    });
    return res;
  } catch (error) {
    return handleRouteError(error);
  }
}
