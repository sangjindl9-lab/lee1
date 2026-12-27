// 선번장 계산 — 화면(index.html)과 검증 스크립트가 같이 쓴다
(function (root) {
  const HEX = {
    청: '#1f5fbf', 등: '#ee8a22', 녹: '#2e9b4f', 갈: '#8b5a2b', 회: '#8e9196', 백: '#ffffff',
    적: '#d63a3a', 흑: '#1c1c1c', 황: '#f0c419', 자: '#7b3fa0', 분홍: '#f29bb8', 연청: '#46c3d6',
    하늘: '#46c3d6', 청록: '#2fb5a8', 연등: '#f7b977',
  };

  const colorList = (db) => db.project.colors.split(',').map((s) => s.trim()).filter(Boolean);

  // 코어 번호 → 튜브 번호·튜브 색·심선 색·계열(IN/OUT)
  function fiber(db, core) {
    const p = db.project.perTube, cols = colorList(db);
    const t = Math.floor((core - 1) / p);
    return {
      tube: t + 1,
      tubeColor: cols[t % cols.length] || '',
      color: cols[((core - 1) % p) % cols.length] || '',
      group: core <= db.project.inCount ? 'IN' : 'OUT',
    };
  }

  // "1,25" "1-4, 9" → [1,25] [1,2,3,4,9]
  function parseCores(text, max) {
    const out = [];
    String(text).split(/[,\s·]+/).forEach((part) => {
      const m = part.match(/^(\d+)(?:[-~](\d+))?$/);
      if (!m) return;
      const a = Number(m[1]), b = Number(m[2] || m[1]);
      for (let c = Math.min(a, b); c <= Math.max(a, b); c++) if (c >= 1 && c <= max && !out.includes(c)) out.push(c);
    });
    return out;
  }

  // 회선이 지나는 구간(노드 순번 lo~hi)
  function span(db, k) {
    const a = db.nodes.findIndex((n) => n.id === k.from), b = db.nodes.findIndex((n) => n.id === k.to);
    if (a < 0 || b < 0 || a === b) return null;
    return { lo: Math.min(a, b), hi: Math.max(a, b) };
  }

  function circuitName(db, k) {
    if (k.name) return k.name;
    const f = db.nodes.find((n) => n.id === k.from), t = db.nodes.find((n) => n.id === k.to);
    return (f ? f.name : '?') + ' → ' + (t ? t.name : '?');
  }

  // 노드 i의 IN측(i-1↔i 구간)·OUT측(i↔i+1 구간)에서 이 코어를 쓰는 회선
  function sideCircuits(db, i, core) {
    const inK = [], outK = [];
    db.circuits.forEach((k) => {
      if (!k.cores.includes(core)) return;
      const s = span(db, k);
      if (!s) return;
      if (s.lo < i && i <= s.hi) inK.push(k);
      if (s.lo <= i && i < s.hi) outK.push(k);
    });
    return { inK, outK };
  }

  // 이 노드에서 회선 k에 물린 장비 포트 이름 ("L2 스위치 P3"). 물린 포트가 없으면 그냥 "장비"
  function portLabel(node, k) {
    const out = [];
    (node.equip || []).forEach((e) => {
      const ps = e.ports.filter((p) => p.circuit === k.id).map((p) => p.name);
      if (ps.length) out.push(e.name + ' ' + ps.join('·'));
    });
    return out.join(', ') || '장비';
  }

  // lo~hi 구간에서 비어 있는 코어 중 IN 계열 1개 + OUT 계열 1개 (같은 순번끼리 우선)
  function suggestCores(db, lo, hi) {
    const used = new Set(), total = db.project.cores, inN = db.project.inCount;
    db.circuits.forEach((k) => {
      const s = span(db, k);
      if (s && Math.max(s.lo, lo) < Math.min(s.hi, hi)) k.cores.forEach((c) => used.add(c));
    });
    for (let c = 1; c <= inN && inN + c <= total; c++) if (!used.has(c) && !used.has(inN + c)) return [c, inN + c];
    const free = [];
    for (let c = 1; c <= total && free.length < 2; c++) if (!used.has(c)) free.push(c);
    return free;
  }

  // 노드 한 곳의 선번장(코어별 한 줄)
  function sheet(db, i) {
    const node = db.nodes[i], total = db.project.cores;
    const hasIn = i > 0, hasOut = i < db.nodes.length - 1;
    const patch = (node.passMode || db.project.passMode) === 'patch';
    const rows = [];
    let inSeq = 0, outSeq = 0;
    for (let core = 1; core <= total; core++) {
      const { inK, outK } = sideCircuits(db, i, core);
      const a = inK[0], b = outK[0];
      let role = 'spare';
      if (a && b && a === b) role = (a.drops || []).includes(node.id) ? 'drop' : 'pass';
      else if (a && b) role = 'both';
      else if (a) role = 'end';
      else if (b) role = 'start';
      const termIn = hasIn && (patch || role === 'end' || role === 'drop' || role === 'both');
      const termOut = hasOut && (patch || role === 'start' || role === 'drop' || role === 'both');
      const inPort = termIn ? (patch ? core : ++inSeq) : null;
      const outPort = termOut ? (patch ? core : ++outSeq) : null;
      let conn;
      if (role === 'pass') conn = patch ? '점퍼 IN ' + inPort + ' ↔ OUT ' + outPort : '직통 융착';
      else if (role === 'drop') conn = 'IN ' + inPort + ' → ' + portLabel(node, a) + ' → OUT ' + outPort;
      else if (role === 'end') conn = 'IN ' + inPort + ' → ' + portLabel(node, a);
      else if (role === 'start') conn = 'OUT ' + outPort + ' → ' + portLabel(node, b);
      else if (role === 'both') conn = 'IN ' + inPort + ' → ' + portLabel(node, a) + ' / OUT ' + outPort + ' → ' + portLabel(node, b);
      else conn = !patch && hasIn && hasOut ? '직통 융착 (예비)' : '예비';
      const names = [];
      [a, b].forEach((k) => { if (k && !names.includes(circuitName(db, k))) names.push(circuitName(db, k)); });
      rows.push({
        core, ...fiber(db, core), role, inPort, outPort, conn,
        circuit: names.join(' / '), kIn: a || null, kOut: b || null,
        conflict: inK.length > 1 || outK.length > 1,
        note: ((db.notes || {})[node.id] || {})[core] || '',
      });
    }
    return { node, hasIn, hasOut, patch, rows };
  }

  // 같은 구간에서 한 코어를 두 회선이 쓰는 경우, 코어가 비어 있는 회선
  function problems(db) {
    const list = [];
    db.circuits.forEach((k) => {
      if (!span(db, k)) list.push(circuitName(db, k) + ': 시작·끝 노드를 확인하세요');
      else if (!k.cores.length) list.push(circuitName(db, k) + ': 코어 번호가 정해지지 않았습니다');
    });
    for (let x = 0; x < db.circuits.length; x++) for (let y = x + 1; y < db.circuits.length; y++) {
      const A = db.circuits[x], B = db.circuits[y], sa = span(db, A), sb = span(db, B);
      if (!sa || !sb || Math.max(sa.lo, sb.lo) >= Math.min(sa.hi, sb.hi)) continue;
      const dup = A.cores.filter((c) => B.cores.includes(c));
      if (dup.length) list.push('코어 ' + dup.join(', ') + ': ' + circuitName(db, A) + ' 와 ' + circuitName(db, B) + ' 가 같은 구간에서 겹칩니다');
    }
    return list;
  }

  const api = { HEX, colorList, fiber, parseCores, span, circuitName, sideCircuits, portLabel, suggestCores, sheet, problems };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Core = api;
})(this);
