// 서버·워커용 번역 조회와 메일 렌더링. 웹 화면은 next-intl 이 같은 JSON 을 읽는다.
import m_en from '../messages/en.json' with { type: 'json' };
import m_ko from '../messages/ko.json' with { type: 'json' };
import m_ja from '../messages/ja.json' with { type: 'json' };
import m_zh_CN from '../messages/zh-CN.json' with { type: 'json' };
import m_zh_TW from '../messages/zh-TW.json' with { type: 'json' };
import m_es from '../messages/es.json' with { type: 'json' };
import m_fr from '../messages/fr.json' with { type: 'json' };
import m_de from '../messages/de.json' with { type: 'json' };
import m_pt_BR from '../messages/pt-BR.json' with { type: 'json' };
import m_id from '../messages/id.json' with { type: 'json' };
import m_th from '../messages/th.json' with { type: 'json' };
import m_vi from '../messages/vi.json' with { type: 'json' };
import m_ar from '../messages/ar.json' with { type: 'json' };
import m_it from '../messages/it.json' with { type: 'json' };
import m_hi from '../messages/hi.json' with { type: 'json' };
import m_ru from '../messages/ru.json' with { type: 'json' };
import { DEFAULT_LOCALE, isLocale, isRtl, type Locale } from './locales';

export * from './locales';

type Tree = { [k: string]: string | Tree };
const ALL: Record<string, Tree> = { 'en': m_en as Tree, 'ko': m_ko as Tree, 'ja': m_ja as Tree, 'zh-CN': m_zh_CN as Tree, 'zh-TW': m_zh_TW as Tree, 'es': m_es as Tree, 'fr': m_fr as Tree, 'de': m_de as Tree, 'pt-BR': m_pt_BR as Tree, 'id': m_id as Tree, 'th': m_th as Tree, 'vi': m_vi as Tree, 'ar': m_ar as Tree, 'it': m_it as Tree, 'hi': m_hi as Tree, 'ru': m_ru as Tree };

function load(locale: string): Tree {
  return ALL[locale] ?? {};
}
function lookup(tree: Tree, key: string): string | undefined {
  let cur: string | Tree | undefined = tree;
  for (const part of key.split('.')) {
    if (typeof cur !== 'object' || cur === null) return undefined;
    cur = cur[part];
  }
  return typeof cur === 'string' ? cur : undefined;
}

function deepMerge(base: Tree, over: Tree): Tree {
  const out: Tree = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = out[k];
    out[k] = typeof v === 'object' && typeof b === 'object' ? deepMerge(b, v) : v;
  }
  return out;
}

/** 해당 언어 메시지에 영어를 밑바탕으로 깐 전체 트리(누락 키는 영어로 보인다. 누락 검사는 scripts/check-messages.mjs). */
export function getMessages(locale: string): Tree {
  const l = isLocale(locale) ? locale : DEFAULT_LOCALE;
  return l === DEFAULT_LOCALE ? load(DEFAULT_LOCALE) : deepMerge(load(DEFAULT_LOCALE), load(l));
}

