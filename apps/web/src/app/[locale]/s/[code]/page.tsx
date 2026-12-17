import { IMPLEMENTED_SERVICES, canTestLocked, env, getProduct, paymentProviders } from '@kdna/core';
import { and, db, eq, t as tb } from '@kdna/db';
import { CITIES, DIETS, DREAM_SYMBOLS, SERVICE_CODES, SPECS, type ServiceCode } from '@kdna/engines/services';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';
import { Footer, Header } from '@/components/chrome';
import { PayFirst, PhotoFlow } from '@/components/photo-flow';
import { ServiceFlow } from '@/components/service-flow';
import { Link } from '@/i18n/navigation';
import { formatMoney } from '@/lib/format';
import { readSession } from '@/lib/server';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ locale: string; code: string }>; searchParams: Promise<{ e?: string }> };
const isCode = (c: string): c is ServiceCode => (SERVICE_CODES as readonly string[]).includes(c);

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale, code } = await params;
  if (!isCode(code) || !IMPLEMENTED_SERVICES.includes(code)) return {};
  const t = await getTranslations({ locale });
  return { title: `${t(`services.${code}.name`)}, ${t(`svc.${code}.title`)}` };
}

/** 서비스 입력 → 무료 미리보기 → 결제. e=<이용권> 이 있으면 이미 결제한 묶음 항목의 정보를 채우는 화면이 된다. */
export default async function ServicePage({ params, searchParams }: Params) {
  const { locale, code } = await params;
  const { e } = await searchParams;
  if (!isCode(code)) notFound();
  if (code === 'kname') redirect(`/${locale}/name`);
  setRequestLocale(locale);
  const t = await getTranslations();
  const mode = env().APP_MODE;
  const spec = SPECS[code];
  const built = IMPLEMENTED_SERVICES.includes(code);
  const all = (await Promise.all(spec.products.map((id) => getProduct(id)))).filter((p) => !!p);
  const session = await readSession();

  // 결제한 주문의 대기 항목인지 확인한다(본인 것만).
  let entitlementId: string | undefined;
  if (e && /^[0-9a-f-]{36}$/i.test(e) && session) {
    const [row] = await db().select({ id: tb.entitlements.id, guestId: tb.orders.guestId, userId: tb.orders.userId }).from(tb.entitlements).innerJoin(tb.orders, eq(tb.orders.id, tb.entitlements.orderId))
      .where(and(eq(tb.entitlements.id, e), eq(tb.entitlements.serviceCode, code), eq(tb.entitlements.status, 'WAITING_INPUT')));
    if (row && ((row.guestId && row.guestId === session.guestId) || (row.userId && row.userId === session.userId))) entitlementId = row.id;
  }

  const sellable = all.filter((p) => !p.lockReason || canTestLocked(p, mode));
  const lockedTest = sellable.some((p) => !!p.lockReason);
  const first = sellable[0] ?? all[0];
  // 잠긴 상품의 시험 주문은 모의 결제로만 받는다.
  const providers = !first ? [] : [...paymentProviders().values()].filter((p) => p.merchantFor(first.currency) && (!lockedTest || p.isTestDouble)).map((p) => ({ id: p.id, isTest: p.isTestDouble }));
  const optionLabels: Record<string, Record<string, string>> = code === 'kdream'
    ? { symbols: Object.fromEntries(DREAM_SYMBOLS.map((s) => [s.id, locale === 'ko' ? s.name.ko : s.name.en])) }
    : code === 'ktravel'
      ? { cities: Object.fromEntries(CITIES.map((c) => [c.id, locale === 'ko' ? c.ko : c.en])), diets: Object.fromEntries(DIETS.map((d) => [d, t.has(`svc.ktravel.o.diets.${d}`) ? t(`svc.ktravel.o.diets.${d}`) : d])) }
      : {};
  const labels = { tradition: t('rep.tag.tradition'), fact: t('rep.tag.fact'), fiction: t('rep.tag.fiction'), note: t('rep.tag.note'), source: t('rep.tag.source') };
  const open = built && sellable.length > 0;
  const itemProducts = (sellable.length ? sellable : all).map((p) => ({ id: p.productId, tier: p.tier, price: formatMoney(p.amountMinor, p.currency, locale), retainDays: Number(p.spec.retainDays ?? 365) }));

  return (
    <>
      <Header testMode={mode !== 'production'} />
      <main id="main" className="wrap pb-24 pt-8 lg:pt-12">
        <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div>
            <p className="text-[14px] leading-5 text-fg-3">{t(`services.${code === 'kpalm' ? 'kface' : code}.name`)}</p>
            <h1 className="mt-2 max-w-[640px] text-[36px] leading-[1.12] tracking-[-0.02em] lg:text-[44px]">{t.has(`svc.${code}.title`) ? t(`svc.${code}.title`) : t(`services.${code === 'kpalm' ? 'kface' : code}.desc`)}</h1>
            {t.has(`svc.${code}.lead`) && <p className="mt-4 max-w-[600px] text-[17px] leading-7 text-fg-2">{t(`svc.${code}.lead`)}</p>}
            <div className="mt-10">
              {spec.photos && entitlementId ? (
                <PhotoFlow spec={spec} entitlementId={entitlementId} />
              ) : spec.photos && open ? (
                <PayFirst product={itemProducts[0]!} serviceCode={code} serviceName={t(`services.${code === 'kpalm' ? 'kface' : code}.name`)} lockedTest={lockedTest} chargeCurrency={first!.currency} providers={providers} signedInEmail={session?.email ?? null} note={t(`svc.${code}.h.photo`)} />
              ) : open || entitlementId ? (
                <ServiceFlow spec={spec} entitlementId={entitlementId} serviceName={t(`services.${code}.name`)} optionLabels={optionLabels} labels={labels} lockedTest={lockedTest}
                  products={itemProducts}
                  chargeCurrency={first!.currency} providers={providers} signedInEmail={session?.email ?? null} />
              ) : (
                <div className="max-w-[600px] border-s-2 border-gold ps-4">
                  <p className="text-[17px] leading-7">{t('common.openingSoon')}</p>
                  <p className="mt-2 text-[15px] leading-6 text-fg-2">{t('rep.disclaimer.' + code)}</p>
                  <Link href="/name" className="btn btn-primary mt-6">{t('home.cta')}</Link>
                </div>
              )}
            </div>
          </div>
          <span className="vertical hidden select-none font-[family-name:var(--font-brush)] text-[136px] leading-none text-ink/90 lg:block" lang="ko" aria-hidden="true">{t(`services.${code === 'kpalm' ? 'kface' : code}.ko`).split('·')[code === 'kpalm' ? 1 : 0]}</span>
        </div>
      </main>
      <Footer />
    </>
  );
}
