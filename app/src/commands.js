// ===== 명령 목록 · 리본 구성 · 아이콘 =====
// [id, 한글 이름, 영문 명령, 단축]
export const CMDS = [
  ['line', '선', 'LINE', 'L'], ['poly', '폴리선', 'PLINE', 'PL'], ['circle', '원', 'CIRCLE', 'C'], ['arc', '호', 'ARC', 'A'],
  ['rect', '직사각형', 'RECTANG', 'REC'], ['polygon', '다각형', 'POLYGON', 'POL'], ['ellipse', '타원', 'ELLIPSE', 'EL'], ['spline', '스플라인', 'SPLINE', 'SPL'],
  ['hatch', '해치', 'HATCH', 'H'], ['point', '점', 'POINT', 'PO'], ['wall', '벽(이중선)', 'WALL', 'WA'], ['text', '문자', 'TEXT', 'DT'],
  ['move', '이동', 'MOVE', 'M'], ['copy', '복사', 'COPY', 'CO'], ['rotate', '회전', 'ROTATE', 'RO'], ['mirror', '대칭', 'MIRROR', 'MI'],
  ['scale', '축척', 'SCALE', 'SC'], ['stretch', '신축', 'STRETCH', 'S'], ['offset', '간격띄우기', 'OFFSET', 'O'],
  ['arrayrect', '직사각형 배열', 'ARRAYRECT', 'AR'], ['arraypolar', '원형 배열', 'ARRAYPOLAR', 'ARP'],
  ['trim', '자르기', 'TRIM', 'TR'], ['extend', '연장', 'EXTEND', 'EX'], ['break', '끊기', 'BREAK', 'BR'],
  ['fillet', '모깎기', 'FILLET', 'F'], ['chamfer', '모따기', 'CHAMFER', 'CHA'], ['join', '결합', 'JOIN', 'J'], ['lengthen', '길이 조정', 'LENGTHEN', 'LEN'],
  ['explode', '분해', 'EXPLODE', 'X'], ['erase', '지우기', 'ERASE', 'E'], ['matchprop', '특성 일치', 'MATCHPROP', 'MA'], ['group', '그룹', 'GROUP', 'G'], ['ungroup', '그룹 해제', 'UNGROUP', 'UG'],
  ['dimlin', '선형', 'DIMLINEAR', 'DLI'], ['qdim', '빠른 치수', 'QDIM', 'QD'], ['dimali', '정렬', 'DIMALIGNED', 'DAL'], ['dimang', '각도', 'DIMANGULAR', 'DAN'],
  ['dimrad', '반지름', 'DIMRADIUS', 'DRA'], ['dimdia', '지름', 'DIMDIAMETER', 'DDI'], ['dimcont', '연속', 'DIMCONTINUE', 'DCO'], ['dimbase', '기준선', 'DIMBASELINE', 'DBA'],
  ['leader', '지시선', 'LEADER', 'LE'], ['tol', '기하공차', 'TOLERANCE', 'TOL'], ['datum', '데이텀', 'DATUM', 'DAT'],
  ['insert', '블록 삽입', 'INSERT', 'I'], ['block', '블록 만들기', 'BLOCK', 'B'], ['frame', '도면틀', 'FRAME', 'TITLE'], ['paste', '붙여넣기', 'PASTECLIP', 'PASTE'],
  ['symbols', '기호 모음', 'SYMBOLS', 'SYM'], ['pvarray', '태양광 배열', 'PVARRAY', 'PV'], ['chainage', '측점', 'CHAINAGE', 'STA'], ['slope', '경사 표시', 'SLOPE', 'SLP'], ['qto', '물량 산출', 'QTO', 'QTY'],
  ['dist', '거리', 'DIST', 'DI'], ['area', '면적', 'AREA', 'AA'], ['id', '좌표', 'ID', 'ID'], ['divide', '등분할', 'DIVIDE', 'DIV'], ['measure', '길이 분할', 'MEASURE', 'ME'],
  ['selsim', '유사 선택', 'SELECTSIMILAR', 'SS'], ['selall', '전체 선택', 'SELECTALL', 'ALL'], ['list', '목록', 'LIST', 'LI'],
  ['textedit', '문자 편집', 'TEXTEDIT', 'ED'], ['dimstyle', '치수 스타일', 'DIMSTYLE', 'D'], ['dimreassoc', '참조 다시 지정', 'DIMREASSOCIATE', 'DRE'], ['dimdisassoc', '연결 해제', 'DIMDISASSOCIATE', 'DDA'], ['dimstatus', '연결 상태', 'DIMSTATUS', 'DST'],
  ['zoomext', '범위 줌', 'ZOOM E', 'ZE'], ['zoomin', '확대', 'ZOOM IN', 'ZI'], ['zoomout', '축소', 'ZOOM OUT', 'ZO'], ['zoompaper', '용지 전체', 'ZOOM PAPER', 'ZPA'], ['zoomprev', '이전 줌', 'ZOOM P', 'ZP'], ['zoomwin', '윈도우 줌', 'ZOOM W', 'ZW'], ['pan', '화면 이동', 'PAN', 'P'],
  ['plot', 'PDF로 플롯', 'PLOT', 'PLOT'], ['plotview', '화면 맞춤 플롯', 'PLOTVIEW', 'PV2'], ['open', 'DXF·JSON 열기', 'OPEN', 'OPEN'], ['merge', '도면 합치기', 'DXFMERGE', 'XA'], ['compare', '도면 비교', 'COMPARE', 'DWGCOMPARE'],
  ['script', '스크립트 (.scr)', 'SCRIPT', 'SCR'], ['macro', '매크로 기록', 'MACRO', 'MACRO'], ['actstop', '기록 끝', 'ACTSTOP', 'ACTSTOP'], ['macroplay', '매크로 재생', 'MACROPLAY', 'MPLAY'],
  ['legend', '프로젝트 범례', 'LEGEND', 'LEG'], ['legendsel', '선택 → 범례 기호', 'LEGENDADD', 'LGA'], ['legendtable', '범례표 넣기', 'LEGENDTABLE', 'LGT'], ['legendcheck', '범례 검사', 'LEGENDCHECK', 'LGC'],
  ['help', '도움말', 'HELP', '?'], ['select', '선택', 'SELECT', 'SEL'],
];
export const CMD = Object.fromEntries(CMDS.map(([id, k, en, key]) => [id, { id, k, en, key }]));
export const ALIAS = {};
for (const [id, k, en, key] of CMDS) { ALIAS[key.toUpperCase()] = id; ALIAS[en.toUpperCase().replace(/\s/g, '')] = id; ALIAS[k.replace(/\s/g, '')] = id; }
Object.assign(ALIAS, { DIM: 'dimlin', DTEXT: 'text', MTEXT: 'text', T: 'text', CP: 'copy', DEL: 'erase', DIST: 'dist', Z: 'zoomext', ZOOM: 'zoomext', U: 'undo', UNDO: 'undo', REDO: 'redo', AREA: 'area', TOLERANCE: 'tol', SAVE: 'savejson', DXFOUT: 'savedxf', QSAVE: 'savejson', NEW: 'new', LAYER: 'layer', LA: 'layer', REGEN: 'regen', RE: 'regen', '선': 'line', '원': 'circle' });

