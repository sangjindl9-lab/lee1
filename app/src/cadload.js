// 도면 파일을 Worker 에서 읽는다. Worker 를 못 쓰는 환경(아주 오래된 WebView)이면 화면에서 직접 읽는다.
import { parseDrawing } from './cadparse.js';

let worker = null;
let seq = 0;
const waiting = new Map();

function ensureWorker() {
  if (worker) return worker;
  worker = new Worker('cad.worker.js', { type: 'module' });
  worker.onmessage = (e) => {
    const m = e.data;
    const w = waiting.get(m.id);
    if (!w) return;
    if (m.progress != null) { w.onProgress && w.onProgress(m.progress); return; }
    waiting.delete(m.id);
    if (m.ok) w.resolve(m.result); else w.reject(new Error(m.error));
  };
  worker.onerror = (e) => {
    // Worker 자체가 안 뜨면 다음 호출부터는 화면에서 직접 읽는다.
    console.warn('도면 Worker 오류', e.message || e);
    for (const [, w] of waiting) w.reject(Object.assign(new Error('worker'), { workerFailed: true }));
    waiting.clear();
    worker = null;
  };
  return worker;
}

/**
 * @param {Uint8Array} bytes
 * @param {string} name 파일 이름(.dxf/.dwg)
 * @param {(p:number)=>void} onProgress 0~1
 */
export async function loadDrawing(bytes, name, onProgress) {
  const w = (() => { try { return ensureWorker(); } catch { return null; } })();
  if (w) {
    const id = ++seq;
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    try {
      const result = await new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject, onProgress });
        w.postMessage({ id, bytes: copy, name }, [copy]);
      });
      return result;
    } catch (e) {
      if (!e.workerFailed) throw e;
      // 아래 화면 직접 읽기로 이어 간다.
    }
  }
  return parseDrawing(bytes, name, onProgress || (() => {}));
}
