// 메일 발송. 같은 dedupeKey 는 한 번만 나간다. 실패는 메일만 다시 보낸다(생성 작업을 건드리지 않는다).
import { db, eq, isUniqueViolation, t } from '@kdna/db';
import { renderEmail, type EmailTemplate } from '@kdna/i18n';
import { env } from './env';
import { mailer } from './infra';

export type SendEmailInput = {
  orderId?: string;
  to: string;
  template: EmailTemplate;
  locale: string;
  dedupeKey: string;
  vars: Record<string, string>;
};

export async function sendEmail(input: SendEmailInput): Promise<'sent' | 'already_sent'> {
  let rowId: string;
  try {
    const [row] = await db().insert(t.emailMessages).values({
      orderId: input.orderId, toEmail: input.to, template: input.template, locale: input.locale, dedupeKey: input.dedupeKey,
    }).returning({ id: t.emailMessages.id });
    rowId = row!.id;
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const [existing] = await db().select().from(t.emailMessages).where(eq(t.emailMessages.dedupeKey, input.dedupeKey));
    if (existing!.status === 'SENT') return 'already_sent';
    rowId = existing!.id;
  }
  const mail = renderEmail(input.template, input.locale, { ...input.vars, appUrl: env().APP_URL, testMode: env().APP_MODE === 'production' ? '' : '1' });
  try {
    const info = await mailer().sendMail({ from: env().MAIL_FROM, to: input.to, subject: mail.subject, html: mail.html, text: mail.text });
    await db().update(t.emailMessages).set({ status: 'SENT', sentAt: new Date(), providerMessageId: String(info.messageId ?? ''), attempts: 1, lastError: null })
      .where(eq(t.emailMessages.id, rowId));
    return 'sent';
  } catch (e) {
    await db().update(t.emailMessages).set({ status: 'FAILED', lastError: (e as Error).message.slice(0, 500) }).where(eq(t.emailMessages.id, rowId));
    throw e;
  }
}
