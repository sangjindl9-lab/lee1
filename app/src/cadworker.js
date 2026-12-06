// 도면 읽기 전용 Worker: DWG/DXF 해석과 기하·스냅 만들기를 메인 화면 밖에서 한다.
// 메인 스레드는 파일 바이트만 넘기고 진행률을 받아 로딩 표시를 부드럽게 돌린다.
import { parseDrawing } from './cadparse.js';

self.onmessage = async (e) => {
  const { id, bytes, name } = e.data;
  try {
    const result = await parseDrawing(new Uint8Array(bytes), name, (p) => self.postMessage({ id, progress: p }));
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
};