// 리본: 탭 → 그룹 → [큰 버튼들], [작은 버튼들]
export const RIBBON = {
  홈: [
    ['그리기', ['line', 'poly'], ['circle', 'arc', 'rect', 'polygon', 'ellipse', 'spline', 'hatch', 'point', 'wall', 'text']],
    ['수정', [], ['move', 'copy', 'rotate', 'mirror', 'scale', 'stretch', 'offset', 'arrayrect', 'arraypolar', 'trim', 'extend', 'break', 'fillet', 'chamfer', 'join', 'lengthen', 'explode', 'erase', 'matchprop', 'group', 'ungroup']],
    ['주석', ['dimlin', 'qdim'], ['dimali', 'dimang', 'dimrad', 'dimdia', 'dimcont', 'dimbase', 'leader', 'tol', 'datum']],
    ['블록·도면', ['insert'], ['block', 'frame', 'paste']],
    ['범례', ['legend'], ['legendsel', 'legendtable', 'legendcheck']],
    ['분야 도구', ['symbols', 'pvarray'], ['chainage', 'slope', 'qto']],
    ['유틸리티', [], ['dist', 'area', 'id', 'divide', 'measure', 'selsim', 'selall', 'list']],
  ],
  주석: [
    ['치수', ['dimlin', 'dimali', 'dimang', 'dimrad', 'dimdia', 'dimcont', 'dimbase', 'qdim'], []],
    ['기하공차', ['tol', 'datum'], []],
    ['문자·지시선', ['text', 'leader'], []],
    ['블록', ['insert', 'block'], []],
    ['문자·치수 스타일', ['textedit', 'dimstyle'], []],
    ['도면', ['frame'], []],
    ['범례', ['legend', 'legendtable'], ['legendsel', 'legendcheck']],
    ['치수 연결', ['dimreassoc', 'dimdisassoc', 'dimstatus'], []],
  ],
  보기: [
    ['탐색', ['zoomext'], ['zoomin', 'zoomout', 'zoompaper', 'zoomprev', 'zoomwin', 'pan']],
    ['표시', [], ['v:bg', 'v:grid', 'v:lw', 'v:mono', 'v:fill', 'v:polar', 'v:wheel']],
    ['패널', [], ['v:left', 'v:right', 'v:cmdbig']],
  ],
  출력: [
    ['가져오기', ['open', 'merge'], []],
    ['플롯', ['plot'], ['plotview']],
    ['내보내기', ['x:dxf', 'x:json', 'x:dwg', 'x:svg', 'x:png', 'x:csv'], []],
    ['자동화', [], ['script', 'macro', 'actstop', 'macroplay']],
    ['협업', ['compare'], []],
  ],
};
export const VIEW_LABEL = { 'v:bg': '배경 검정/흰색', 'v:grid': '그리드 (F7)', 'v:lw': '선가중치', 'v:mono': '원본 색', 'v:fill': '채움 표시', 'v:polar': '극좌표 추적 (F10)', 'v:wheel': '휠·트랙패드 모드', 'v:left': '순서·도면층', 'v:right': '특성', 'v:cmdbig': '명령 기록 크게 (F2)', 'x:dxf': 'DXF', 'x:json': 'JSON 원본', 'x:dwg': 'DWG', 'x:svg': 'SVG', 'x:png': 'PNG', 'x:csv': '물량 CSV' };

