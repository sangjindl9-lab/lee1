import { cancelSubscription, recheckSubscription, refundSubscription } from "../actions";
import { ActionButton } from "../ActionButton";

const LIVE = new Set(["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_ON_HOLD", "SUBSCRIPTION_STATE_PAUSED"]);

/** 구독 한 건에 대한 관리자 작업 (Google Play API 호출) */
export default function SubActions({ id, state }: { id: string; state: string }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      <ActionButton action={recheckSubscription.bind(null, id)} label="Google에서 다시 확인" />
      {LIVE.has(state) && (
        <ActionButton
          action={cancelSubscription.bind(null, id)}
          label="자동갱신 해지"
          confirmText="이 구독의 자동 갱신을 멈출까요? 이미 결제한 기간까지는 계속 쓸 수 있습니다."
        />
      )}
      {(LIVE.has(state) || state === "SUBSCRIPTION_STATE_CANCELED") && (
        <ActionButton
          action={refundSubscription.bind(null, id)}
          label="전액 환불·즉시 종료"
          tone="danger"
          confirmText="Google Play로 최근 결제 금액을 전액 환불하고 구독을 바로 끝냅니다. 되돌릴 수 없습니다. 진행할까요?"
        />
      )}
    </span>
  );
}
