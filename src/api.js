import { startDemo } from './demo.js';

export const DEMO = import.meta.env.MODE === 'demo';

export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 저장소를 못 쓰는 환경 */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* 무시 */ } },
};

function getToken() {
  let t = store.get('eum_token');
  if (!t) {
    const a = new Uint8Array(16); crypto.getRandomValues(a);
    t = Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
    store.set('eum_token', t);
  }
  return t;
}

// onMsg: 서버가 보낸 메시지, onStatus: 연결 상태(true/false)
export function connect(onMsg, onStatus) {
  const token = getToken();
  if (DEMO) {
    const core = startDemo();
    const s = core.connect((m) => setTimeout(() => onMsg(JSON.parse(JSON.stringify(m))), 0), { ip: '체험판', ua: navigator.userAgent });
    s.recv({ t: 'hello', token });
    onStatus(true);
    return { refresh: () => s.recv({ t: 'hello', token }), send: (m) => s.recv(m.t === 'hello' ? { ...m, token } : m), reset: () => { store.del('eum_token'); store.del('eum_demo_db'); } };
  }
  // 휴대폰에서 앱을 내렸다 올리면 연결이 끊긴 줄 모르고 멈춰 있는 경우가 있어,
  // 주기적으로 신호(ping)를 보내 답이 없으면 새로 연결하고, 새로 연결하면 서버가 최신 정보를 다시 보낸다.
  let ws; let closed = false; let retry = 0; let lastMsg = Date.now(); let timer = 0;
  const open = () => {
    clearTimeout(timer);
    const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws = sock;
    sock.onopen = () => { if (ws !== sock) return; retry = 0; lastMsg = Date.now(); onStatus(true); sock.send(JSON.stringify({ t: 'hello', token })); };
    sock.onmessage = (e) => { if (ws !== sock) return; lastMsg = Date.now(); try { const m = JSON.parse(e.data); if (m.t !== 'pong') onMsg(m); } catch { /* 무시 */ } };
    sock.onclose = () => { if (ws !== sock) return; onStatus(false); if (!closed) timer = setTimeout(open, Math.min(8000, 800 * 2 ** retry++)); };
  };
  // 기존 연결을 버리고 즉시 새로 연결(새로고침)
  const reopen = () => { if (closed) return; const old = ws; ws = null; try { old && old.close(); } catch { /* 무시 */ } onStatus(false); retry = 0; open(); };
  open();
  setInterval(() => {
    if (closed || document.visibilityState === 'hidden' || !ws) return;
    if (ws.readyState === 1) { if (Date.now() - lastMsg > 45e3) reopen(); else ws.send('{"t":"ping"}'); }
    else if (ws.readyState === 3) reopen();
  }, 20e3);
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 5e3) reopen(); // 5초 넘게 나갔다 오면 새로 연결
  });
  window.addEventListener('online', () => reopen());
  window.__eumResume = () => reopen(); // 앱(네이티브)이 다시 화면에 올라올 때 호출
  return {
    send: (m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m.t === 'hello' ? { ...m, token } : m)); },
    refresh: reopen,
    reset: () => { closed = true; store.del('eum_token'); ws && ws.close(); },
  };
}
