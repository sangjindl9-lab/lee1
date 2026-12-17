// 외부 자원 연결: Redis, 큐, 비공개 저장소, 메일, 결제 공급자.
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import {
  createMockProvider, createPayPalProvider, createTossProvider, type PaymentProvider, type ProviderId,
} from '@kdna/payments';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { createHash } from 'node:crypto';
import nodemailer, { type Transporter } from 'nodemailer';
import { env } from './env';

const g = globalThis as unknown as {
  __kdnaRedis?: Redis; __kdnaS3?: S3Client; __kdnaQueue?: Queue; __kdnaMailer?: Transporter;
  __kdnaProviders?: Map<ProviderId, PaymentProvider>;
};

export function redis(): Redis {
  g.__kdnaRedis ??= new Redis(env().REDIS_URL, { maxRetriesPerRequest: null });
  return g.__kdnaRedis;
}

export const FULFILL_QUEUE = 'kdna-fulfill';
export function fulfillQueue(): Queue {
  g.__kdnaQueue ??= new Queue(FULFILL_QUEUE, { connection: new Redis(env().REDIS_URL, { maxRetriesPerRequest: null }) });
  return g.__kdnaQueue;
}

// ── 비공개 저장소 ──
function s3(): S3Client {
  const e = env();
  g.__kdnaS3 ??= new S3Client({
    region: e.S3_REGION === 'auto' ? 'us-east-1' : e.S3_REGION,
    endpoint: e.S3_ENDPOINT || undefined,
    forcePathStyle: e.S3_FORCE_PATH_STYLE === 'true',
    credentials: { accessKeyId: e.S3_ACCESS_KEY_ID, secretAccessKey: e.S3_SECRET_ACCESS_KEY },
    // 일부 S3 호환 저장소는 기본 체크섬 트레일러를 처리하지 못한다. 필요할 때만 계산한다.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  return g.__kdnaS3;
}
export const storage = {
  bucket: () => env().S3_BUCKET,
  async put(key: string, body: Buffer, mime: string): Promise<{ bytes: number; sha256: string }> {
    await s3().send(new PutObjectCommand({ Bucket: env().S3_BUCKET, Key: key, Body: body, ContentType: mime }));
    return { bytes: body.byteLength, sha256: createHash('sha256').update(body).digest('hex') };
  },
  async get(key: string): Promise<Buffer> {
    const r = await s3().send(new GetObjectCommand({ Bucket: env().S3_BUCKET, Key: key }));
    return Buffer.from(await r.Body!.transformToByteArray());
  },
  async delete(key: string): Promise<void> {
    await s3().send(new DeleteObjectCommand({ Bucket: env().S3_BUCKET, Key: key }));
  },
};

// ── 메일 ──
export function mailer(): Transporter {
  const e = env();
  g.__kdnaMailer ??= nodemailer.createTransport({
    host: e.SMTP_HOST, port: e.SMTP_PORT, secure: e.SMTP_SECURE === 'true',
    auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASSWORD } : undefined,
    connectionTimeout: 10_000, socketTimeout: 20_000,
  });
  return g.__kdnaMailer;
}

// ── 결제 공급자 ──
export function paymentProviders(): Map<ProviderId, PaymentProvider> {
  if (g.__kdnaProviders) return g.__kdnaProviders;
  const e = env();
  const m = new Map<ProviderId, PaymentProvider>();
  for (const id of e.providers) {
    if (id === 'mock') {
      const r = redis();
      m.set('mock', createMockProvider({
        appUrl: e.APP_URL,
        webhookSecret: createHash('sha256').update(`mock-webhook:${e.APP_SECRET}`).digest('hex'),
        kv: { get: (k) => r.get(k), set: async (k, v) => { await r.set(k, v, 'EX', 60 * 60 * 24 * 7); } },
      }));
    } else if (id === 'toss') {
      // 키·MID 가 없으면 등록하지 않는다 → 해당 결제수단 판매 잠금.
      if (!e.TOSS_CLIENT_KEY || !e.TOSS_SECRET_KEY) continue;
      const merchants: Record<string, { mid: string; variantKey: string | null }> = {};
      if (e.TOSS_MID_USD) merchants.USD = { mid: e.TOSS_MID_USD, variantKey: e.TOSS_VARIANT_KEY_USD || null };
      if (e.TOSS_MID_KRW) merchants.KRW = { mid: e.TOSS_MID_KRW, variantKey: null };
      m.set('toss', createTossProvider({ clientKey: e.TOSS_CLIENT_KEY, secretKey: e.TOSS_SECRET_KEY, merchants, webhookSecret: e.TOSS_WEBHOOK_SECRET || null }));
    } else if (id === 'paypal') {
      if (!e.PAYPAL_CLIENT_ID || !e.PAYPAL_CLIENT_SECRET) continue;
      m.set('paypal', createPayPalProvider({ env: e.PAYPAL_ENV, clientId: e.PAYPAL_CLIENT_ID, clientSecret: e.PAYPAL_CLIENT_SECRET, webhookId: e.PAYPAL_WEBHOOK_ID || null, currencies: ['USD'] }));
    }
  }
  g.__kdnaProviders = m;
  return m;
}

export function resetInfraForTests(): void {
  g.__kdnaProviders = undefined;
}
