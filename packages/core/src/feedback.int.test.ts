import { expect, test } from 'vitest';
process.env.APP_MODE = 'local';
test('의견 접수: 분량·이메일 검증, 티켓으로 저장', async () => {
  const { createFeedback } = await import('@kdna/core');
  const { db, eq, t } = await import('@kdna/db');
  await expect(createFeedback({ kind: 'translation', body: 'x', locale: 'de' })).rejects.toThrow();
  await expect(createFeedback({ kind: 'translation', body: 'Wrong word here', email: 'nope', locale: 'de' })).rejects.toThrow();
  const id = await createFeedback({ kind: 'translation', body: 'Tagesmeister klingt seltsam', locale: 'de', page: '/de/s/ksaju?x=<script>' });
  const [row] = await db().select().from(t.tickets).where(eq(t.tickets.id, id));
  expect(row!.kind).toBe('feedback:translation');
  expect(row!.body.startsWith('[/de/s/ksajuxscript]')).toBe(true);
  expect(row!.email).toBe('');
});
