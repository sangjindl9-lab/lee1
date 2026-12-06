// 이음챗 저장소 — db.json 을 안전하게 읽고 쓴다.
// - 쓰기: 임시 파일 → fsync → rename → 폴더 fsync (중간에 꺼져도 db.json 은 이전 또는 새 내용 중 하나로 남는다)
// - 동시에 두 번 쓰지 않도록 저장을 한 줄로 세운다(serialize)
// - 주기 백업: backups/db-YYYYMMDD-HHMMSS.json, 쓰고 나서 다시 읽어 검증, 개수 제한
// - 읽기 상태를 구분한다: ok / missing / parse / permission / schema / read
// - 읽기에 실패했을 때 빈 DB 로 조용히 시작하지 않는다(백업 복구 → 그래도 안 되면 시작 중단).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const SCHEMA_KEYS = ['users'];

export function validateSchema(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return '최상위가 객체가 아닙니다.';
  for (const k of SCHEMA_KEYS) if (!d[k] || typeof d[k] !== 'object' || Array.isArray(d[k])) return `${k} 항목이 올바르지 않습니다.`;
  for (const k of ['talks', 'posts', 'reports', 'ledger', 'orders']) if (d[k] !== undefined && !Array.isArray(d[k])) return `${k} 항목이 배열이 아닙니다.`;
  return '';
}

const stamp = (t = Date.now()) => new Date(t).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

async function fsyncPath(p, flags = 'r') {
  let fh;
  try { fh = await fsp.open(p, flags); await fh.sync(); } catch { /* 일부 파일시스템은 폴더 fsync 를 지원하지 않는다 */ } finally { await fh?.close().catch(() => {}); }
}

async function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const fh = await fsp.open(tmp, 'w');
  try { await fh.writeFile(text, 'utf8'); await fh.sync(); } finally { await fh.close(); }
  await fsp.rename(tmp, file);
  await fsyncPath(path.dirname(file));
}

function classify(e) {
  if (e?.code === 'ENOENT') return 'missing';
  if (e?.code === 'EACCES' || e?.code === 'EPERM') return 'permission';
  return 'read';
}

// 동기 읽기(서버 시작 시 한 번). { state, data, error, from }
export function readDbFile(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return { state: classify(e), error: e.message }; }
  if (!text.trim()) return { state: 'parse', error: '파일이 비어 있습니다.' };
  let data;
  try { data = JSON.parse(text); } catch (e) { return { state: 'parse', error: e.message }; }
  const bad = validateSchema(data);
  if (bad) return { state: 'schema', error: bad };
  return { state: 'ok', data, from: file };
}

