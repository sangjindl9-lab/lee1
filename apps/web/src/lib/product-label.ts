// 상품 이름 표시: 묶음은 묶음 이름, 단품은 서비스 이름(+등급).
type T = (key: string) => string;
export function productLabel(t: T, p: { productId: string; kind: string; serviceCode: string | null; tier?: string | null }): string {
  if (p.kind === 'BUNDLE') return t(`bundles.${p.productId}.name`);
  const svc = p.serviceCode ?? p.productId;
  const name = svc === 'kface' ? 'K-FACE' : svc === 'kpalm' ? 'K-PALM' : t(`services.${svc}.name`);
  const tier = p.tier === 'basic' ? t('svc.tierBasic') : p.tier === 'premium' ? t('svc.tierPremium') : '';
  return tier ? `${name} ${tier}` : name;
}
