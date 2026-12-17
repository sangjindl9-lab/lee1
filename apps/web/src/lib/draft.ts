// 입력 보존: 이전 단계로 돌아가도 값이 남도록 이 탭의 sessionStorage 에만 둔다. 주소(URL)에는 넣지 않는다.
export type KNameDraft = {
  originalName: string;
  pronunciation?: string;
  themes?: string[];
  vibe?: string | null;
  style?: 'f' | 'm' | 'n';
  surname?: string;
  length?: 2 | 3;
  birthDate?: string | null;
};
const KEY = 'kdna.kname.draft';

export function loadDraft(): KNameDraft | null {
  try {
    const v = sessionStorage.getItem(KEY);
    return v ? (JSON.parse(v) as KNameDraft) : null;
  } catch {
    return null;
  }
}
export function saveDraft(d: KNameDraft): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...(loadDraft() ?? {}), ...d }));
  } catch {
    /* 저장소를 쓸 수 없으면 화면 상태로만 유지 */
  }
}