export function createStorage({ dir, file = 'db.json', keepBackups = 48, backupEveryMin = 60, debounceMs = 1000, allowEmpty = false, log = console.log } = {}) {
  if (!dir) throw new Error('DATA_DIR 이 지정되지 않았습니다.');
  const DB_FILE = path.join(dir, file);
  const BK_DIR = path.join(dir, 'backups');
  const st = {
    dir, file: DB_FILE, loadState: 'unloaded', loadError: '', recoveredFrom: '',
    lastSaveAt: 0, lastSaveMs: 0, lastError: '', lastErrorAt: 0, saves: 0, failures: 0, pending: false,
    lastBackupAt: 0, lastBackup: '', backupError: '', bytes: 0,
  };
  let getDb = () => null;
  let chain = Promise.resolve();
  let timer = null;
  let closed = false;

  function checkDir() {
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(BK_DIR, { recursive: true });
    const probe = path.join(dir, `.write-test-${process.pid}`);
    fs.writeFileSync(probe, 'ok'); fs.unlinkSync(probe); // 쓰기 권한 확인
  }

  function listBackups() {
    try { return fs.readdirSync(BK_DIR).filter((f) => /^db-\d{8}-\d{6}.*\.json$/.test(f)).sort().reverse(); } catch { return []; }
  }

  // 반환: { state, data, recoveredFrom } — 시작을 막아야 하면 throw
  function load() {
    checkDir();
    const r = readDbFile(DB_FILE);
    st.loadState = r.state; st.loadError = r.error || '';
    if (r.state === 'ok') return { state: 'ok', data: r.data };
    if (r.state === 'permission' || r.state === 'read') {
      throw new Error(`DB 파일을 읽을 수 없습니다(${r.state}): ${r.error}. 데이터 보호를 위해 시작을 중단합니다.`);
    }
    const backups = listBackups();
    if (r.state === 'missing' && !backups.length) {
      // 처음 실행: 파일도 백업도 없다 → 새 DB 로 시작해도 잃을 것이 없다.
      log(`DB 파일이 없어 새로 시작합니다: ${DB_FILE}`);
      return { state: 'missing', data: undefined };
    }
    // 손상(parse/schema) 또는 파일만 사라짐 → 가장 최근의 정상 백업으로 복구
    if (r.state !== 'missing') {
      const keep = `${DB_FILE}.corrupt-${stamp()}`;
      try { fs.copyFileSync(DB_FILE, keep); log(`손상된 DB 를 보관했습니다: ${keep}`); } catch { /* 무시 */ }
    }
    for (const b of backups) {
      const rb = readDbFile(path.join(BK_DIR, b));
      if (rb.state === 'ok') {
        st.recoveredFrom = b;
        log(`경고: DB(${r.state}: ${r.error}) → 백업 ${b} 으로 복구합니다.`);
        return { state: 'recovered', data: rb.data, recoveredFrom: b };
      }
    }
    if (allowEmpty) { log(`경고: DB(${r.state}) 복구 불가, ALLOW_EMPTY_DB=1 이므로 빈 DB 로 시작합니다.`); return { state: 'empty-allowed', data: undefined }; }
    throw new Error(`DB(${r.state}: ${r.error}) 를 읽지 못했고 쓸 수 있는 백업도 없습니다. 빈 DB 로 덮어쓰지 않도록 시작을 중단합니다. (의도한 경우에만 ALLOW_EMPTY_DB=1)`);
  }

  async function doSave() {
    const db = getDb();
    if (!db) return;
    const t0 = Date.now();
    const text = JSON.stringify(db);
    await writeAtomic(DB_FILE, text);
    st.lastSaveAt = Date.now(); st.lastSaveMs = st.lastSaveAt - t0; st.saves += 1; st.bytes = text.length; st.lastError = '';
  }

  // 지금 바로 저장(이전 저장이 끝난 뒤 실행). 실패하면 reject.
  function saveNow() {
    if (timer) { clearTimeout(timer); timer = null; }
    st.pending = false;
    const p = chain.then(doSave).catch((e) => {
      st.failures += 1; st.lastError = e.message; st.lastErrorAt = Date.now();
      log(`DB 저장 실패: ${e.message}`);
      throw e;
    });
    chain = p.catch(() => {});
    return p;
  }

  // 잠시 모았다가 저장(일반 작업용)
  function schedule() {
    if (closed || timer) return;
    st.pending = true;
    timer = setTimeout(() => { timer = null; saveNow().catch(() => {}); }, debounceMs);
    timer.unref?.();
  }

  async function backup(reason = 'periodic') {
    try {
      await chain; // 진행 중인 저장이 끝난 다음
      if (!fs.existsSync(DB_FILE)) return '';
      const name = `db-${stamp()}${reason === 'periodic' ? '' : `-${reason}`}.json`;
      const dest = path.join(BK_DIR, name);
      await fsp.copyFile(DB_FILE, dest);
      await fsyncPath(dest);
      const chk = readDbFile(dest); // 다시 읽어 검증
      if (chk.state !== 'ok') { await fsp.unlink(dest).catch(() => {}); throw new Error(`백업 검증 실패(${chk.state})`); }
      st.lastBackupAt = Date.now(); st.lastBackup = name; st.backupError = '';
      const all = listBackups();
      for (const old of all.slice(keepBackups)) await fsp.unlink(path.join(BK_DIR, old)).catch(() => {});
      return name;
    } catch (e) { st.backupError = e.message; log(`백업 실패: ${e.message}`); return ''; }
  }

  let bkTimer = null;
  function start(getter) {
    getDb = getter;
    if (backupEveryMin > 0) { bkTimer = setInterval(() => backup(), backupEveryMin * 60e3); bkTimer.unref?.(); }
  }

  async function close() {
    closed = true;
    if (bkTimer) clearInterval(bkTimer);
    await saveNow();
  }

  const healthy = () => (st.loadState === 'ok' || st.loadState === 'missing' || st.loadState === 'recovered' || st.loadState === 'empty-allowed')
    && !(st.lastError && Date.now() - st.lastErrorAt < 120e3);

  return { load, start, save: schedule, saveNow, backup, close, listBackups, healthy, status: () => ({ ...st, backups: listBackups().length, healthy: healthy() }) };
}
