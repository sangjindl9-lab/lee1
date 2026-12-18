import { expect, test } from 'vitest';
process.env.APP_MODE = 'local'; process.env.TEST_LOGIN_EMAIL = 'test@koreadna.test'; process.env.TEST_LOGIN_CODE = '824613';
test('test login', async () => {
  const { requestEmailOtp, verifyEmailOtp, resetEnvCache, productionViolations } = await import('@kdna/core');
  resetEnvCache();
  await requestEmailOtp('test@koreadna.test', 'en', null);
  await expect(verifyEmailOtp('test@koreadna.test', '000000', 'en', null)).rejects.toThrow();
  const ok = await verifyEmailOtp('Test@koreadna.test', '824613', 'en', null);
  expect(ok.session.email).toBe('test@koreadna.test');
  await expect(verifyEmailOtp('other@koreadna.test', '824613', 'en', null)).rejects.toThrow();
  expect(productionViolations({ APP_MODE: 'production', providers: ['toss'], AI_TEXT_PROVIDER: 'anthropic', APP_URL: 'https://x.example', SMTP_HOST: 's', S3_ACCESS_KEY_ID: 'A', MAILDEV_API: '', TEST_LOGIN_EMAIL: 'a@b.cc', TEST_LOGIN_CODE: '1' } as any).length).toBe(1);
});
