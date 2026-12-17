// 무료 미리보기: 결제 없이 엔진 계산의 일부만 보여준다. 언어 모델을 부르지 않고 DB 에 결과를 만들지 않는다.
import { SPECS, computeService, parseServiceInput, type ServiceCode } from '@kdna/engines/services';
import { OrderError } from './orders';
import { buildReport, type Report } from './reports';

export function previewReport(code: ServiceCode, raw: unknown, locale: string, today = new Date().toISOString().slice(0, 10)): Report {
  if (!SPECS[code]?.freePreview || code === 'kname') throw new OrderError('invalid_state', 'no free preview');
  const input = parseServiceInput(code, raw);
  return buildReport(code, 'basic', computeService(code, input, today), locale, 'free', { provider: 'engine', model: 'none', isTestDouble: false });
}
