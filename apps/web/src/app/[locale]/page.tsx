import { canTestLocked, env, listProducts } from '@kdna/core';
import { generateNames } from '@kdna/engines/kname';
import { Check, Minus } from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Footer, Header } from '@/components/chrome';
import { HeroTrial } from '@/components/hero-trial';
import { InkScene } from '@/components/ink-scene';
import { Scroll } from '@/components/scroll';
import { Seal } from '@/components/seal';
import { Link } from '@/i18n/navigation';
import { formatMoney } from '@/lib/format';

export const dynamic = 'force-dynamic';

const SERVICE_CODES = ['kname', 'ksaju', 'kface', 'klove', 'kdream', 'kbeauty', 'kphoto', 'khistory', 'ktravel'] as const;
const EXAMPLE_FOR = 'Emma Wilson';

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const products = await listProducts();
  // 예시는 꾸며낸 것이 아니라 엔진이 지금 만든 결과다.
  const example = generateNames({ originalName: EXAMPLE_FOR, themes: ['wisdom', 'light'] });
  const first = example.candidates[0]!;
  const kname = products.find((p) => p.productId === 'kname')!;
  const price = formatMoney(kname.amountMinor, kname.currency, locale);
  const retainDays = Number(kname.spec.retainDays ?? 365);
  const serviceInfo = (code: string) => {
    const own = products.filter((p) => p.serviceCode === code).sort((a, b) => a.amountMinor - b.amountMinor);
    const cheapest = own[0];
    const open = own.some((p) => !p.lockReason);
    // 잠긴 서비스는 운영에서 '준비 중'으로만 보인다. 테스트 모드에서는 구현된 서비스에 한해 시험 주문 화면으로 이어진다.
    const tryable = !open && own.some((p) => canTestLocked(p, env().APP_MODE));
    return { open, tryable, href: code === 'kname' ? '/name' : `/s/${code}`, price: cheapest ? formatMoney(cheapest.amountMinor, cheapest.currency, locale) : null };
  };
  const bundles = products.filter((p) => p.kind === 'BUNDLE');

  return (
    <>
      {/* 첫 화면: 밤의 수묵 풍경 위에 이름 체험과 족자 */}
      <div className="on-night relative isolate overflow-hidden bg-ink">
        <InkScene className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-full w-full" />
        <Header night testMode={env().APP_MODE !== 'production'} />
        <main id="main" className="wrap pb-24 pt-12 sm:pt-16 lg:pb-32 lg:pt-20">
          <HeroTrial example={{ fullHangul: first.fullHangul, fullHanja: first.fullHanja, romanized: first.romanized }} exampleFor={EXAMPLE_FOR} price={price} />
        </main>
      </div>

      {/* 실제 생성 예시와 결과물 */}
      <section className="wrap py-20 lg:py-28" aria-labelledby="receive-title">
        <div className="max-w-[640px]">
          <h2 id="receive-title" className="text-[32px] leading-[1.15] tracking-[-0.02em] lg:text-[40px]">{t('home.receiveTitle')}</h2>
          <p className="mt-4 text-[17px] leading-7 text-fg-2">{t('home.receiveSub')}</p>
        </div>
        <div className="mt-12 grid gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="card overflow-hidden">
            <div className="border-b border-line px-6 py-5">
              <h3 className="text-[20px] leading-7">{t('home.receiveNames')}</h3>
              <p className="mt-1 text-[14px] leading-5 text-fg-2">{t('home.receiveNamesBody')}</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-start text-[14px]">
                <thead>
                  <tr className="text-fg-3">
                    <th scope="col" className="px-6 py-3 text-start font-normal">{t('home.colHangul')}</th>
                    <th scope="col" className="px-3 py-3 text-start font-normal">{t('home.colHanja')}</th>
                    <th scope="col" className="px-3 py-3 text-start font-normal">{t('home.colRoman')}</th>
                    <th scope="col" className="px-6 py-3 text-start font-normal">{t('home.colMeaning')}</th>
                  </tr>
                </thead>
                <tbody>
                  {example.candidates.slice(0, 5).map((c) => (
                    <tr key={c.rank} className="border-t border-line align-baseline">
                      <td className="whitespace-nowrap px-6 py-3 font-[family-name:var(--font-display)] text-[20px]" lang="ko">{c.fullHangul}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-[18px] text-fg-2" style={{ fontFamily: 'var(--font-hanja)' }} lang="ko-Hani">{c.fullHanja}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-fg-2" lang="en">{c.romanized}</td>
                      <td className="px-6 py-3 text-fg-2" lang="en">
                        {c.given.syllables.map((s) => (
                          <span key={s.hanja} className="block"><span className="me-2 text-fg" style={{ fontFamily: 'var(--font-hanja)' }} lang="ko-Hani">{s.hanja}</span>{s.definition.replace(/\s*\([^)]*\)/g, '').split(/[;,]/)[0]}</span>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="border-t border-line px-6 py-3 text-[13px] text-fg-3">{t('home.exampleCaption', { name: EXAMPLE_FOR })}</p>
          </div>
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-1">
            <div className="card flex items-center gap-6 p-6">
              <Seal name={first.fullHangul} size={96} className="shrink-0 -rotate-3" />
              <div>
                <h3 className="text-[20px] leading-7">{t('home.receiveSeal')}</h3>
                <p className="mt-1 text-[14px] leading-5 text-fg-2">{t('home.receiveSealBody')}</p>
              </div>
            </div>
            <div className="card flex items-center gap-6 p-6">
              <div className="hairline-gold flex h-[124px] w-[88px] shrink-0 flex-col items-center justify-between bg-hanji px-2 py-3" aria-hidden="true">
                <span className="text-[7px] tracking-[0.12em] text-fg-3">KOREA DNA</span>
                <span className="font-[family-name:var(--font-brush)] text-[30px] leading-none" lang="ko">{first.fullHangul}</span>
                <Seal name={first.fullHangul} size={22} />
              </div>
              <div>
                <h3 className="text-[20px] leading-7">{t('home.receiveCert')}</h3>
                <p className="mt-1 text-[14px] leading-5 text-fg-2">{t('home.receiveCertBody')}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 아홉 서비스: 아홉 폭 병풍 */}
      <section id="services" className="bg-raised py-20 lg:py-28" aria-labelledby="services-title">
        <div className="wrap">
          <div className="max-w-[640px]">
            <h2 id="services-title" className="text-[32px] leading-[1.15] tracking-[-0.02em] lg:text-[40px]">{t('home.servicesTitle')}</h2>
            <p className="mt-4 text-[17px] leading-7 text-fg-2">{t('home.servicesSub')}</p>
          </div>
        </div>
        <div className="mt-12 overflow-x-auto px-6 pb-4 md:px-10 [scrollbar-width:thin]">
          <ol className="mx-auto flex w-max snap-x border-y-[6px] border-ink bg-ink py-[2px] lg:w-full lg:max-w-[1120px]" style={{ gap: 2 }}>
            {SERVICE_CODES.map((code) => {
              const info = serviceInfo(code);
              const inner = (
                <>
                  <span className="vertical h-[188px] font-[family-name:var(--font-brush)] text-[52px] leading-none text-ink" lang="ko" aria-hidden="true">{t(`services.${code}.ko`).split('·').map((part) => <span key={part} className="block">{part}</span>)}</span>
                  <span className="mt-6 block text-[14px] font-medium leading-5">{t(`services.${code}.name`)}</span>
                  <span className="mt-1 block min-h-[60px] text-[13px] leading-5 text-fg-2">{t(`services.${code}.desc`)}</span>
                  <span className="tnum mt-4 block text-[13px] leading-5">
                    {info.open ? <span className="font-medium text-seal-deep">{info.price}</span> : info.tryable ? <span className="text-fg-2">{info.price}<span className="block text-fg-3">{t('common.testOnly')}</span></span> : <span className="text-fg-3">{t('common.openingSoon')}</span>}
                  </span>
                </>
              );
              return (
                <li key={code} className="screen-panel w-[148px] shrink-0 snap-start lg:w-auto lg:flex-1">
                  {info.open || info.tryable ? (
                    <Link href={info.href} className="block h-full px-4 pb-6 pt-8 transition-colors hover:bg-hanji">{inner}</Link>
                  ) : (
                    <div className="h-full px-4 pb-6 pt-8">{inner}</div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* 가격과 결과물 비교 */}
      <section id="pricing" className="wrap py-20 lg:py-28" aria-labelledby="pricing-title">
        <div className="max-w-[640px]">
          <h2 id="pricing-title" className="text-[32px] leading-[1.15] tracking-[-0.02em] lg:text-[40px]">{t('home.pricingTitle')}</h2>
          <p className="mt-4 text-[17px] leading-7 text-fg-2">{t('home.pricingSub')}</p>
        </div>
        <div className="mt-12 grid gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="card overflow-hidden">
            <table className="w-full text-[15px]">
              <thead>
                <tr className="align-bottom">
                  <th scope="col" className="px-6 py-5 text-start text-[14px] font-normal text-fg-3">{t('home.pricingFeature')}</th>
                  <th scope="col" className="w-[26%] px-3 py-5 text-start font-medium">{t('home.pricingFreeCol')}</th>
                  <th scope="col" className="w-[30%] px-6 py-5 text-start font-medium">
                    {t('home.pricingPaidCol')}
                    <span className="tnum mt-1 block font-[family-name:var(--font-display)] text-[28px] leading-none">{price}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {([
                  ['pf1', t('home.pf1Free'), t('home.pf1Paid')],
                  ['pf2', true, true],
                  ['pf3', false, true],
                  ['pf4', false, true],
                  ['pf5', false, true],
                  ['pf6', false, t('home.pf6Paid', { days: retainDays })],
                  ['pf7', t('home.pf7Value'), t('home.pf7Value')],
                ] as const).map(([key, free, paid]) => (
                  <tr key={key} className="border-t border-line">
                    <th scope="row" className="px-6 py-3 text-start font-normal text-fg-2">{t(`home.${key}`)}</th>
                    {[free, paid].map((v, i) => (
                      <td key={i} className={`py-3 ${i ? 'px-6' : 'px-3'}`}>
                        {v === true ? <Check size={18} strokeWidth={1.5} className="text-jade" aria-label="✓" />
                          : v === false ? <Minus size={18} strokeWidth={1.5} className="text-fg-3" aria-label="—" /> : v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="border-t border-line px-6 py-5">
              <Link href="/name" className="btn btn-primary w-full sm:w-auto">{t('home.cta')}</Link>
            </div>
          </div>
          <div>
            <h3 className="text-[20px] leading-7">{t('home.bundlesTitle')}</h3>
            <ul className="mt-4 border-t border-line">
              {bundles.map((b) => (
                <li key={b.productId} className="flex items-baseline justify-between gap-4 border-b border-line py-4">
                  <div>
                    <p className="font-medium">{t(`bundles.${b.productId}.name`)}</p>
                    <p className="mt-1 text-[13px] leading-5 text-fg-2">{t(`bundles.${b.productId}.desc`)}</p>
                  </div>
                  <div className="shrink-0 text-end">
                    <p className="tnum">{formatMoney(b.amountMinor, b.currency, locale)}</p>
                    {b.lockReason && <p className="mt-1 text-[13px] text-fg-3">{t('common.openingSoon')}</p>}
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-[13px] leading-5 text-fg-3">{t('home.bundlesNote')}</p>
          </div>
        </div>
      </section>

      {/* 이용 방법: 실제 순서가 있는 네 단계 */}
      <section id="how" className="on-night bg-ink py-20 text-night lg:py-28" aria-labelledby="how-title">
        <div className="wrap grid gap-12 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-20">
          <div>
            <h2 id="how-title" className="max-w-[520px] text-[32px] leading-[1.15] tracking-[-0.02em] lg:text-[40px]">{t('home.howTitle')}</h2>
            <ol className="mt-12 grid gap-x-12 gap-y-10 sm:grid-cols-2">
              {[1, 2, 3, 4].map((n) => (
                <li key={n} className="border-t border-line-night pt-5">
                  <span className="tnum font-[family-name:var(--font-display)] text-[28px] leading-none text-gold">{n}</span>
                  <h3 className="mt-4 font-[family-name:var(--font-sans)] text-[17px] font-medium leading-6">{t(`home.how${n}`)}</h3>
                  <p className="mt-2 text-[15px] leading-6 text-night-2">{t(`home.how${n}Body`)}</p>
                </li>
              ))}
            </ol>
          </div>
          <Scroll className="mx-auto hidden self-center lg:block" size="md" name={{ fullHangul: example.candidates[1]!.fullHangul, fullHanja: example.candidates[1]!.fullHanja, romanized: example.candidates[1]!.romanized }}
            label={t('home.scrollLabel', { hangul: example.candidates[1]!.fullHangul, hanja: example.candidates[1]!.fullHanja })} />
        </div>
      </section>

      {/* 질문과 개인정보 */}
      <section id="faq" className="wrap grid gap-12 py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:gap-20 lg:py-28" aria-labelledby="faq-title">
        <div>
          <h2 id="faq-title" className="text-[32px] leading-[1.15] tracking-[-0.02em] lg:text-[40px]">{t('home.faqTitle')}</h2>
          <div className="mt-10 border-s-2 border-jade ps-5">
            <h3 className="font-[family-name:var(--font-sans)] text-[17px] font-medium leading-6">{t('home.privacyTitle')}</h3>
            <p className="mt-2 text-[15px] leading-6 text-fg-2">{t('home.privacyBody')}</p>
          </div>
        </div>
        <div className="border-t border-line">
          {[1, 2, 3, 4, 5].map((n) => (
            <details key={n} className="group border-b border-line">
              <summary className="flex min-h-[64px] items-center justify-between gap-6 py-4 text-[17px] font-medium leading-6">
                {t(`home.faq${n}Q`)}
                <span className="relative h-4 w-4 shrink-0" aria-hidden="true">
                  <span className="absolute left-0 top-[7px] h-[1.5px] w-4 bg-fg" />
                  <span className="absolute left-[7px] top-0 h-4 w-[1.5px] bg-fg transition-transform duration-200 ease-[var(--ease-out)] group-open:scale-y-0" />
                </span>
              </summary>
              <p className="max-w-[640px] pb-6 text-[15px] leading-6 text-fg-2">{t(`home.faq${n}A`)}</p>
            </details>
          ))}
        </div>
      </section>
      <Footer />
    </>
  );
}
