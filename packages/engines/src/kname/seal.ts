// 도장(인장) 배치 계산. 전통 인장처럼 위→아래, 오른쪽→왼쪽으로 읽는다.
// 3글자 이름은 넷째 칸에 "인"(印: 도장이라는 뜻)을 넣어 2×2 를 채운다. 실제 글꼴 렌더링은 화면(CSS)·워커(SVG 경로)에서 한다.
export type SealCell = { ch: string; col: number; row: number };
export type SealLayout = { cols: number; rows: number; cells: SealCell[] };

export function sealLayout(fullHangul: string): SealLayout {
  const chars = [...fullHangul];
  if (chars.length <= 2) {
    return { cols: 1, rows: 2, cells: chars.map((ch, i) => ({ ch, col: 0, row: i })) };
  }
  const four = chars.length === 3 ? [...chars, '인'] : chars.slice(0, 4);
  // 오른쪽 열(col=1)이 먼저.
  return {
    cols: 2, rows: 2,
    cells: [
      { ch: four[0]!, col: 1, row: 0 }, { ch: four[1]!, col: 1, row: 1 },
      { ch: four[2]!, col: 0, row: 0 }, { ch: four[3]!, col: 0, row: 1 },
    ],
  };
}
