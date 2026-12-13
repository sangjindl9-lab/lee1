/*
 * 이음과 문서 — 엑셀(xlsx · xlsm · 구형 xls · csv) 보기·편집·저장 화면.
 * 편집: 셀 값·수식, 셀 서식, 행·열 추가·삭제, 정렬, 필터(보기 전용), 찾기·바꾸기, 그림·도형.
 * 읽기/쓰기: ExcelJS, 표시 형식: SSF, 수식 재계산: fast-formula-parser, 구형 xls 변환: SheetJS (모두 eum/lib, 필요할 때 불러온다).
 */
(function () {
  'use strict';
  const { native, toast, remember, el, blobToB64, b64ToBytes, progressBox, ask, choose, checklist, findBar } = window.EumShell;
  const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const CHUNK = 150;            // 한 번에 그리는 행 수
  const EPOCH = Date.UTC(1899, 11, 30);

  const S = { wb: null, ws: null, uri: null, name: '', kind: 'xlsx', dirty: false, edit: false, sel: null, range: null, rangeMode: false, filter: null, hits: [], undo: [], confirmed: false, tds: new Map(), rendered: 0, rows: 0, cols: 0, covered: null, zoom: 1, shapes: [], keep: null, rev: 0, changedAt: 0, delim: ',' };
  let root, grid, wrap, table, tbody, fxAddr, fxInput, tabs, titleEl, modeBtn, menu, loading, layer, find, tools, rangeBtn, filterBtn;

  // ── 라이브러리 ────────────────────────────────────────────
  let libs = null;
  function loadLibs() {
    if (libs) return libs;
    const one = (src) => new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = () => reject(new Error(src + tr(' 불러오기 실패')));
      document.head.append(s);
    });
    libs = Promise.all(['eum/lib/exceljs.min.js', 'eum/lib/ssf.js', 'eum/lib/formula-parser.min.js', 'eum/lib/jszip.min.js'].map(one));
    return libs;
  }

  // ── 이름 정의·외부 연결 보존 ───────────────────────────────
  // 옛 내역서에는 이름 정의가 수천 개 들어 있는 경우가 있고, ExcelJS 는 이를 읽다가 메모리를 다 써 앱이 죽는다.
  // 그래서 열 때는 workbook.xml 에서 <definedNames>·<externalReferences> 를 떼어 두고, 저장할 때 원본 그대로 다시 붙인다.
  const NAMES_RE = /<definedNames>[\s\S]*?<\/definedNames>/;
  const EXTREF_RE = /<externalReferences>[\s\S]*?<\/externalReferences>/;
  const WB_XML = 'xl/workbook.xml', WB_RELS = 'xl/_rels/workbook.xml.rels', CTYPES = '[Content_Types].xml';

  const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  /** <x:workbook xmlns:x=…> 처럼 접두어를 붙여 쓴 XML 을 ExcelJS 가 읽는 기본 네임스페이스 형태로 바꾼다. 바뀐 게 없으면 null */
  function unprefix(xml) {
    const m = xml.match(new RegExp(`xmlns:([A-Za-z_]\\w*)="${MAIN_NS}"`));
    if (!m || xml.includes(`xmlns="${MAIN_NS}"`)) return null;
    const p = m[1];
    return xml.replace(m[0], `xmlns="${MAIN_NS}"`).replace(new RegExp(`<(/?)${p}:`, 'g'), '<$1');
  }

  /** workbook.xml 의 <sheet> 이름을 순서대로 */
  // (원본과 ExcelJS 가 &amp;·&apos; 등을 다르게 이스케이프할 수 있어 풀어서 비교한다)
  const unescapeXml = (s) => s.replace(/&(amp|lt|gt|quot|apos|#(\d+));/g, (m, k, d) => d ? String.fromCharCode(+d) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[k]);
  const sheetNames = (xml) => [...xml.matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((m) => unescapeXml(m[1]));

  /** 시트 이름 → 시트 부품 경로 (workbook.xml 과 그 rels 로) */
  async function sheetPaths(zip, xml) {
    const rels = await zip.file(WB_RELS).async('string');
    const target = {};
    for (const m of rels.matchAll(/<Relationship\b[^>]*\/>/g)) {
      const id = (m[0].match(/\bId="([^"]+)"/) || [])[1], t = (m[0].match(/\bTarget="([^"]+)"/) || [])[1];
      if (id && t) target[id] = t.startsWith('/') ? t.slice(1) : 'xl/' + t;
    }
    const out = {};
    for (const m of xml.matchAll(/<sheet\b[^>]*\bname="([^"]*)"[^>]*\br:id="([^"]+)"/g)) out[unescapeXml(m[1])] = target[m[2]];
    return out;
  }
  const relsOf = (part) => part.replace(/([^/]+)$/, '_rels/$1.rels');
  const DRAW_DIRS = ['xl/drawings/', 'xl/charts/', 'xl/media/', 'xl/embeddings/'];

  /** 떼어 낸 부분을 S.keep 에 두고, 가벼워진 파일 바이트를 돌려준다 */
  async function detach(bytes) {
    S.keep = null;
    const zip = await JSZip.loadAsync(bytes);
    if (!zip.file(WB_XML)) throw new Error(tr('지원하지 않는 엑셀 파일 구조입니다.'));
    let xml = await zip.file(WB_XML).async('string');
    // 일부 생성 도구가 만든 파일(접두어 네임스페이스)은 그대로 읽으면 "reading 'sheets'" 오류가 난다
    // 같은 도구는 시트 관계(rels)의 Target 도 "/xl/…" 절대 경로로 쓰는데, ExcelJS 는 "../…" 상대 경로만 알아본다.
    // workbook.xml 이 접두어형일 때만 나머지 xml 도 검사한다(큰 시트 xml 을 괜히 문자열로 읽지 않게).
    const prefixed = unprefix(xml);
    let fixed = prefixed != null;
    if (fixed) xml = prefixed;
    for (const p of Object.keys(zip.files)) {
      if (zip.files[p].dir || p === WB_XML || !p.startsWith('xl/') || p.startsWith('xl/externalLinks/')) continue;
      let u = null;
      if (p.startsWith('xl/worksheets/_rels/')) {
        const s = await zip.file(p).async('string');
        if (s.includes('Target="/xl/')) u = s.replace(/Target="\/xl\//g, 'Target="../');
      } else if (prefixed != null && p.endsWith('.xml')) u = unprefix(await zip.file(p).async('string'));
      if (u == null) continue;
      fixed = true;
      zip.file(p, u);
    }
    // 그림·도형·차트: ExcelJS 는 이해하지 못해 저장할 때 버리므로, 시트에서 떼어 두고 저장할 때 원본 그대로 붙인다.
    const drawings = {};
    for (const [name, part] of Object.entries(await sheetPaths(zip, xml))) {
      const relsFile = zip.file(relsOf(part));
      if (!relsFile) continue;
      const rels = await relsFile.async('string');
      const rel = (rels.match(/<Relationship\b[^>]*Type="[^"]*\/drawing"[^>]*\/>/) || [])[0];
      if (!rel) continue;
      const id = rel.match(/\bId="([^"]+)"/)[1], t = rel.match(/\bTarget="([^"]+)"/)[1];
      const path = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\.\//, '');
      if (!zip.file(path)) continue;
      const drels = zip.file(relsOf(path));
      drawings[name] = { path, xml: await zip.file(path).async('string'), rels: drels ? await drels.async('string') : '' };
      zip.file(relsOf(part), rels.replace(rel, ''));
      zip.file(part, (await zip.file(part).async('string')).replace(new RegExp(`<drawing\\b[^>]*r:id="${id}"[^>]*/>`), ''));
      fixed = true;
    }
    const names = (xml.match(NAMES_RE) || [''])[0], extRefs = (xml.match(EXTREF_RE) || [''])[0];
    const keep = { names, extRefs, drawings, sheetNames: sheetNames(xml), parts: {}, rels: '', types: '' };
    const hasDraw = Object.keys(drawings).length > 0;
    if (extRefs || hasDraw) {
      keep.rels = await zip.file(WB_RELS).async('string');
      keep.types = await zip.file(CTYPES).async('string');
      for (const p of Object.keys(zip.files)) {
        if (zip.files[p].dir) continue;
        if (p.startsWith('xl/externalLinks/') || (hasDraw && DRAW_DIRS.some((d) => p.startsWith(d)))) keep.parts[p] = await zip.file(p).async('uint8array');
      }
      // 그림(media)을 남겨 두면 ExcelJS 가 자기 식으로 다시 써서 겹치므로 통째로 뺀다
      for (const p of Object.keys(keep.parts)) if (!p.startsWith('xl/externalLinks/')) zip.remove(p);
    }
    if (names || extRefs || hasDraw) S.keep = keep;
    if (!fixed && !names && !extRefs) return bytes;
    zip.file(WB_XML, xml.replace(NAMES_RE, '').replace(EXTREF_RE, ''));
    return zip.generateAsync({ type: 'uint8array' });
  }

  /** ExcelJS 가 쓴 파일에 떼어 둔 이름 정의·외부 연결·그림을 되돌린다 */
  async function reattach(buf) {
    const keep = S.keep;
    if (!keep) return buf;
    const zip = await JSZip.loadAsync(buf);
    let xml = (await zip.file(WB_XML).async('string')).replace(NAMES_RE, '').replace(EXTREF_RE, '');
    let extRefs = keep.extRefs;
    let types = await zip.file(CTYPES).async('string'), addT = '';
    for (const [p, data] of Object.entries(keep.parts)) zip.file(p, data);
    if (extRefs) {
      // 외부 연결 부품과 관계(rels)·콘텐츠 형식을 되살린다. 관계 ID 는 ExcelJS 가 쓴 것과 겹치지 않게 새로 붙인다.
      const relRe = /<Relationship\b[^>]*Target="[^"]*externalLinks\/[^"]*"[^>]*\/>/g;
      let rels = await zip.file(WB_RELS).async('string'), add = '', n = 0;
      for (const rel of keep.rels.match(relRe) || []) {
        const oldId = (rel.match(/\bId="([^"]+)"/) || [])[1];
        const newId = 'rIdExt' + (++n);
        add += rel.replace(/\bId="[^"]+"/, `Id="${newId}"`);
        extRefs = extRefs.replace(new RegExp(`r:id="${oldId}"`, 'g'), `r:id="${newId}"`);
      }
      zip.file(WB_RELS, rels.replace('</Relationships>', add + '</Relationships>'));
    }
    const paths = await sheetPaths(zip, xml);
    for (const [name, d] of Object.entries(keep.drawings)) {
      const part = paths[name];
      if (!part) continue;
      if (d.doc) d.xml = new XMLSerializer().serializeToString(d.doc); // 편집한 도형·그림 반영
      if (!types.includes(`PartName="/${d.path}"`)) addT += `<Override PartName="/${d.path}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`;
      zip.file(d.path, d.xml);
      if (d.rels) zip.file(relsOf(d.path), d.rels);
      const relsPath = relsOf(part), relsFile = zip.file(relsPath);
      const rels = relsFile ? await relsFile.async('string') : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
      const target = '../' + d.path.replace(/^xl\//, '');
      zip.file(relsPath, rels.replace('</Relationships>', `<Relationship Id="rIdDrw" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="${target}"/></Relationships>`));
      // 스키마 순서: … pageSetup → headerFooter → drawing → legacyDrawing → tableParts → extLst
      let sx = await zip.file(part).async('string');
      const at = sx.search(/<legacyDrawing\b|<legacyDrawingHF\b|<picture\b|<oleObjects\b|<controls\b|<webPublishItems\b|<tableParts\b|<extLst\b|<\/worksheet>/);
      sx = sx.slice(0, at) + '<drawing r:id="rIdDrw"/>' + sx.slice(at);
      if (!sx.includes('xmlns:r=')) sx = sx.replace('<worksheet ', '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ');
      zip.file(part, sx);
    }
    // 콘텐츠 형식: 되살린 부품의 Override 와 그림 확장자 Default 를 원본에서 가져온다
    for (const ov of keep.types.match(/<Override\b[^>]*PartName="\/xl\/(externalLinks|drawings|charts|media|embeddings)\/[^"]*"[^>]*\/>/g) || []) if (!types.includes(ov)) addT += ov;
    for (const df of keep.types.match(/<Default\b[^>]*\/>/g) || []) {
      const ext = (df.match(/Extension="([^"]+)"/) || [])[1];
      if (ext && !new RegExp(`Extension="${ext}"`, 'i').test(types)) addT += df;
    }
    for (const p of Object.keys(keep.parts)) { // 앱에서 새로 넣은 그림의 확장자
      const ext = p.startsWith('xl/media/') && p.split('.').pop();
      if (ext && !new RegExp(`Extension="${ext}"`, 'i').test(types + addT)) addT += `<Default Extension="${ext}" ContentType="image/${ext}"/>`;
    }
    if (addT) zip.file(CTYPES, types.replace('</Types>', addT + '</Types>'));
    // ExcelJS 는 차트시트·매크로시트를 버리므로 시트 순서가 바뀌면 localSheetId(시트 인덱스)를 이름 기준으로 다시 매긴다
    let names = keep.names;
    const now = sheetNames(xml);
    if (now.join('\n') !== keep.sheetNames.join('\n')) {
      names = names.replace(/<definedName\b[^>]*?\blocalSheetId="(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/definedName>)/g, (m, i) => {
        const j = now.indexOf(keep.sheetNames[i]);
        return j < 0 ? '' : m.replace(`localSheetId="${i}"`, `localSheetId="${j}"`);
      });
    }
    // 스키마 순서: sheets → externalReferences → definedNames → calcPr
    const at = xml.search(/<calcPr\b|<\/workbook>/);
    xml = xml.slice(0, at) + extRefs + names + xml.slice(at);
    zip.file(WB_XML, xml);
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  // ── 값·표시 ───────────────────────────────────────────────
  const colName = (c) => { let s = ''; for (; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s; };
  const serial = (d) => (d.getTime() - EPOCH) / 86400000;
  const isFormula = (cell) => !!cell && cell.type === 6;

  /** 수식·서식에 넘길 원시값 */
  function plain(v) {
    if (v == null) return null;
    if (v instanceof Date) return serial(v);
    if (typeof v !== 'object') return v;
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if (v.error) return v.error;
    if ('text' in v) return plain(v.text);
    return null;
  }
  const valueOf = (cell) => (isFormula(cell) ? plain(cell.result) : plain(cell.value));

  function display(cell) {
    if (!cell) return '';
    const raw = isFormula(cell) ? cell.result : cell.value;
    if (raw == null) return '';
    if (raw instanceof Date) return SSF.format(cell.numFmt || 'yyyy-mm-dd', serial(raw));
    if (typeof raw === 'number') {
      try { return SSF.format(cell.numFmt || 'General', raw); } catch { return String(raw); }
    }
    if (typeof raw === 'boolean') return raw ? 'TRUE' : 'FALSE';
    const p = plain(raw);
    return p == null ? '' : String(p);
  }

  /** 수식 입력줄에 보일 원본 */
  function rawText(cell) {
    if (!cell || cell.value == null) return '';
    if (isFormula(cell)) return '=' + cell.formula;
    const v = cell.value;
    if (v instanceof Date) {
      const iso = v.toISOString();
      return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 16).replace('T', ' ');
    }
    return String(plain(v) ?? '');
  }

  function parseInput(text, cell) {
    const s = text.trim();
    if (s === '') return null;
    if (s[0] === '=' && s.length > 1) return { formula: s.slice(1) };
    if (/^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(s)) return Number(s.replace(/,/g, ''));
    if (/^-?\d+(\.\d+)?%$/.test(s)) {
      if (!cell.numFmt || cell.numFmt === 'General') cell.numFmt = '0.0%';
      return Number(s.slice(0, -1)) / 100;
    }
    const d = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(s);
    if (d) {
      if (!cell.numFmt || cell.numFmt === 'General') cell.numFmt = 'yyyy-mm-dd';
      return new Date(Date.UTC(+d[1], +d[2] - 1, +d[3]));
    }
    return text;
  }

  // ── 수식 재계산 ───────────────────────────────────────────
  // 값을 고친 뒤 모든 수식을 다시 계산한다. 지원하지 않는 함수는 엑셀이 저장해 둔 값을 그대로 둔다.
  function recalc() {
    const done = new Set();
    const cellAt = (sheet, row, col) => { const ws = S.wb.getWorksheet(sheet); return ws ? ws.findCell(row, col) : null; };
    const evalCell = (cell, sheet) => {
      const key = sheet + '!' + cell.address;
      if (done.has(key)) return;
      done.add(key); // 먼저 표시해 순환 참조에서 멈춘다
      try {
        let r = parser.parse(cell.formula, { sheet, row: cell.row, col: cell.col });
        if (r && typeof r === 'object') r = Array.isArray(r) ? r[0] && r[0][0] : { error: String(r) };
        cell._value.model.result = r;
      } catch { /* 미지원 함수 등 */ }
    };
    const read = (sheet, row, col) => {
      const cell = cellAt(sheet, row, col);
      if (!cell) return null;
      if (isFormula(cell)) evalCell(cell, sheet);
      return valueOf(cell);
    };
    const parser = new FormulaParser({
      onCell: ({ sheet, row, col }) => read(sheet, row, col),
      onRange: (ref) => {
        const ws = S.wb.getWorksheet(ref.sheet);
        const out = [];
        if (!ws) return out;
        const lastRow = Math.min(ref.to.row, ws.rowCount), lastCol = Math.min(ref.to.col, ws.columnCount);
        for (let r = ref.from.row; r <= lastRow; r++) {
          const line = [];
          for (let c = ref.from.col; c <= lastCol; c++) line.push(read(ref.sheet, r, c));
          out.push(line);
        }
        return out;
      },
    });
    for (const ws of S.wb.worksheets) {
      ws.eachRow((row) => row.eachCell((cell) => { if (isFormula(cell)) evalCell(cell, ws.name); }));
    }
  }

  // ── 그림·도형 표시·편집 ──────────────────────────────────
  // 떼어 둔 drawing XML 의 앵커(시작 셀 + EMU 오프셋 + 크기)를 읽어 격자 위에 겹쳐 놓는다. 글 상자·사각형·그림은
  // 모양대로, 차트는 자리만 표시한다. 편집 모드에서는 옮기기·크기 조절·글 수정·삭제·사진 넣기·글 상자 넣기를
  // XML 에 바로 반영하고, 저장 때 그 XML 을 그대로 쓴다.
  const PX = 9525; // 1px = 9525 EMU
  // 생성 도구에 따라 xdr:·a: 접두어를 쓰기도, 기본 네임스페이스로 쓰기도 하므로 네임스페이스로 찾는다
  const NS = { xdr: 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing', a: 'http://schemas.openxmlformats.org/drawingml/2006/main', r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships' };
  const q = (node, tag) => { const [ns, name] = tag.split(':'); return node.getElementsByTagNameNS(NS[ns], name)[0]; };
  const all = (node, tag) => { const [ns, name] = tag.split(':'); return [...node.getElementsByTagNameNS(NS[ns], name)]; };
  const color = (node) => { const c = node && q(node, 'a:srgbClr'); return c ? '#' + c.getAttribute('val') : ''; };
  const XDR_ROOT = `<xdr:wsDr xmlns:xdr="${NS.xdr}" xmlns:a="${NS.a}"></xdr:wsDr>`;
  const parseXml = (xml) => new DOMParser().parseFromString(xml, 'text/xml');
  let shapeSel = null, shapeBar, shapeSheet;

  /** 이 시트의 drawing (없으면 새로 만든다) — 편집할 때만 호출 */
  function drawingFor(sheetName) {
    if (!S.keep) S.keep = { names: '', extRefs: '', drawings: {}, sheetNames: S.wb.worksheets.map((w) => w.name), parts: {}, rels: '', types: '' };
    let d = S.keep.drawings[sheetName];
    if (!d) {
      const n = Object.keys(S.keep.drawings).length + 1;
      d = S.keep.drawings[sheetName] = { path: `xl/drawings/drawingEum${n}.xml`, xml: XDR_ROOT, rels: '' };
    }
    if (!d.rels) d.rels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
    if (!d.doc) d.doc = parseXml(d.xml);
    return d;
  }
  const mediaOf = (d) => {
    const out = {};
    for (const m of d.rels.matchAll(/<Relationship\b[^>]*\/>/g)) {
      const id = (m[0].match(/\bId="([^"]+)"/) || [])[1], t = (m[0].match(/\bTarget="([^"]+)"/) || [])[1];
      if (id && t) out[id] = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\.\//, '');
    }
    return out;
  };

  function loadShapes(sheetName) {
    layer.textContent = '';
    S.shapes = [];
    selectShape(null);
    const d = S.keep && S.keep.drawings[sheetName];
    if (!d) return;
    if (!d.doc) d.doc = parseXml(d.xml);
    const media = mediaOf(d);
    for (const a of [...d.doc.documentElement.children]) {
      if (!/Anchor$/.test(a.localName)) continue;
      const from = q(a, 'xdr:from');
      if (!from) continue;
      const body = [...a.children].find((n) => ['sp', 'pic', 'graphicFrame', 'grpSp', 'cxnSp'].includes(n.localName));
      if (!body || body.localName === 'cxnSp') continue;
      const xfrm = q(body, 'a:xfrm'), ext = (xfrm && q(xfrm, 'a:ext')) || q(a, 'xdr:ext');
      const box = el('div', 'eum-shape');
      const w = ext ? +ext.getAttribute('cx') / PX : 0, h = ext ? +ext.getAttribute('cy') / PX : 0;
      if (body.localName === 'pic') {
        const blip = q(body, 'a:blip'), path = blip && media[blip.getAttributeNS(NS.r, 'embed')];
        const bytes = path && S.keep.parts[path];
        if (bytes) { const img = el('img'); img.src = URL.createObjectURL(new Blob([bytes])); box.append(img); }
      } else if (body.localName === 'graphicFrame') {
        box.classList.add('eum-shape-chart');
        box.textContent = tr('차트 (표시만 생략, 저장 시 보존)');
      } else {
        const sp = q(body, 'xdr:spPr');
        const fill = sp && [...sp.children].find((n) => n.localName === 'solidFill' || n.localName === 'noFill');
        const ln = sp && q(sp, 'a:ln');
        box.style.background = fill && fill.localName === 'solidFill' ? color(fill) : (body.localName === 'sp' ? '#fff' : '');
        if (ln && !q(ln, 'a:noFill')) box.style.border = `${Math.max(1, Math.round((+ln.getAttribute('w') || 9525) / 12700))}px solid ${color(ln) || '#000'}`;
        const geom = q(sp || body, 'a:prstGeom'), prst = geom && geom.getAttribute('prst');
        if (prst === 'roundRect') box.style.borderRadius = '8px';
        if (prst === 'ellipse') box.style.borderRadius = '50%';
        const bp = q(body, 'a:bodyPr'), anchor = bp && bp.getAttribute('anchor');
        box.style.justifyContent = anchor === 't' ? 'flex-start' : anchor === 'b' ? 'flex-end' : 'center';
        for (const para of all(body, 'a:p')) {
          const line = el('div');
          const pPr = q(para, 'a:pPr'), algn = pPr && pPr.getAttribute('algn');
          line.style.textAlign = algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : 'left';
          for (const run of all(para, 'a:r')) {
            const t = q(run, 'a:t'), rPr = q(run, 'a:rPr'), span = el('span', null, t ? t.textContent : '');
            if (rPr) {
              if (rPr.getAttribute('b') === '1') span.style.fontWeight = '700';
              if (rPr.getAttribute('i') === '1') span.style.fontStyle = 'italic';
              if (rPr.getAttribute('sz')) span.style.fontSize = (+rPr.getAttribute('sz') / 100) + 'pt';
              if (color(rPr)) span.style.color = color(rPr);
            }
            line.append(span);
          }
          box.append(line);
        }
      }
      const sh = { anchor: a, body, r: +q(from, 'xdr:row').textContent + 1, c: +q(from, 'xdr:col').textContent + 1,
        dx: +q(from, 'xdr:colOff').textContent / PX, dy: +q(from, 'xdr:rowOff').textContent / PX, w, h, box, placed: false };
      box.onpointerdown = (e) => startDrag(e, sh, false);
      S.shapes.push(sh);
    }
  }

  const colLeft = (c) => { let x = 0; const cols = table.querySelectorAll('colgroup col'); for (let i = 0; i < c && i < cols.length; i++) x += parseFloat(cols[i].style.width) || 0; return x; };

  /** 시작 행이 화면에 그려진 도형을 제자리에 놓는다 (appendRows 뒤마다) */
  function placeShapes() {
    for (const sh of S.shapes) {
      const tr = tbody.rows[sh.r - 1];
      if (sh.placed || !tr) continue;
      sh.box.style.left = (colLeft(sh.c) + sh.dx) + 'px';
      sh.box.style.top = (tr.offsetTop + sh.dy) + 'px';
      sh.box.style.width = sh.w + 'px';
      sh.box.style.height = sh.h + 'px';
      layer.append(sh.box);
      sh.placed = true;
    }
  }

  /** 표 안의 px 좌표 → 셀 앵커 */
  function anchorAt(x, y) {
    const cols = table.querySelectorAll('colgroup col');
    let c = 1, left = parseFloat(cols[0].style.width) || 40;
    while (c < cols.length - 1 && left + (parseFloat(cols[c].style.width) || 0) <= x) left += parseFloat(cols[c++].style.width) || 0;
    let r = 1;
    for (let i = 1; i < tbody.rows.length && tbody.rows[i].offsetTop <= y; i++) r = i + 1;
    const tr = tbody.rows[r - 1];
    return { r, c, dx: Math.max(0, x - left), dy: Math.max(0, y - (tr ? tr.offsetTop : 0)) };
  }

  /** 도형의 위치·크기를 XML 앵커에 쓴다 (한 칸 기준 oneCellAnchor 로 통일) */
  function writeAnchor(sh) {
    const doc = sh.anchor.ownerDocument;
    if (sh.anchor.localName !== 'oneCellAnchor') {
      const one = doc.createElementNS(NS.xdr, 'xdr:oneCellAnchor');
      for (const ch of [...sh.anchor.children]) if (ch.localName !== 'to' && ch.localName !== 'ext') one.append(ch);
      sh.anchor.replaceWith(one);
      sh.anchor = one;
    }
    const from = q(sh.anchor, 'xdr:from');
    const set = (tag, v) => { q(from, tag).textContent = String(Math.round(v)); };
    set('xdr:col', sh.c - 1); set('xdr:row', sh.r - 1); set('xdr:colOff', sh.dx * PX); set('xdr:rowOff', sh.dy * PX);
    let ext = [...sh.anchor.children].find((n) => n.localName === 'ext');
    if (!ext) { ext = doc.createElementNS(NS.xdr, 'xdr:ext'); from.after(ext); }
    ext.setAttribute('cx', Math.round(sh.w * PX)); ext.setAttribute('cy', Math.round(sh.h * PX));
    const xfrm = q(sh.body, 'a:xfrm'), xe = xfrm && q(xfrm, 'a:ext'), xo = xfrm && q(xfrm, 'a:off');
    if (xe) { xe.setAttribute('cx', Math.round(sh.w * PX)); xe.setAttribute('cy', Math.round(sh.h * PX)); }
    if (xo) { xo.setAttribute('x', Math.round((colLeft(sh.c) - 40 + sh.dx) * PX)); xo.setAttribute('y', Math.round((tbody.rows[sh.r - 1].offsetTop + sh.dy) * PX)); }
    setDirty(true);
  }

  function selectShape(sh) {
    if (shapeSel) { shapeSel.box.classList.remove('sel'); const h = shapeSel.box.querySelector('.eum-shape-h'); if (h) h.remove(); }
    shapeSel = sh;
    if (shapeBar) shapeBar.hidden = !sh;
    if (!sh) return;
    sh.box.classList.add('sel');
    const h = el('div', 'eum-shape-h');
    h.onpointerdown = (e) => startDrag(e, sh, true);
    sh.box.append(h);
    shapeBar.querySelector('.eum-shape-text').hidden = sh.body.localName !== 'sp';
  }

  /** 손가락으로 끌어 옮기기(resize=false) 또는 오른쪽 아래 손잡이로 크기 조절(resize=true) */
  function startDrag(e, sh, resize) {
    if (!S.edit) return;
    e.preventDefault(); e.stopPropagation();
    commit();
    if (shapeSel !== sh) selectShape(sh);
    const x0 = e.clientX, y0 = e.clientY, left0 = parseFloat(sh.box.style.left), top0 = parseFloat(sh.box.style.top), w0 = sh.w, h0 = sh.h;
    let moved = false;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    target.onpointermove = (ev) => {
      const dx = (ev.clientX - x0) / S.zoom, dy = (ev.clientY - y0) / S.zoom;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      if (!moved) return;
      if (resize) { sh.w = Math.max(16, w0 + dx); sh.h = Math.max(16, h0 + dy); sh.box.style.width = sh.w + 'px'; sh.box.style.height = sh.h + 'px'; }
      else { sh.box.style.left = Math.max(40, left0 + dx) + 'px'; sh.box.style.top = Math.max(0, top0 + dy) + 'px'; }
    };
    target.onpointerup = target.onpointercancel = () => {
      target.onpointermove = target.onpointerup = target.onpointercancel = null;
      if (!moved) return;
      if (!resize) Object.assign(sh, anchorAt(parseFloat(sh.box.style.left), parseFloat(sh.box.style.top)));
      writeAnchor(sh);
    };
  }

  function askText(title, text) {
    return new Promise((resolve) => {
      shapeSheet.textContent = '';
      const card = el('div', 'eum-edit-card'), list = el('div', 'eum-edit-list');
      const a = document.createElement('textarea'); a.value = text; a.rows = 4; list.append(a);
      const acts = el('div', 'eum-edit-acts'), cancel = el('button', null, tr('취소')), ok = el('button', 'eum-edit-ok', tr('확인'));
      const done = (v) => { shapeSheet.hidden = true; resolve(v); };
      cancel.onclick = () => done(null); ok.onclick = () => done(a.value);
      acts.append(cancel, ok); card.append(el('h3', null, title), list, acts); shapeSheet.append(card);
      shapeSheet.hidden = false; a.focus();
    });
  }

  /** 글 상자의 글을 바꾼다 — 첫 문단·첫 글자의 서식을 그대로 물려받는다 */
  async function editShapeText() {
    const sh = shapeSel;
    if (!sh) return;
    const paras = all(sh.body, 'a:p');
    const cur = paras.map((p) => all(p, 'a:t').map((t) => t.textContent).join('')).join('\n');
    const v = await askText(tr('글 상자 내용'), cur);
    if (v == null || v === cur) return;
    const doc = sh.anchor.ownerDocument, txBody = q(sh.body, 'xdr:txBody') || q(sh.body, 'a:txBody') || paras[0].parentNode;
    const pPr = paras[0] && q(paras[0], 'a:pPr'), rPr = paras[0] && (q(paras[0], 'a:rPr') || q(paras[0], 'a:endParaRPr'));
    for (const p of paras) p.remove();
    for (const line of v.split('\n')) {
      const p = doc.createElementNS(NS.a, 'a:p'), r = doc.createElementNS(NS.a, 'a:r'), t = doc.createElementNS(NS.a, 'a:t');
      if (pPr) p.append(pPr.cloneNode(true));
      if (rPr) { const c = rPr.cloneNode(true); if (c.localName === 'endParaRPr') { const n = doc.createElementNS(NS.a, 'a:rPr'); for (const at of c.attributes) n.setAttribute(at.name, at.value); r.append(n); } else r.append(c); }
      t.textContent = line; r.append(t); p.append(r); txBody.append(p);
    }
    setDirty(true);
    loadShapes(S.ws.name); placeShapes();
    selectShape(S.shapes.find((x) => x.anchor === sh.anchor) || null);
  }

  function deleteShape() {
    const sh = shapeSel;
    if (!sh) return;
    selectShape(null);
    sh.anchor.remove(); sh.box.remove();
    S.shapes = S.shapes.filter((x) => x !== sh);
    setDirty(true);
  }

  /** 지금 보이는 화면의 왼쪽 위 셀 — 새 도형을 놓을 자리 */
  const visibleAnchor = () => anchorAt(grid.scrollLeft / S.zoom + 60, grid.scrollTop / S.zoom + 40);

  function addAnchor(d, innerXml, w, h) {
    const at = visibleAnchor();
    const off = S.shapes.filter((x) => x.r === at.r && x.c === at.c).length * 24 * PX; // 같은 자리에 겹치지 않게 비켜 놓는다
    const id = all(d.doc, 'xdr:cNvPr').length + 1;
    const xml = `<xdr:oneCellAnchor xmlns:xdr="${NS.xdr}" xmlns:a="${NS.a}" xmlns:r="${NS.r}"><xdr:from><xdr:col>${at.c - 1}</xdr:col><xdr:colOff>${off}</xdr:colOff><xdr:row>${at.r - 1}</xdr:row><xdr:rowOff>${off}</xdr:rowOff></xdr:from><xdr:ext cx="${w * PX}" cy="${h * PX}"/>${innerXml.replace(/__ID__/g, id).replace(/__CX__/g, w * PX).replace(/__CY__/g, h * PX)}<xdr:clientData/></xdr:oneCellAnchor>`;
    const node = d.doc.importNode(parseXml(xml).documentElement, true);
    d.doc.documentElement.append(node);
    setDirty(true);
    loadShapes(S.ws.name); placeShapes();
    selectShape(S.shapes.find((x) => x.anchor === node) || null);
  }

  async function addTextBox() {
    const v = await askText(tr('새 글 상자'), '');
    if (v == null) return;
    if (!S.edit) setEdit(true);
    const d = drawingFor(S.ws.name);
    const paras = v.split('\n').map((l) => `<a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="ko-KR" sz="1100"/><a:t>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</a:t></a:r></a:p>`).join('');
    addAnchor(d, `<xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="__ID__" name="TextBox __ID__"/><xdr:cNvSpPr txBox="1"/></xdr:nvSpPr><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="__CX__" cy="__CY__"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></xdr:spPr><xdr:txBody><a:bodyPr wrap="square" anchor="ctr"/><a:lstStyle/>${paras}</xdr:txBody></xdr:sp>`, 200, 60);
  }

  async function addImage() {
    try {
      const r = await native.pickOpen();
      if (!r || !r.uri) return;
      const ext = (r.name || '').split('.').pop().toLowerCase();
      const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp' }[ext];
      if (!mime) { toast(tr('png·jpg·gif·bmp 그림 파일을 골라 주세요.')); return; }
      const bytes = b64ToBytes((await native.read({ uri: r.uri })).data);
      const img = new Image();
      await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = URL.createObjectURL(new Blob([bytes], { type: mime })); });
      if (!S.edit) setEdit(true);
      const d = drawingFor(S.ws.name);
      const n = Object.keys(S.keep.parts).filter((p) => p.startsWith('xl/media/imageEum')).length + 1;
      const path = `xl/media/imageEum${n}.${ext === 'jpg' ? 'jpeg' : ext}`;
      S.keep.parts[path] = bytes;
      d.rels = d.rels.replace('</Relationships>', `<Relationship Id="rIdEum${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${path.slice(9)}"/></Relationships>`);
      const scale = Math.min(1, 300 / img.naturalWidth);
      addAnchor(d, `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="__ID__" name="Picture __ID__"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rIdEum${n}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="__CX__" cy="__CY__"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>`, Math.round(img.naturalWidth * scale), Math.round(img.naturalHeight * scale));
    } catch (e) { toast(tr('그림을 넣지 못했습니다: ') + (e && e.message || e)); }
  }

  // ── 그리기 ────────────────────────────────────────────────
  const argb = (c) => (c && c.argb ? '#' + c.argb.slice(2) : '');
  const BORDER = { thin: '1px solid', hair: '1px dotted', dotted: '1px dotted', dashed: '1px dashed', medium: '2px solid', thick: '3px solid', double: '3px double' };

  function cssFor(cell) {
    const st = cell.style || {};
    let css = '';
    const f = st.font;
    if (f) {
      if (f.bold) css += 'font-weight:700;';
      if (f.italic) css += 'font-style:italic;';
      if (f.underline || f.strike) css += `text-decoration:${f.underline ? 'underline ' : ''}${f.strike ? 'line-through' : ''};`;
      if (f.size) css += `font-size:${f.size}pt;`;
      if (argb(f.color)) css += `color:${argb(f.color)};`;
    }
    const fill = st.fill;
    if (fill && fill.type === 'pattern' && fill.pattern === 'solid' && argb(fill.fgColor)) css += `background:${argb(fill.fgColor)};`;
    const a = st.alignment || {};
    const raw = isFormula(cell) ? cell.result : cell.value;
    const h = a.horizontal && a.horizontal !== 'general' ? a.horizontal : (typeof raw === 'number' || raw instanceof Date ? 'right' : '');
    if (h) css += `text-align:${h === 'centerContinuous' ? 'center' : h};`;
    if (a.vertical) css += `vertical-align:${a.vertical === 'middle' ? 'middle' : a.vertical};`;
    if (a.wrapText) css += 'white-space:pre-wrap;';
    const b = st.border;
    if (b) for (const side of ['top', 'right', 'bottom', 'left']) {
      const d = b[side];
      if (d && d.style) css += `border-${side}:${BORDER[d.style] || '1px solid'} ${argb(d.color) || '#000'};`;
    }
    return css;
  }

  function paint(td, cell) {
    td.textContent = display(cell);
    td.style.cssText = cell ? cssFor(cell) : '';
    // 엑셀처럼, 긴 글자는 오른쪽 칸이 비어 있으면 넘쳐 보이게 한다.
    if (cell && typeof cell.value === 'string' && !cell.isMerged && !(cell.alignment && cell.alignment.wrapText)) {
      const next = S.ws.findCell(cell.row, cell.col + 1);
      if (!next || next.value == null) td.style.overflow = 'visible';
    }
  }

  function appendRows() {
    const ws = S.ws;
    const end = Math.min(S.rows, S.rendered + CHUNK);
    const frag = document.createDocumentFragment();
    for (let r = S.rendered + 1; r <= end; r++) {
      const tr = document.createElement('tr');
      const row = ws.findRow(r);
      if (row && row.hidden) tr.hidden = true;
      if (S.filter && r > S.filter.r && r <= S.filter.last && !S.filter.allow.has(display(ws.findCell(r, S.filter.c)))) tr.hidden = true;
      if (row && row.height) tr.style.height = Math.round(row.height * 96 / 72) + 'px';
      tr.append(el('th', null, String(r)));
      for (let c = 1; c <= S.cols; c++) {
        if (S.covered.has(r * 16384 + c)) continue;
        const td = document.createElement('td');
        td.dataset.r = r; td.dataset.c = c;
        const span = S.spans.get(r * 16384 + c);
        if (span) { td.rowSpan = span.rows; td.colSpan = span.cols; }
        paint(td, ws.findCell(r, c));
        S.tds.set(r * 16384 + c, td);
        tr.append(td);
      }
      frag.append(tr);
    }
    tbody.append(frag);
    S.rendered = end;
    placeShapes();
  }

  function showSheet(ws) {
    if (S.ws !== ws) { S.filter = null; if (filterBtn) filterBtn.classList.remove('on'); }
    S.ws = ws; S.sel = null; S.range = null; S.tds = new Map(); S.rendered = 0;
    S.rows = Math.max(ws.rowCount, 30) + 20;
    S.cols = Math.min(Math.max(ws.columnCount, 8) + 3, 256);
    S.covered = new Set(); S.spans = new Map();
    for (const m of Object.values(ws._merges || {})) {
      const { top, left, bottom, right } = m.model;
      S.spans.set(top * 16384 + left, { rows: bottom - top + 1, cols: right - left + 1 });
      for (let r = top; r <= bottom; r++) for (let c = left; c <= right; c++) if (r !== top || c !== left) S.covered.add(r * 16384 + c);
    }
    table.textContent = '';
    const cg = document.createElement('colgroup');
    const head = document.createElement('tr');
    const c0 = document.createElement('col'); c0.style.width = '40px'; cg.append(c0);
    head.append(el('th'));
    let width = 40;
    for (let c = 1; c <= S.cols; c++) {
      const col = ws.getColumn(c);
      const w = col.hidden ? 0 : Math.round((col.width || ws.properties.defaultColWidth || 9) * 7.2 + 5);
      const ce = document.createElement('col'); ce.style.width = w + 'px'; cg.append(ce);
      head.append(el('th', null, colName(c)));
      width += w;
    }
    table.style.width = width + 'px';
    const thead = document.createElement('thead'); thead.append(head);
    tbody = document.createElement('tbody');
    table.append(cg, thead, tbody);
    loadShapes(ws.name);
    appendRows();
    grid.scrollTo(0, 0);
    for (const b of tabs.children) b.classList.toggle('on', b.dataset.id === String(ws.id));
    setFx();
  }

  function refreshValues() {
    for (const [key, td] of S.tds) {
      const cell = S.ws.findCell(Math.floor(key / 16384), key % 16384);
      if (isFormula(cell)) paint(td, cell);
    }
  }

  // ── 선택·편집 ─────────────────────────────────────────────
  function setFx() {
    const cell = S.sel && S.ws.findCell(S.sel.r, S.sel.c);
    fxAddr.textContent = S.sel ? colName(S.sel.c) + S.sel.r : '';
    fxInput.value = rawText(cell);
  }
  function select(r, c, stay) {
    const old = S.sel && S.tds.get(S.sel.r * 16384 + S.sel.c);
    if (old) old.classList.remove('sel');
    const master = S.ws.findCell(r, c);
    if (master && master.isMerged) { r = master.master.row; c = master.master.col; }
    S.sel = { r, c };
    const td = S.tds.get(r * 16384 + c);
    if (td) { td.classList.add('sel'); if (!stay) td.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    setFx();
  }
  function setDirty(d) {
    S.dirty = d;
    if (d) { S.rev++; S.changedAt = Date.now(); }
    titleEl.textContent = (d ? '● ' : '') + S.name;
  }

  // ── 범위 선택 ─────────────────────────────────────────────
  // 행·열 머리글을 누르면 그 줄 전체, 「범위」를 켜고 셀을 누르면 처음 고른 셀부터 그 셀까지.
  const lastRow = () => Math.max(S.ws.rowCount, 1), lastCol = () => Math.max(S.ws.columnCount, 1);
  function setRange(rg) {
    for (const e of table.querySelectorAll('.rng')) e.classList.remove('rng');
    S.range = rg;
    if (!rg) return;
    for (let r = rg.r1; r <= Math.min(rg.r2, S.rendered); r++) for (let c = rg.c1; c <= Math.min(rg.c2, S.cols); c++) {
      const td = S.tds.get(r * 16384 + c);
      if (td) td.classList.add('rng');
    }
  }
  /** 서식 등을 적용할 셀들 [[행, 열]…] — 범위가 있으면 범위, 없으면 고른 셀 하나 */
  function targets() {
    if (!S.range) return S.sel ? [[S.sel.r, S.sel.c]] : [];
    const out = [], rg = S.range;
    for (let r = rg.r1; r <= rg.r2; r++) for (let c = rg.c1; c <= rg.c2; c++) if (!S.covered.has(r * 16384 + c)) out.push([r, c]);
    return out;
  }

  function apply(ws, r, c, value) {
    ws.getCell(r, c).value = value;
    recalc();
    if (ws !== S.ws) showSheet(ws);
    const td = S.tds.get(r * 16384 + c);
    if (td) paint(td, ws.findCell(r, c));
    refreshValues();
    select(r, c);
    setDirty(true);
  }
  function commit() {
    if (!S.edit || !S.sel) return;
    const { r, c } = S.sel;
    const cell = S.ws.getCell(r, c);
    if (fxInput.value === rawText(cell)) return;
    S.undo.push({ ws: S.ws, r, c, value: cell.value });
    apply(S.ws, r, c, parseInput(fxInput.value, cell));
  }
  function undo() {
    const u = S.undo.pop();
    if (!u) { toast(tr('되돌릴 내용이 없습니다.')); return; }
    if (u.fn) { if (u.ws !== S.ws) showSheet(u.ws); u.fn(); setDirty(true); } else apply(u.ws, u.r, u.c, u.value);
  }
  function setEdit(on) {
    S.edit = on;
    root.classList.toggle('eum-sheet-edit', on);
    fxInput.readOnly = !on;
    modeBtn.textContent = on ? tr('완료') : tr('편집');
    if (!on) { fxInput.blur(); selectShape(null); S.rangeMode = false; rangeBtn.classList.remove('on'); }
  }

  // ── 구형 xls · csv ────────────────────────────────────────
  let legacy = null;
  function loadLegacy() {
    return legacy || (legacy = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'eum/lib/xlsx.full.min.js'; s.onload = resolve; s.onerror = () => reject(new Error(tr('구형 파일 엔진 불러오기 실패')));
      document.head.append(s);
    }));
  }
  /** csv 글자 → 표. 구분자는 첫 줄에서 쉼표·탭·쌍반점 중 가장 많은 것 */
  function csvToWorkbook(bytes) {
    let text;
    if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) text = new TextDecoder('utf-8').decode(bytes.subarray(3));
    else { try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('euc-kr').decode(bytes); } }
    const firstLine = text.slice(0, text.search(/\r|\n|$/));
    const delim = [',', '\t', ';'].map((d) => [firstLine.split(d).length, d]).sort((a, b) => b[0] - a[0])[0][1];
    S.delim = delim;
    const rows = [];
    let row = [], cur = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch !== '"') cur += ch;
        else if (text[i + 1] === '"') { cur += '"'; i++; } else quoted = false;
      } else if (ch === '"' && cur === '') quoted = true;
      else if (ch === delim) { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); rows.push(row); row = []; cur = '';
      } else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    // 숫자처럼 생긴 것만 숫자로. 0 으로 시작하는 번호(전화·코드)와 긴 번호는 글자로 둔다.
    const num = /^-?(0|[1-9]\d{0,14})(\.\d+)?$/;
    for (const r of rows) ws.addRow(r.map((v) => (v === '' ? null : num.test(v) ? Number(v) : v)));
    return wb;
  }
  function workbookToCsv() {
    const ws = S.wb.worksheets[0], d = S.delim, lines = [];
    const cols = ws.columnCount;
    for (let r = 1; r <= ws.rowCount; r++) {
      const line = [];
      for (let c = 1; c <= cols; c++) {
        const cell = ws.findCell(r, c);
        const raw = cell ? (isFormula(cell) ? cell.result : cell.value) : null;
        let v = raw == null ? '' : typeof raw === 'number' ? String(raw) : display(cell);
        if (v.includes('"') || v.includes(d) || /[\r\n]/.test(v)) v = '"' + v.replace(/"/g, '""') + '"';
        line.push(v);
      }
      lines.push(line.join(d));
    }
    return '﻿' + lines.join('\r\n') + '\r\n'; // BOM: 엑셀에서 한글이 깨지지 않게
  }

  // ── 수식 속 셀 참조 다루기 ────────────────────────────────
  // 행·열을 넣거나 빼면 수식이 가리키는 주소도 함께 밀어야 한다(ExcelJS 는 해 주지 않는다).
  // 글자열("…")과 함수 이름은 건드리지 않고, A1 · $A$1 · A1:B2 · A:A · 1:1 · 시트!A1 · '시트 이름'!A1 만 찾는다.
  const TOKEN = /"(?:[^"]|"")*"|(?:'(?:[^']|'')+'|[\w.\u0080-￿]+)![$A-Za-z0-9:]+|[$\w.\u0080-￿]+(?::[$A-Za-z0-9]+)?/g;
  const colNum = (s) => { let n = 0; for (let i = 0; i < s.length; i++) n = n * 26 + s.charCodeAt(i) - 64; return n; };
  function parseEnd(s) {
    let m = /^(\$?)([A-Z]{1,3})(\$?)([1-9]\d{0,6})$/.exec(s);
    if (m) return { kind: 'cell', cAbs: m[1], c: colNum(m[2]), rAbs: m[3], r: +m[4] };
    m = /^(\$?)([A-Z]{1,3})$/.exec(s);
    if (m) return { kind: 'col', cAbs: m[1], c: colNum(m[2]) };
    m = /^(\$?)([1-9]\d{0,6})$/.exec(s);
    return m ? { kind: 'row', rAbs: m[1], r: +m[2] } : null;
  }
  const fmtEnd = (e) => (e.kind === 'row' ? '' : e.cAbs + colName(e.c)) + (e.kind === 'col' ? '' : e.rAbs + e.r);
  /** 수식의 참조마다 fn(시트 이름, [끝점…], 시트 이름이 붙어 있었나) 을 불러, 돌려준 글자로 바꾼다(null 이면 그대로) */
  function mapRefs(formula, own, fn) {
    return formula.replace(TOKEN, (tok, off) => {
      if (tok[0] === '"' || formula[off + tok.length] === '(') return tok;
      const bang = tok.lastIndexOf('!'), prefix = bang >= 0 ? tok.slice(0, bang + 1) : '';
      let sheet = own;
      if (prefix) { sheet = prefix.slice(0, -1); if (sheet[0] === "'") sheet = sheet.slice(1, -1).replace(/''/g, "'"); }
      const parts = tok.slice(bang + 1).split(':');
      if (parts.length > 2) return tok;
      const ends = parts.map(parseEnd);
      if (ends.some((e) => !e) || (ends.length === 2 ? ends[0].kind !== ends[1].kind : ends[0].kind !== 'cell')) return tok;
      const out = fn(sheet, ends, !!prefix);
      return out == null ? tok : prefix + out;
    });
  }
  /** 시트 target 의 at 번째 줄부터 n 줄을 넣거나(ins) 뺐을 때의 수식. axis: 'r' 행 / 'c' 열 */
  function shiftFormula(formula, own, target, axis, at, n, ins) {
    const last = at + n - 1, t = target.toLowerCase();
    return mapRefs(formula, own, (sheet, ends) => {
      if (sheet == null || sheet.toLowerCase() !== t || ends[0][axis] == null) return null;
      const v = ends.map((e) => e[axis]);
      let w;
      if (ins) w = v.map((x) => (x >= at ? x + n : x));
      else if (v.every((x) => x >= at && x <= last)) return '#REF!';
      else if (v.length === 1) w = [v[0] > last ? v[0] - n : v[0]];
      else w = [v[0] < at ? v[0] : v[0] > last ? v[0] - n : at, v[1] < at ? v[1] : v[1] > last ? v[1] - n : at - 1];
      return ends.map((e, i) => fmtEnd({ ...e, [axis]: w[i] })).join(':');
    });
  }
  /** 줄을 d 만큼 옮겼을 때(정렬) 같은 시트의 상대 행 참조를 따라 옮긴다 — 엑셀의 정렬과 같은 방식 */
  function moveFormula(formula, d) {
    if (!d) return formula;
    return mapRefs(formula, null, (sheet, ends, prefixed) => {
      if (prefixed || ends[0].kind === 'col') return null;
      const out = ends.map((e) => (e.rAbs ? e : { ...e, r: e.r + d }));
      return out.some((e) => e.r < 1) ? '#REF!' : out.map(fmtEnd).join(':');
    });
  }
  /** 공유 수식(한 수식을 여러 셀이 나눠 쓰는 것)을 셀마다의 수식으로 푼다 — 줄을 옮기기 전에 */
  function unshare() {
    const list = [];
    for (const ws of S.wb.worksheets) ws.eachRow((row) => row.eachCell((cell) => {
      if (!isFormula(cell)) return;
      const v = cell.value;
      if (v.sharedFormula || v.shareType === 'shared') list.push([cell, cell.formula, cell.result]);
    }));
    for (const [cell, formula, result] of list) cell.value = formula ? { formula, result } : plain(result);
  }

  /** 지금 시트를 다시 그린다(스크롤·선택 유지) */
  function rerender() {
    const top = grid.scrollTop, left = grid.scrollLeft, sel = S.sel;
    showSheet(S.ws);
    while (S.rendered < S.rows && tbody.offsetHeight < (top + grid.clientHeight) / S.zoom + 200) appendRows();
    grid.scrollTo(left, top);
    if (sel) { while (S.rendered < Math.min(sel.r, S.rows)) appendRows(); select(Math.min(sel.r, S.rows), Math.min(sel.c, S.cols), true); }
  }

  // ── 셀 서식 ───────────────────────────────────────────────
  /** 고른 셀들의 서식을 바꾼다. fn(서식 사본, 셀) — 서식 객체는 여러 셀이 함께 쓰므로 반드시 새 객체로 갈아 끼운다 */
  function restyle(fn) {
    commit();
    const cells = targets(), ws = S.ws;
    if (!cells.length) { toast(tr('셀을 먼저 고르세요.')); return; }
    const prev = cells.map(([r, c]) => [r, c, ws.getCell(r, c).style]);
    const put = (r, c, st) => {
      const cell = ws.getCell(r, c);
      cell.style = st;
      const td = S.tds.get(r * 16384 + c);
      if (td) { paint(td, cell); if (S.sel && S.sel.r === r && S.sel.c === c) td.classList.add('sel'); }
    };
    for (const [r, c, old] of prev) { const st = { ...old }; fn(st, ws.getCell(r, c)); put(r, c, st); }
    S.undo.push({ ws, fn: () => { for (const [r, c, old] of prev) put(r, c, old); setRange(S.range); } });
    setRange(S.range);
    setDirty(true);
  }
  const firstStyle = () => { const t = targets()[0]; return (t && S.ws.getCell(t[0], t[1]).style) || {}; };
  const fontFlip = (key) => () => {
    const on = !(firstStyle().font || {})[key];
    restyle((st) => { st.font = { ...st.font, [key]: on }; });
  };
  const align = (h) => () => restyle((st) => { st.alignment = { ...st.alignment, horizontal: h }; });
  const INK = [[tr('검정'), 'FF000000'], [tr('빨강'), 'FFFF0000'], [tr('파랑'), 'FF0000FF'], [tr('초록'), 'FF008000'], [tr('주황'), 'FFFF8C00'], [tr('보라'), 'FF7030A0'], [tr('회색'), 'FF808080'], [tr('흰색'), 'FFFFFFFF']];
  const PAPER = [[tr('채우기 없음'), ''], [tr('노랑'), 'FFFFFF00'], [tr('연노랑'), 'FFFFF2CC'], [tr('연파랑'), 'FFDDEBF7'], [tr('연초록'), 'FFE2EFDA'], [tr('연주황'), 'FFFCE4D6'], [tr('연회색'), 'FFEDEDED'], [tr('빨강'), 'FFFF0000'], [tr('파랑'), 'FF0000FF'], [tr('초록'), 'FF008000']];
  const swatch = (list) => list.map(([label, v]) => [label, v, `border-left:22px solid ${v ? '#' + v.slice(2) : 'transparent'};margin:2px 0;`]);
  async function pickFontColor() {
    const v = await choose(tr('글자색'), swatch(INK));
    if (v) restyle((st) => { st.font = { ...st.font, color: { argb: v } }; });
  }
  async function pickFill() {
    const v = await choose(tr('채우기 색'), swatch(PAPER));
    if (v == null) return;
    restyle((st) => { st.fill = v ? { type: 'pattern', pattern: 'solid', fgColor: { argb: v } } : { type: 'pattern', pattern: 'none' }; });
  }
  async function pickSize() {
    const v = await choose(tr('글자 크기'), [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36].map((n) => [n + ' pt', n]));
    if (v) restyle((st) => { st.font = { ...st.font, size: v }; });
  }
  async function pickBorder() {
    const v = await choose(tr('테두리'), [[tr('모든 테두리'), 'all'], [tr('굵은 테두리'), 'thick'], [tr('아래 테두리'), 'bottom'], [tr('테두리 없음'), 'none']]);
    if (!v) return;
    const line = (style) => ({ style, color: { argb: 'FF000000' } });
    restyle((st) => {
      if (v === 'none') st.border = {};
      else if (v === 'bottom') st.border = { ...st.border, bottom: line('thin') };
      else { const l = line(v === 'thick' ? 'medium' : 'thin'); st.border = { top: l, left: l, bottom: l, right: l }; }
    });
  }
  async function pickNumFmt() {
    const v = await choose('표시 형식', [['일반', 'General'], ['숫자 1,234', '#,##0'], ['소수 1,234.50', '#,##0.00'], ['백분율 12%', '0%'], ['백분율 12.5%', '0.0%'], ['통화 ₩1,234', '"₩"#,##0'], ['날짜 2026-01-31', 'yyyy-mm-dd'], ['날짜 2026년 1월 31일', 'yyyy"년" m"월" d"일"'], ['글자(입력한 그대로)', '@']]);
    if (v) restyle((st) => { st.numFmt = v; });
  }
  function flipWrap() {
    const on = !(firstStyle().alignment || {}).wrapText;
    restyle((st) => { st.alignment = { ...st.alignment, wrapText: on }; });
  }

  // ── 행·열 추가·삭제 ───────────────────────────────────────
  /** axis 'r'|'c' 의 at 번째부터 n 줄을 넣거나(ins) 뺀다. 수식·병합·그림 위치·이름 정의를 함께 민다. */
  function restructure(axis, at, n, ins) {
    const ws = S.ws, name = ws.name, last = at + n - 1;
    unshare();
    const merges = Object.values(ws._merges || {}).map((m) => ({ ...m.model }));
    for (const m of merges) ws.unMergeCells(m.top, m.left, m.bottom, m.right);
    const blanks = ins ? Array.from({ length: n }, () => []) : [];
    if (axis === 'r') ws.spliceRows(at, ins ? 0 : n, ...blanks); else ws.spliceColumns(at, ins ? 0 : n, ...blanks);
    if (ins && at > 1) {
      // 새 줄은 엑셀처럼 앞 줄의 서식(테두리·글꼴·높이·너비)을 물려받는다
      if (axis === 'r') {
        const src = ws.findRow(at - 1);
        if (src) for (let i = 0; i < n; i++) {
          const dst = ws.getRow(at + i);
          dst.height = src.height;
          src.eachCell({ includeEmpty: true }, (cell, c) => { dst.getCell(c).style = cell.style; });
        }
      } else {
        const w = ws.getColumn(at - 1).width;
        for (let i = 0; i < n; i++) ws.getColumn(at + i).width = w;
        ws.eachRow((row) => { const src = row.findCell(at - 1); if (src) for (let i = 0; i < n; i++) row.getCell(at + i).style = src.style; });
      }
    }
    // 한 줄 번호가 어디로 가는지 (끝점용: 범위의 끝은 지워진 줄 바로 앞으로 당긴다)
    const lo = (v) => (ins ? (v >= at ? v + n : v) : v < at ? v : v > last ? v - n : at);
    const hi = (v) => (ins ? (v >= at ? v + n : v) : v < at ? v : v > last ? v - n : at - 1);
    for (const m of merges) {
      const a = axis === 'r' ? ['top', 'bottom'] : ['left', 'right'];
      m[a[0]] = lo(m[a[0]]); m[a[1]] = hi(m[a[1]]);
      if (m[a[0]] > m[a[1]] || (m.top === m.bottom && m.left === m.right)) continue;
      ws.mergeCells(m.top, m.left, m.bottom, m.right);
    }
    const shift = (f, own) => shiftFormula(f, own, name, axis, at, n, ins);
    for (const w of S.wb.worksheets) w.eachRow((row) => row.eachCell((cell) => {
      if (!isFormula(cell) || !cell.formula) return;
      const f = shift(cell.formula, w.name);
      if (f !== cell.formula) cell.value = { ...cell.value, formula: f };
    }));
    // 유효성 검사·조건부 서식·자동 필터 범위
    const dvm = ws.dataValidations && ws.dataValidations.model;
    if (dvm) {
      const next = {};
      for (const [key, val] of Object.entries(dvm)) {
        if (val == null) continue;
        const pre = key.startsWith('range:') ? 'range:' : '', moved = shift(key.slice(pre.length), name);
        if (!moved.includes('#REF!')) next[pre + moved] = val;
      }
      ws.dataValidations.model = next;
    }
    if (Array.isArray(ws.conditionalFormattings)) {
      ws.conditionalFormattings = ws.conditionalFormattings.map((cf) => ({
        ...cf,
        ref: String(cf.ref || '').split(' ').map((x) => shift(x, name)).filter((x) => !x.includes('#REF!')).join(' '),
        rules: (cf.rules || []).map((rule) => (Array.isArray(rule.formulae) ? { ...rule, formulae: rule.formulae.map((f) => (typeof f === 'string' ? shift(f, name) : f)) } : rule)),
      })).filter((cf) => cf.ref);
    }
    if (typeof ws.autoFilter === 'string') { const f = shift(ws.autoFilter, name); ws.autoFilter = f.includes('#REF!') ? null : f; }
    // 그림·도형이 붙어 있는 셀
    const d = S.keep && S.keep.drawings[name];
    if (d) {
      if (!d.doc) d.doc = parseXml(d.xml);
      for (const node of all(d.doc, axis === 'r' ? 'xdr:row' : 'xdr:col')) node.textContent = String(lo(+node.textContent + 1) - 1);
    }
    // 이름 정의(인쇄 영역 등) — 떼어 둔 원본 XML 안의 주소
    if (S.keep && S.keep.names) {
      S.keep.names = S.keep.names.replace(/(<definedName\b[^>]*>)([^<]*)(<\/definedName>)/g, (m, a, body, z) =>
        a + shiftFormula(unescapeXml(body), null, name, axis, at, n, ins).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + z);
    }
    // 차트가 가리키는 자료 범위 — 떼어 둔 차트 XML 안의 주소
    if (S.keep) for (const [path, data] of Object.entries(S.keep.parts)) {
      if (!path.startsWith('xl/charts/') || !path.endsWith('.xml')) continue;
      const xml = new TextDecoder().decode(data);
      const out = xml.replace(/(<(?:\w+:)?f>)([^<]*)(<\/(?:\w+:)?f>)/g, (m, a, body, z) =>
        a + shiftFormula(unescapeXml(body), null, name, axis, at, n, ins).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + z);
      if (out !== xml) S.keep.parts[path] = new TextEncoder().encode(out);
    }
    S.filter = null; filterBtn.classList.remove('on');
    recalc();
    rerender();
    setDirty(true);
  }
  /** 행·열 추가(ins)·삭제. 머리글로 고른 줄들, 없으면 고른 셀이 있는 줄 */
  async function editLines(axis, ins) {
    commit();
    if (!S.sel) { toast(tr('셀이나 머리글을 먼저 고르세요.')); return; }
    const rg = S.range, k = axis === 'r' ? ['r1', 'r2'] : ['c1', 'c2'];
    const whole = rg && rg.whole === axis;
    const at = whole || (rg && !rg.whole) ? rg[k[0]] : S.sel[axis], n = whole || (rg && !rg.whole) ? rg[k[1]] - rg[k[0]] + 1 : 1;
    const what = axis === 'r' ? (n > 1 ? tr('{a}~{b}행', { a: at, b: at + n - 1 }) : tr('{a}행', { a: at })) : (n > 1 ? tr('{a}~{b}열', { a: colName(at), b: colName(at + n - 1) }) : tr('{a}열', { a: colName(at) }));
    const ws = S.ws;
    if (ins) {
      restructure(axis, at, n, true);
      S.undo.push({ ws, fn: () => restructure(axis, at, n, false) });
      toast((axis === 'r' ? tr('{what} 위에 {n}줄을 넣었습니다.', { what, n }) : tr('{what} 왼쪽에 {n}줄을 넣었습니다.', { what, n })));
    } else {
      if (!(await ask(tr('{what}을 삭제할까요?\n\n삭제한 줄은 「되돌리기」로 살릴 수 없습니다.', { what }), tr('삭제')))) return;
      restructure(axis, at, n, false);
      S.undo = []; // 줄 번호가 달라져 앞선 되돌리기 기록은 쓸 수 없다
    }
  }

  // ── 정렬 ──────────────────────────────────────────────────
  async function sortRows() {
    commit();
    const ws = S.ws;
    if (!S.sel) { toast(tr('정렬 기준이 될 열의 셀을 먼저 고르세요.')); return; }
    const c = S.sel.c, cols = lastCol();
    // 정렬할 줄: 고른 셀에서 위아래로, 기준 열에 값이 이어지는 데까지 (병합에 가려진 칸은 빈 칸으로 본다 — 합계 줄 등이 빠진다)
    const filled = (r) => { const cell = ws.findCell(r, c); return !!cell && !S.covered.has(r * 16384 + c) && cell.value != null && cell.value !== ''; };
    let top = S.sel.r, bot = S.sel.r;
    if (!filled(top)) { toast(tr('자료가 있는 셀을 고른 뒤 정렬하세요.')); return; }
    while (top > 1 && filled(top - 1)) top--;
    while (bot < ws.rowCount && filled(bot + 1)) bot++;
    const pick = await choose(tr('{c}열 기준 정렬 ({a}~{b}행)', { c: colName(c), a: top, b: bot }), [
      [tr('오름차순 ↑ · 첫 줄은 제목으로 두기'), 'a1'], [tr('내림차순 ↓ · 첫 줄은 제목으로 두기'), 'd1'],
      [tr('오름차순 ↑ · 첫 줄도 함께 정렬'), 'a0'], [tr('내림차순 ↓ · 첫 줄도 함께 정렬'), 'd0']]);
    if (!pick) return;
    const from = pick[1] === '1' ? top + 1 : top, dir = pick[0] === 'a' ? 1 : -1;
    if (from >= bot) { toast(tr('정렬할 줄이 두 줄 이상 있어야 합니다.')); return; }
    for (const m of Object.values(ws._merges || {})) {
      if (m.model.bottom >= from && m.model.top <= bot) { toast(tr('병합된 셀이 있는 범위는 정렬할 수 없습니다.')); return; }
    }
    unshare();
    const lines = [];
    for (let r = from; r <= bot; r++) {
      const row = ws.findRow(r), cells = [];
      for (let k = 1; k <= cols; k++) { const cell = ws.findCell(r, k); cells.push(cell ? [cell.value, cell.style] : [null, null]); }
      lines.push({ r, height: row ? row.height : undefined, cells, key: valueOf(ws.findCell(r, c)) });
    }
    const rank = (v) => (v == null || v === '' ? 2 : typeof v === 'number' ? 0 : 1); // 숫자 → 글자 → 빈 칸
    const sorted = lines.slice().sort((a, b) => {
      const ra = rank(a.key), rb = rank(b.key);
      if (ra !== rb) return ra === 2 ? 1 : rb === 2 ? -1 : (ra - rb) * dir;
      if (ra === 2) return 0;
      return (ra === 0 ? a.key - b.key : String(a.key).localeCompare(String(b.key), 'ko')) * dir;
    });
    const put = (order) => {
      order.forEach((ln, i) => {
        const r = from + i;
        ws.getRow(r).height = ln.height;
        ln.cells.forEach(([value, style], k) => {
          const cell = ws.getCell(r, k + 1);
          cell.value = value && value.formula ? { ...value, formula: moveFormula(value.formula, r - ln.r) } : value;
          if (style) cell.style = style;
        });
      });
      recalc();
      rerender();
    };
    put(sorted);
    S.undo.push({ ws, fn: () => put(lines) });
    setDirty(true);
  }

  // ── 필터(보기 전용 — 파일에는 저장되지 않는다) ────────────
  async function filterRows() {
    commit();
    if (S.filter) { S.filter = null; filterBtn.classList.remove('on'); rerender(); toast(tr('필터를 풀었습니다.')); return; }
    if (!S.sel) { toast(tr('제목 줄의 셀을 먼저 고르세요.')); return; }
    const ws = S.ws, { r, c } = S.sel, last = ws.rowCount;
    const seen = new Set();
    for (let i = r + 1; i <= last && seen.size < 1000; i++) seen.add(display(ws.findCell(i, c)));
    if (!seen.size) { toast(tr('고른 셀 아래에 자료가 없습니다. 제목 줄의 셀을 고르세요.')); return; }
    const items = [...seen].sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
    const allow = await checklist(tr('{c}열 필터 · 보일 값 고르기', { c: colName(c) }), items, new Set(items));
    if (!allow || allow.size === items.length) return;
    S.filter = { r, c, last, allow };
    filterBtn.classList.add('on');
    rerender();
    toast(tr('{n}가지 값만 보입니다. 「필터」를 다시 누르면 풉니다.', { n: allow.size }));
  }

  // ── 찾기·바꾸기 ───────────────────────────────────────────
  const escRe = (q) => new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const finder = {
    search(q) {
      const needle = q.toLowerCase();
      S.hits = [];
      S.ws.eachRow((row, r) => row.eachCell((cell, c) => {
        if (S.covered.has(r * 16384 + c)) return;
        if (display(cell).toLowerCase().includes(needle) || (!isFormula(cell) && rawText(cell).toLowerCase().includes(needle))) S.hits.push({ r, c });
      }));
      return S.hits.length;
    },
    go(i) {
      const h = S.hits[i];
      if (!h) return;
      while (S.rendered < h.r && S.rendered < S.rows) appendRows();
      for (const e of table.querySelectorAll('.hit')) e.classList.remove('hit');
      setRange(null);
      select(h.r, h.c);
      const td = S.tds.get(h.r * 16384 + h.c);
      if (td) { td.classList.add('hit'); td.scrollIntoView({ block: 'center', inline: 'center' }); }
    },
    canReplace: () => S.edit,
    replace(i, q, to) {
      const h = S.hits[i], cell = h && S.ws.getCell(h.r, h.c);
      if (!cell) return false;
      if (isFormula(cell)) { toast(tr('수식이 든 셀은 바꾸지 않습니다.')); return false; }
      const raw = rawText(cell), next = raw.replace(escRe(q), () => to);
      if (next === raw) return false;
      S.undo.push({ ws: S.ws, r: h.r, c: h.c, value: cell.value });
      apply(S.ws, h.r, h.c, parseInput(next, cell));
      return true;
    },
    replaceAll(q, to) {
      const ws = S.ws, re = escRe(q), prev = [];
      finder.search(q);
      for (const h of S.hits) {
        const cell = ws.getCell(h.r, h.c);
        if (isFormula(cell)) continue;
        const raw = rawText(cell), next = raw.replace(re, () => to);
        if (next === raw) continue;
        prev.push([h.r, h.c, cell.value]);
        cell.value = parseInput(next, cell);
      }
      if (!prev.length) return 0;
      recalc(); rerender(); setDirty(true);
      S.undo.push({ ws, fn: () => { for (const [r, c, v] of prev) ws.getCell(r, c).value = v; recalc(); rerender(); } });
      return prev.length;
    },
    clear() { S.hits = []; if (table) for (const e of table.querySelectorAll('.hit')) e.classList.remove('hit'); },
  };

  // ── 편집 도구 줄 ──────────────────────────────────────────
  function buildTools() {
    tools = el('div', 'eum-tools');
    const add = (label, fn, css) => {
      const b = el('button', null, label);
      if (css) b.style.cssText = css;
      b.onclick = () => { try { const p = fn(); if (p && p.catch) p.catch((e) => toast(String(e && e.message || e))); } catch (e) { toast(String(e && e.message || e)); } };
      tools.append(b);
      return b;
    };
    const gap = () => tools.append(el('i'));
    rangeBtn = add(tr('범위'), () => {
      S.rangeMode = !S.rangeMode;
      rangeBtn.classList.toggle('on', S.rangeMode);
      if (S.rangeMode) toast(tr('끝 셀을 누르면 처음 고른 셀부터 그 셀까지 선택됩니다.')); else setRange(null);
    });
    gap();
    add(tr('가'), fontFlip('bold'), 'font-weight:800');
    add(tr('가'), fontFlip('italic'), 'font-style:italic');
    add(tr('가'), fontFlip('underline'), 'text-decoration:underline');
    add(tr('크기'), pickSize); add(tr('글자색'), pickFontColor); add(tr('채우기'), pickFill);
    gap();
    add(tr('왼쪽'), align('left')); add(tr('가운데'), align('center')); add(tr('오른쪽'), align('right')); add(tr('줄바꿈'), flipWrap);
    gap();
    add(tr('테두리'), pickBorder); add(tr('표시 형식'), pickNumFmt);
    gap();
    add(tr('행 추가'), () => editLines('r', true)); add(tr('행 삭제'), () => editLines('r', false));
    add(tr('열 추가'), () => editLines('c', true)); add(tr('열 삭제'), () => editLines('c', false));
    gap();
    add(tr('정렬'), sortRows);
    filterBtn = add(tr('필터'), filterRows);
  }

  // ── 열기·저장 ─────────────────────────────────────────────
  async function open(uri, name, opts) {
    root.hidden = false;
    root.classList.add('eum-loading');
    titleEl.textContent = name;
    try {
      await loading.set(5, tr('준비하는 중'));
      await loadLibs();
      await loading.set(15, tr('파일을 읽는 중'));
      let raw = opts && opts.bytes ? opts.bytes : b64ToBytes((await native.read({ uri })).data);
      const ext = (name.split('.').pop() || '').toLowerCase();
      const kind = ['csv', 'xls', 'xlsm'].includes(ext) ? ext : 'xlsx';
      const isZip = raw[0] === 0x50 && raw[1] === 0x4B; // xlsx(zip). 자동 저장본은 원래 종류와 상관없이 xlsx 로 보관된다
      let wb;
      S.keep = null;
      if (kind === 'csv' && !isZip) {
        await loading.set(50, tr('표를 읽는 중'));
        wb = csvToWorkbook(raw);
      } else {
        if (!isZip) {
          // 구형 xls (또는 xls 이름을 단 html·xml 표) → xlsx 로 바꿔 연다
          await loading.set(30, tr('구형 파일을 바꾸는 중'));
          await loadLegacy();
          const old = XLSX.read(raw, { type: 'array', cellStyles: true });
          raw = new Uint8Array(XLSX.write(old, { type: 'array', bookType: 'xlsx', cellStyles: true }));
        }
        await loading.set(35, tr('파일을 검사하는 중'));
        const bytes = await detach(raw);
        await loading.set(50, tr('시트를 읽는 중'));
        wb = new ExcelJS.Workbook();
        await wb.xlsx.load(bytes.buffer);
      }
      await loading.set(85, tr('화면을 그리는 중'));
      const stale = wb.worksheets.some((w) => { let no = false; w.eachRow((row) => row.eachCell((cell) => { if (isFormula(cell) && cell.result === undefined) no = true; })); return no; });
      Object.assign(S, { wb, ws: null, uri, name, kind, undo: [], confirmed: false, filter: null, range: null, hits: [] });
      tabs.textContent = '';
      const visible = wb.worksheets.filter((w) => w.state !== 'hidden' && w.state !== 'veryHidden');
      if (!visible.length) throw new Error(tr('표시할 시트가 없습니다.'));
      for (const ws of visible) {
        const b = el('button', null, ws.name);
        b.dataset.id = ws.id;
        b.onclick = () => { commit(); showSheet(ws); };
        tabs.append(b);
      }
      S.zoom = 1; wrap.style.zoom = 1;
      setEdit(false);
      setDirty(!!(opts && opts.bytes));
      if (stale) recalc(); // 계산값 없이 저장된 파일(다른 프로그램이 만든 것)은 열 때 한 번 계산한다
      showSheet(visible[0]);
      await loading.set(100, tr('완료'));
      remember(uri, name);
      if (kind === 'xls' && !(opts && opts.bytes)) toast(tr('구형 xls: 값·수식·병합·열 너비를 가져왔습니다(글꼴·색·테두리 제외). 저장은 xlsx 로 합니다.'));
      return true;
    } catch (e) {
      close();
      toast(tr('엑셀 파일을 열지 못했습니다: ') + (e && e.message || e));
      return false;
    } finally {
      root.classList.remove('eum-loading');
    }
  }

  async function xlsxBytes() {
    S.wb.calcProperties.fullCalcOnLoad = true; // 엑셀에서 열 때 수식을 다시 계산하게 한다
    return reattach(await S.wb.xlsx.writeBuffer());
  }
  async function write(uri) {
    await native.write({ uri, data: await blobToB64(new Blob([await xlsxBytes()])) });
  }
  async function saveAs() {
    commit();
    const suggested = S.name.replace(/\.[^.]+$/, '') + '.xlsx';
    try {
      const r = await native.pickSave({ name: suggested, mime: XLSX_MIME });
      if (!r || !r.uri) return;
      await write(r.uri);
      S.uri = r.uri;
      S.name = r.name && /\.xlsx$/i.test(r.name) ? r.name : suggested;
      S.kind = 'xlsx';
      S.confirmed = true;
      remember(S.uri, S.name);
      setDirty(false);
      toast(tr('저장했습니다.'));
    } catch (e) { toast(tr('저장하지 못했습니다: ') + (e && e.message || e)); }
  }
  async function save() {
    commit();
    if (S.kind === 'csv') {
      try {
        await native.write({ uri: S.uri, data: await blobToB64(new Blob([workbookToCsv()])) });
        setDirty(false);
        toast(tr('저장했습니다. (서식은 csv 에 담기지 않습니다)'));
      } catch (e) { toast(tr('저장하지 못했습니다: ') + (e && e.message || e)); }
      return;
    }
    // 매크로 파일(xlsm)은 매크로를 보존할 수 없고 구형 xls 는 쓸 수 없으므로, 원본을 덮어쓰지 않는다.
    if (S.kind !== 'xlsx') { toast(S.kind === 'xls' ? tr('구형 xls 는 xlsx로 따로 저장합니다.') : tr('매크로 파일은 xlsx로 따로 저장합니다.')); return saveAs(); }
    if (!S.confirmed) {
      if (!(await ask(tr('원본 파일에 덮어씁니다.\n셀 값·서식·수식·그림·도형·차트는 유지되지만 피벗 표·매크로는 이 앱이 다루지 못해 빠질 수 있습니다.\n\n(걱정되면 취소하고 「다른 이름으로 저장」을 쓰세요)'), tr('덮어쓰기')))) return;
      S.confirmed = true;
    }
    try {
      await write(S.uri);
      setDirty(false);
      toast(tr('저장했습니다.'));
    } catch (e) {
      toast(tr('원본 위치에는 저장할 수 없어 저장할 곳을 선택합니다.'));
      await saveAs();
    }
  }
  async function share() {
    if (S.dirty) { toast(tr('먼저 저장해 주세요.')); return; }
    window.EumShell.shareSheet(S.uri, S.name);
  }
  function close() {
    root.hidden = true;
    Object.assign(S, { wb: null, ws: null, dirty: false, undo: [], range: null, filter: null, hits: [] });
    if (find && find.isOpen()) find.close();
    if (table) table.textContent = '';
    if (layer) layer.textContent = '';
    S.shapes = [];
  }

  // ── 화면 만들기 ───────────────────────────────────────────
  function build() {
    root = el('div'); root.id = 'eum-sheet'; root.hidden = true;
    const bar = el('header', 'eum-sbar');
    const back = el('button', 'eum-ic', '‹'); back.title = tr('홈'); back.onclick = () => { commit(); window.EumShell.showHome(); };
    titleEl = el('span', 'eum-stitle');
    const bUndo = el('button', 'eum-ic eum-sedit', '↶'); bUndo.title = tr('되돌리기'); bUndo.onclick = undo;
    const bSave = el('button', 'eum-txt eum-sedit', tr('저장')); bSave.onclick = save;
    modeBtn = el('button', 'eum-txt eum-primary', tr('편집')); modeBtn.onclick = () => { commit(); setEdit(!S.edit); };
    const more = el('button', 'eum-ic', '⋮'); more.title = tr('더보기'); more.onclick = () => { menu.hidden = !menu.hidden; };
    bar.append(back, titleEl, bUndo, bSave, modeBtn, more);

    const fx = el('div', 'eum-fx');
    fxAddr = el('span', 'eum-fx-addr');
    fxInput = el('input'); fxInput.type = 'text'; fxInput.readOnly = true; fxInput.autocomplete = 'off';
    fxInput.placeholder = tr('셀을 누르면 내용이 여기에 보입니다');
    fxInput.onkeydown = (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      commit();
      if (S.sel && S.sel.r < S.rendered) select(S.sel.r + 1, S.sel.c);
    };
    const ok = el('button', 'eum-fx-ok eum-sedit', '✓'); ok.title = tr('입력'); ok.onclick = () => { commit(); fxInput.blur(); };
    fx.append(fxAddr, fxInput, ok);

    grid = el('div', 'eum-grid');
    wrap = el('div', 'eum-sheet-wrap');
    table = el('table');
    layer = el('div', 'eum-shapes');
    wrap.append(table, layer);
    grid.append(wrap);
    grid.onclick = (e) => {
      const th = e.target.closest('th');
      if (th && S.ws) {
        // 머리글: 열 전체 또는 행 전체를 고른다
        commit();
        const inHead = !!th.closest('thead'), i = inHead ? th.cellIndex : th.parentNode.rowIndex;
        if (i < 1) return;
        if (inHead) { select(Math.max(1, S.sel ? S.sel.r : 1), i, true); setRange({ r1: 1, c1: i, r2: lastRow(), c2: i, whole: 'c' }); }
        else { select(i, Math.max(1, S.sel ? S.sel.c : 1), true); setRange({ r1: i, c1: 1, r2: i, c2: lastCol(), whole: 'r' }); }
        th.classList.add('rng');
        return;
      }
      const td = e.target.closest('td');
      if (!td) return;
      commit();
      const r = +td.dataset.r, c = +td.dataset.c;
      if (S.rangeMode && S.sel) {
        setRange({ r1: Math.min(S.sel.r, r), c1: Math.min(S.sel.c, c), r2: Math.max(S.sel.r, r + td.rowSpan - 1), c2: Math.max(S.sel.c, c + td.colSpan - 1) });
        return;
      }
      setRange(null);
      select(r, c);
    };
    grid.ondblclick = (e) => { if (S.edit && e.target.closest('td')) fxInput.focus(); };
    grid.onscroll = () => {
      if (S.ws && S.rendered < S.rows && grid.scrollTop + grid.clientHeight > grid.scrollHeight - 600) appendRows();
    };
    // 두 손가락 확대/축소
    let d0 = 0, z0 = 1;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    grid.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { d0 = dist(e.touches); z0 = S.zoom; } }, { passive: true });
    grid.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 2 || !d0) return;
      e.preventDefault();
      S.zoom = Math.max(0.4, Math.min(3, z0 * dist(e.touches) / d0));
      wrap.style.zoom = S.zoom;
    }, { passive: false });
    grid.addEventListener('touchend', (e) => { if (e.touches.length < 2) d0 = 0; }, { passive: true });

    tabs = el('div', 'eum-tabs');
    loading = progressBox('eum-sheet-loading');

    menu = el('div'); menu.id = 'eum-smenu'; menu.hidden = true;
    const sheet = el('div', 'eum-menu-sheet');
    for (const [label, fn] of [[tr('찾기 · 바꾸기'), () => find.open()], [tr('사진 넣기'), addImage], [tr('글 상자 넣기'), addTextBox], [tr('다른 이름으로 저장'), saveAs], [tr('PDF로 저장 · 인쇄'), () => window.EumShell.printView(root, grid, S.name)], [tr('공유'), share]]) {
      const b = el('button', null, label);
      b.onclick = () => { menu.hidden = true; fn(); };
      sheet.append(b);
    }
    menu.append(sheet);
    menu.onclick = (e) => { if (e.target === menu) menu.hidden = true; };

    shapeBar = el('div', 'eum-shapebar'); shapeBar.hidden = true;
    for (const [label, cls, fn] of [[tr('글 수정'), 'eum-shape-text', editShapeText], [tr('삭제'), 'eum-shape-del', deleteShape], [tr('선택 해제'), '', () => selectShape(null)]]) {
      const b = el('button', cls || null, label); b.onclick = fn; shapeBar.append(b);
    }
    shapeSheet = el('div', 'eum-edit-sheet'); shapeSheet.hidden = true;

    find = findBar(finder);
    buildTools();
    root.append(bar, fx, tools, find.el, grid, tabs, loading, menu, shapeBar, shapeSheet);
    document.body.append(root);
  }

  /** 뒤로 가기. 처리했으면 true */
  function back() {
    if (!S.wb || root.hidden) return false;
    if (!menu.hidden) { menu.hidden = true; return true; }
    if (document.activeElement === fxInput) { fxInput.blur(); return true; }
    if (find.isOpen()) { find.close(); return true; }
    commit();
    return false;
  }

  build();
  window.EumSheet = {
    open, back, close,
    isOpen: () => !!S.wb,
    name: () => S.name,
    isDirty: () => S.dirty,
    state: () => ({ rev: S.rev, changedAt: S.changedAt, uri: S.uri, name: S.name }),
    snapshot: async () => new Uint8Array(await xlsxBytes()),
    show: () => { root.hidden = false; },
  };
})();
