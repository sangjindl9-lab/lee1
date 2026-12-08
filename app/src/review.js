// 구글 플레이 인앱 리뷰 — 문서를 열거나 저장하는 데 성공했을 때만 안드로이드 쪽에 알린다.
// 횟수 세기·60일 쿨다운·실제 리뷰 화면은 안드로이드(EumReview 플러그인)가 맡는다.
import { Capacitor, registerPlugin } from '@capacitor/core';

const native = Capacitor.isNativePlatform() ? registerPlugin('EumReview') : null;

/** 핵심 동작 성공. 실패해도 앱 동작에는 영향이 없다. */
export function noteSuccess() {
  if (!native) return;
  try { native.success().catch(() => {}); } catch (e) { /* 리뷰는 조용히 넘어간다 */ }
}
