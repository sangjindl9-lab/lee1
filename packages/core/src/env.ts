// 환경 설정과 운영 안전장치. 운영 모드에 테스트 대역이 하나라도 섞여 있으면 시작 자체를 거부한다.
import '@kdna/db'; // 루트 .env 로딩
import { z } from 'zod';

const Env = z.object({
  APP_MODE: z.enum(['local', 'sandbox', 'production']).default('local'),
  APP_URL: z.string().url().default('http://localhost:3100'),
  APP_SECRET: z.string().min(32, 'APP_SECRET 은 32자 이상이어야 합니다.'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  S3_ENDPOINT: z.string().optional().default(''),
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_FORCE_PATH_STYLE: z.string().default('true'),
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().default(1025),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASSWORD: z.string().optional().default(''),
  SMTP_SECURE: z.string().default('false'),
  MAIL_FROM: z.string().default('KOREA DNA <hello@example.com>'),
  MAILDEV_API: z.string().optional().default(''),
  PAYMENT_PROVIDERS: z.string().default('mock'),
  TOSS_CLIENT_KEY: z.string().optional().default(''),
  TOSS_SECRET_KEY: z.string().optional().default(''),
  TOSS_MID_USD: z.string().optional().default(''),
  TOSS_MID_KRW: z.string().optional().default(''),
  TOSS_VARIANT_KEY_USD: z.string().optional().default(''),
  TOSS_WEBHOOK_SECRET: z.string().optional().default(''),
  PAYPAL_ENV: z.enum(['sandbox', 'live']).default('sandbox'),
  PAYPAL_CLIENT_ID: z.string().optional().default(''),
  PAYPAL_CLIENT_SECRET: z.string().optional().default(''),
  PAYPAL_WEBHOOK_ID: z.string().optional().default(''),
  AI_TEXT_PROVIDER: z.enum(['template', 'anthropic']).default('template'),
  ANTHROPIC_API_KEY: z.string().optional().default(''),
  AI_TEXT_MODEL: z.string().optional().default(''),
  AI_BUDGET_DAILY_CENTS: z.coerce.number().default(5000),
  AI_BUDGET_MONTHLY_CENTS: z.coerce.number().default(100000),
  CHROME_PATH: z.string().optional().default(''),
  // 시험용 고정 로그인(운영 모드에서는 설정만 해도 시작 거부)
  // Google 로그인(OAuth 2.0). 둘 다 있어야 버튼이 보인다.
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  TEST_LOGIN_EMAIL: z.string().optional().default(''),
  TEST_LOGIN_CODE: z.string().optional().default(''),
  TEST_LOGIN_PASSWORD: z.string().optional().default(''),
});
export type AppEnv = z.infer<typeof Env> & { providers: string[] };

let cached: AppEnv | null = null;

/** 운영 모드에서 허용되지 않는 구성을 찾아 사유 목록으로 돌려준다(비어 있으면 안전). */
export function productionViolations(e: Pick<AppEnv, 'APP_MODE' | 'providers' | 'AI_TEXT_PROVIDER' | 'APP_URL' | 'SMTP_HOST' | 'S3_ACCESS_KEY_ID' | 'MAILDEV_API'> & { TEST_LOGIN_EMAIL?: string; TEST_LOGIN_CODE?: string; TEST_LOGIN_PASSWORD?: string }): string[] {
  if (e.APP_MODE !== 'production') return [];
  const v: string[] = [];
  if (e.providers.includes('mock')) v.push('PAYMENT_PROVIDERS 에 모의 결제(mock)가 들어 있습니다.');
  if (e.providers.length === 0) v.push('결제 공급자가 하나도 없습니다.');
  if (e.AI_TEXT_PROVIDER === 'template') v.push('AI_TEXT_PROVIDER 가 로컬 대역(template)입니다.');
  if (!e.APP_URL.startsWith('https://')) v.push('APP_URL 이 https 가 아닙니다.');
  if (['127.0.0.1', 'localhost', 'maildev'].includes(e.SMTP_HOST)) v.push('SMTP_HOST 가 테스트 수신함입니다.');
  if (e.MAILDEV_API) v.push('MAILDEV_API(테스트 수신함 조회)가 설정돼 있습니다.');
  if (e.TEST_LOGIN_EMAIL || e.TEST_LOGIN_CODE || e.TEST_LOGIN_PASSWORD) v.push('TEST_LOGIN_EMAIL/TEST_LOGIN_CODE/TEST_LOGIN_PASSWORD(시험용 고정 로그인)가 설정돼 있습니다.');
  if (e.S3_ACCESS_KEY_ID === 'S3RVER') v.push('S3 자격증명이 로컬 대역(s3rver)입니다.');
  return v;
}

export function env(): AppEnv {
  if (cached) return cached;
  const parsed = Env.safeParse(process.env);
  if (!parsed.success) {
    throw new Error('환경 변수 오류:\n' + parsed.error.issues.map((i) => `- ${i.path.join('.')}: ${i.message}`).join('\n'));
  }
  const e: AppEnv = { ...parsed.data, providers: parsed.data.PAYMENT_PROVIDERS.split(',').map((s) => s.trim()).filter(Boolean) };
  const violations = productionViolations(e);
  if (violations.length) {
    throw new Error('운영 모드에서 시작할 수 없습니다(테스트 대역 차단):\n' + violations.map((x) => `- ${x}`).join('\n'));
  }
  cached = e;
  return e;
}

/** 테스트에서 환경을 바꾼 뒤 다시 읽게 한다. */
export function resetEnvCache(): void {
  cached = null;
}

export const isTestMode = () => env().APP_MODE !== 'production';