/** {name} 자리표시자만 지원하는 단순 번역. 해당 언어에 없으면 영어로 대신한다. */
export function translate(locale: string, key: string, vars: Record<string, string | number> = {}): string {
  const l: Locale = isLocale(locale) ? locale : DEFAULT_LOCALE;
  const raw = lookup(load(l), key) ?? lookup(load(DEFAULT_LOCALE), key);
  if (raw === undefined) throw new Error(`번역 키가 없습니다: ${key}`);
  return raw.replace(/\{(\w+)\}/g, (_, k: string) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
}

export type EmailTemplate = 'otp' | 'order_paid' | 'result_ready' | 'result_ready_generic' | 'love_invite' | 'refund_confirmed';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** 메일 본문. 메일 클라이언트 호환을 위해 표와 인라인 스타일만 쓴다. */
export function renderEmail(template: EmailTemplate, locale: string, vars: Record<string, string>): { subject: string; html: string; text: string } {
  const tr = (key: string) => translate(locale, `email.${key}`, vars);
  let subject: string; let title: string; let body: string; let extra = ''; let textExtra = '';
  if (template === 'otp') {
    subject = tr('otpSubject'); title = tr('otpTitle'); body = tr('otpBody');
    extra = `<p style="margin:24px 0;font:500 34px/1 'Courier New',monospace;letter-spacing:8px;color:#101827">${esc(vars.code!)}</p><p style="margin:0;color:#626A77;font-size:13px">${esc(tr('otpIgnore'))}</p>`;
    textExtra = `\n\n${vars.code}\n\n${tr('otpIgnore')}`;
  } else if (template === 'order_paid') {
    subject = tr('paidSubject'); title = tr('paidTitle'); body = tr('paidBody');
  } else if (template === 'refund_confirmed') {
    subject = tr('refundSubject'); title = tr('refundTitle'); body = tr('refundBody');
  } else if (template === 'love_invite') {
    subject = tr('inviteSubject'); title = tr('inviteTitle'); body = tr('inviteBody');
    extra = `<p style="margin:28px 0"><a href="${esc(vars.link!)}" style="display:inline-block;background:#B33A32;color:#ffffff;text-decoration:none;font-weight:500;padding:13px 22px;border-radius:8px">${esc(tr('inviteCta'))}</a></p>`;
    textExtra = `\n\n${tr('inviteCta')}: ${vars.link}`;
  } else {
    const g = template === 'result_ready_generic';
    subject = tr(g ? 'readyGenericSubject' : 'readySubject'); title = tr(g ? 'readyGenericTitle' : 'readyTitle'); body = tr(g ? 'readyGenericBody' : 'readyBody');
    extra = `<p style="margin:28px 0"><a href="${esc(vars.link!)}" style="display:inline-block;background:#B33A32;color:#ffffff;text-decoration:none;font-weight:500;padding:13px 22px;border-radius:8px">${esc(tr('readyCta'))}</a></p><p style="margin:0;color:#626A77;font-size:13px">${esc(tr('readyExpiry'))}</p>`;
    textExtra = `\n\n${tr('readyCta')}: ${vars.link}\n${tr('readyExpiry')}`;
  }
  const dirAttr = isRtl(locale) ? 'rtl' : 'ltr';
  const test = vars.testMode ? `<tr><td style="background:#101827;color:#F7F3EA;font-size:12px;padding:8px 32px">${esc(tr('testNote'))}</td></tr>` : '';
  const html = `<!doctype html><html lang="${esc(locale)}" dir="${dirAttr}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;background:#F7F3EA;font-family:-apple-system,'Segoe UI',Roboto,'Noto Sans','Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#101827">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F3EA"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FCFAF4;border:1px solid #E4DDCD;border-radius:14px;overflow:hidden;text-align:start">
${test}
<tr><td style="padding:28px 32px 0"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:28px;height:28px;background:#B33A32;border-radius:5px;color:#FCFAF4;font-size:15px;font-weight:700;text-align:center;line-height:28px">印</td>
<td style="padding:0 10px;font-size:15px;font-weight:600;letter-spacing:.04em;color:#101827">KOREA DNA</td></tr></table></td></tr>
<tr><td style="padding:24px 32px 32px"><h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:500">${esc(title)}</h1>
<p style="margin:0;font-size:15px;line-height:1.65;color:#46505F">${esc(body)}</p>${extra}</td></tr>
<tr><td style="padding:16px 32px 24px;border-top:1px solid #E4DDCD;font-size:12px;line-height:1.6;color:#626A77">${esc(tr('footer'))}</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${title}\n\n${body}${textExtra}\n\n—\n${tr('footer')}${vars.testMode ? `\n${tr('testNote')}` : ''}`;
  return { subject, html, text };
}