// 아이콘 (24 그리드 선 그림)
export const ICON = {
  line: 'M4 20L20 4', poly: 'M3 19l5-10 6 6 7-11', circle: 'M12 4a8 8 0 1 0 .01 0', arc: 'M4 18A10 10 0 0 1 20 18', rect: 'M4 6h16v12H4z',
  polygon: 'M12 3l8 6-3 10H7L4 9z', ellipse: 'M12 6c5 0 9 2.7 9 6s-4 6-9 6-9-2.7-9-6 4-6 9-6z', spline: 'M3 17c4-12 7 6 10-3s5-7 8-6', hatch: 'M4 4h16v16H4zM4 12l8-8M4 20L20 4M12 20l8-8',
  point: 'M12 8v8M8 12h8M12 11.2a.8.8 0 1 0 .01 0', wall: 'M3 8h18M3 14h18M3 8v6M21 8v6', text: 'M5 5h14M12 5v14M9 19h6',
  move: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M21 12l-3-3M21 12l-3 3', copy: 'M8 8h11v11H8zM5 16V5h11', rotate: 'M20 12a8 8 0 1 1-3-6.2M20 4v5h-5', mirror: 'M12 3v18M9 6L4 18h5zM15 6l5 12h-5z',
  scale: 'M4 20h7v-7H4zM11 13l9-9M14 4h6v6', stretch: 'M3 9h8v6H3zM11 12h10M18 9l3 3-3 3', offset: 'M4 16L16 4M8 20L20 8', arrayrect: 'M4 4h5v5H4zM15 4h5v5h-5zM4 15h5v5H4zM15 15h5v5h-5z', arraypolar: 'M12 3a2 2 0 1 0 .01 0M19 10a2 2 0 1 0 .01 0M5 10a2 2 0 1 0 .01 0M8 18a2 2 0 1 0 .01 0M16 18a2 2 0 1 0 .01 0',
  trim: 'M6 6l12 12M6 18l5-5M14 10l4-4', extend: 'M3 12h12M15 12l-3-3M15 12l-3 3M20 4v16', break: 'M3 12h7M14 12h7M10 9v6M14 9v6', fillet: 'M4 20V10a6 6 0 0 1 6-6h10', chamfer: 'M4 20V10l6-6h10',
  join: 'M3 12h7M14 12h7M10 12h4M10 9l4 6', lengthen: 'M3 12h14M17 8l4 4-4 4M3 8v8', explode: 'M12 12l-6-6M12 12l6-6M12 12l-6 6M12 12l6 6M12 3v3M3 12h3M18 12h3M12 18v3', erase: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', matchprop: 'M14 4l6 6-9 9H5v-6zM12 6l6 6', group: 'M3 3h7v7H3zM14 14h7v7h-7zM10 6.5h4v11h-4', ungroup: 'M3 3h7v7H3zM14 14h7v7h-7z',
  dimlin: 'M4 7v10M20 7v10M4 12h16M7 10l-3 2 3 2M17 10l3 2-3 2', qdim: 'M3 7v10M10 7v10M21 7v10M3 12h18', dimali: 'M4 16L16 4M7 19L19 7M5.5 17.5l12-12', dimang: 'M4 20h16M4 20L16 6M10 20a6 6 0 0 0-1.6-4.5', dimrad: 'M12 12l6-6M12 4a8 8 0 1 0 .01 0', dimdia: 'M6 18L18 6M12 4a8 8 0 1 0 .01 0', dimcont: 'M3 8v8M10 8v8M17 8v8M3 12h14', dimbase: 'M3 6v14M12 12v8M20 6v14M3 16h9M3 9h17',
  leader: 'M4 20l8-8h8M4 20l1-4M4 20l4-1', tol: 'M3 8h18v8H3zM9 8v8M15 8v8', datum: 'M8 4h8v8H8zM12 12v5M9 20h6l-3-3z',
  insert: 'M4 9h11v11H4zM14 4h6v6M20 4l-8 8', block: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', frame: 'M3 4h18v16H3zM13 15h8M13 15v5', paste: 'M8 4h8v3H8zM6 6H4v15h16V6h-2',
  symbols: 'M4 4h6v6H4zM17 7a3 3 0 1 0 .01 0M4 17l3-3 3 3-3 3zM14 14h6v6h-6z', pvarray: 'M3 8h18l-2 10H5zM9 8l-1 10M15 8l1 10M4 13h16', chainage: 'M3 18c5-8 12-10 18-12M7 14v4M12 10v4M17 7v4', slope: 'M3 18L21 8M17 8h4v4', qto: 'M4 4h16v16H4zM4 9h16M4 14h16M10 4v16',
  dist: 'M3 17l14-14 4 4-14 14zM7 13l2 2M10 10l2 2M13 7l2 2', area: 'M4 18l4-12 12 4-4 8z', id: 'M12 3v18M3 12h18M12 9a3 3 0 1 0 .01 0', divide: 'M3 12h18M7 9v6M12 9v6M17 9v6', measure: 'M3 12h18M6 10v4M10 10v4M14 10v4M18 10v4',
  selsim: 'M4 4h6v6H4zM14 14h6v6h-6zM16 4l4 4M4 16l4 4', selall: 'M3 3h18v18H3zM3 3l18 18', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  textedit: 'M5 5h10M10 5v12M14 18l6-6 2 2-6 6h-2z', dimstyle: 'M4 8v8M20 8v8M4 12h16M12 3v4', dimreassoc: 'M4 12h6M14 12h6M10 9l4 6M10 15l4-6', dimdisassoc: 'M4 12h6M14 12h6M9 8l6 8', dimstatus: 'M12 3a9 9 0 1 0 .01 0M8 12l3 3 5-6',
  zoomext: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5M9 9h6v6H9z', zoomin: 'M10 4a6 6 0 1 0 .01 0M20 20l-5.5-5.5M7 10h6M10 7v6', zoomout: 'M10 4a6 6 0 1 0 .01 0M20 20l-5.5-5.5M7 10h6', zoompaper: 'M5 3h14v18H5zM9 8h6M9 12h6', zoomprev: 'M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10', zoomwin: 'M4 4h10v10H4zM14 14l6 6', pan: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3',
  plot: 'M6 9V3h12v6M6 18H3v-8h18v8h-3M6 14h12v7H6z', plotview: 'M3 5h18v12H3zM8 21h8M7 9h10v4H7z', open: 'M3 7h7l2 2h9v11H3zM12 17v-6M9 14l3-3 3 3', merge: 'M6 3v6a6 6 0 0 0 6 6h6M18 15l-3-3M18 15l-3 3M6 21v-6', compare: 'M4 4h7v16H4zM13 4h7v16h-7zM7 9h1M16 13h1',
  script: 'M5 4h14v16H5zM8 9l3 3-3 3M13 15h3', macro: 'M12 7a5 5 0 1 0 .01 0', actstop: 'M7 7h10v10H7z', macroplay: 'M8 5l11 7-11 7z', legend: 'M3 4h18v16H3zM9 4v16M5 8h2M5 12h2M5 16h2M12 8h6M12 12h6M12 16h6', legendsel: 'M4 4h7v7H4zM14 6h7M14 9h5M4 15h7M14 15l3 3 4-5', legendtable: 'M3 5h18v14H3zM8 5v14M3 10h18M3 15h18', legendcheck: 'M3 4h12v16H3zM6 9h6M6 13h4M15 16l2 2 4-5', help: 'M12 3a9 9 0 1 0 .01 0M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 1-1 1.7M12 17h.01', select: 'M5 3l12 9-5 1 3 6-2 1-3-6-4 4z',
  'x:dxf': 'M6 3h9l4 4v14H6zM9 13h6M9 17h6', 'x:json': 'M8 4c-2 0-2 2-2 4s-2 4-2 4 2 2 2 4 0 4 2 4M16 4c2 0 2 2 2 4s2 4 2 4-2 2-2 4 0 4-2 4', 'x:dwg': 'M6 3h9l4 4v14H6zM9 12l2 4 2-4 2 4', 'x:svg': 'M6 3h9l4 4v14H6zM9 16c2-6 4 2 6-4', 'x:png': 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01', 'x:csv': 'M4 4h16v16H4zM4 10h16M10 4v16',
  'v:bg': 'M12 3a9 9 0 1 0 0 18z', 'v:grid': 'M4 4h16v16H4zM4 10h16M4 15h16M10 4v16M15 4v16', 'v:lw': 'M4 6h16M4 12h16M4 18h16', 'v:mono': 'M12 3a9 9 0 1 0 .01 0M12 3v18', 'v:fill': 'M5 5h14v14H5z', 'v:polar': 'M12 20V4M12 20L19 8M12 20L5 8', 'v:wheel': 'M9 3h6a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM12 7v3',
  'v:left': 'M3 4h18v16H3zM9 4v16', 'v:right': 'M3 4h18v16H3zM15 4v16', 'v:cmdbig': 'M3 5h18v14H3zM6 15l3-3-3-3M11 15h6',
  new: 'M6 3h9l4 4v14H6zM12 11v6M9 14h6', undo: 'M9 7L4 12l5 5M4 12h11a5 5 0 0 1 5 5', redo: 'M15 7l5 5-5 5M20 12H9a5 5 0 0 0-5 5', theme: 'M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z',
};
export const SNAPNAME = { end: '끝점', mid: '중간점', cen: '중심', qua: '사분점', int: '교차점', nea: '근처점', ins: '삽입점', nod: '노드', per: '수직', tan: '접점' };
