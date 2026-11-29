// ===== AI 도면 요청 (캐디) =====
import { uid, extents } from './geom.js';

const SCHEMA = `너는 2D CAD 제도 AI "캐디"다. 사용자의 한국어 요청을 계획하고 CAD 편집 명령(JSON)으로 바꾼다.
좌표계: 단위 mm, X 오른쪽+, Y 위쪽+. 각도는 라디안(호 a1→a2 반시계), "deg":true를 주면 도(°) 단위.
도면층(관례): 0, 외형선, 숨은선, 중심선, 가상선, 치수, 문자, 해치, 가는선, 도면틀 — 알맞은 층에 넣어라(중심선은 "중심선", 치수는 "치수").
엔티티 형식:
- {"type":"line","p1":{"x":0,"y":0},"p2":{"x":100,"y":0}}
- {"type":"rect","p1":{x,y},"p2":{x,y}}  (대각 두 점)
- {"type":"poly","pts":[{x,y},...],"closed":true|false}
- {"type":"circle","c":{x,y},"r":50}
- {"type":"arc","c":{x,y},"r":50,"a1":0,"a2":90,"deg":true}
- {"type":"ellipse","c":{x,y},"rx":50,"ry":30,"rot":0}
- {"type":"spline","pts":[{x,y},...],"closed":false}
- {"type":"hatch","loops":[[{x,y},...]],"pat":"ANSI31|ANSI37|SOLID|NET|DOTS","sc":1}   (단면 해치)
- {"type":"text","p":{x,y},"h":5,"text":"문자","rot":0,"align":"left|center"}
- {"type":"leader","pts":[{x,y}(화살표 끝),{x,y}],"text":"설명","h":3.5}
- {"type":"tol","p":{x,y},"h":3.5,"cells":["⌖","Ø0.1","A","B"]}   (기하공차 기입틀: ⏤ ⏥ ○ ⌭ ⌒ ⌓ ∠ ⫽ ⟂ ⌖ ◎ ⌯ ↗)
- {"type":"datum","p":{x,y},"h":3.5,"letter":"A"}
- 기호(블록) 삽입 {"type":"insert","name":"블록 이름","p":{x,y},"sx":10,"sy":10,"rot":0}  (name은 아래 '사용할 기호' 목록에 있는 이름만 가능, 축척은 목록의 기본 축척)
- 선형치수 {"type":"dim","kind":"aligned"|"horizontal"|"vertical","a":{x,y},"b":{x,y},"off":15,"th":3.5}
  연관치수는 점 대신 {"ref":{"id":"엔티티id","key":"p1|p2|mid|c|v0|v1..|q0..q3"}} (형상이 바뀌면 치수가 따라감)
- 원 치수 {"type":"dim","kind":"radius"|"diameter","ref":"원id","angle":0.785,"th":3.5}
- 각도 치수 {"type":"dim","kind":"angular","c":{x,y},"p1":{x,y},"p2":{x,y},"r":30}
공통 선택 속성: "layer", "id"(같은 응답 안 치수 ref용 짧은 고유 문자열), "color":"#rrggbb", "lt":"solid|dash|center|phantom".
명령(ops): {"op":"add","entity":{...}} / {"op":"update","id":"기존id","entity":{...}} / {"op":"delete","id":"기존id"} / {"op":"addLayer","name":"","color":"#rrggbb","lt":"solid"} / {"op":"clear"}(전부 지우라고 할 때만)
작업은 제도 순서(중심선 → 외형 → 해치 → 치수 → 문자)로 단계를 나누고, 각 단계에 같은 결과를 내는 AutoCAD식 명령 예시(cmd)를 적어라.
실제 설계 관례(벽 두께, 문 폭, 볼트 규격, 전기 기호 등)를 지키고, 치수 요청 시 연관치수로 넣어라. 기존 도형과 겹치지 않게 빈 곳에 배치하라.
반드시 아래 JSON 하나만 출력:
{"message":"사용자에게 할 한국어 짧은 설명","steps":[{"title":"단계 이름","cmd":"LINE 0,0 @100,0 ...","ops":[...]}]}`;

export async function askCaddy(sample, request, ents, layers, history, opt = {}) {
  const brief = ents.slice(0, 400).map((e) => { const o = { ...e }; delete o.color; if (o.type === 'hatch') o.loops = o.loops.map((l) => l.slice(0, 8)); return o; });
  const legend = opt.legend && opt.legend.items.length
    ? `\n사용할 기호 (프로젝트 범례 "${opt.legend.name}"${opt.legend.strict ? ' — 이 목록에 있는 기호만 써라. 목록에 없는 기호는 직접 그리지 말고 message로 알려라' : ''}):\n` + opt.legend.items.map((it) => `- "${it.name}"${it.desc ? ` (${it.desc})` : ''}, 기본 축척 ${it.sc || 1}, 크기 약 ${it.size}`).join('\n')
    : (opt.symbols && opt.symbols.length ? `\n사용할 수 있는 기호(블록): ${opt.symbols.slice(0, 60).map((n) => `"${n}"`).join(', ')} (기본 축척 10, 약 10 단위 크기)` : '');
  const ctx = `현재 도면층: ${JSON.stringify(layers.map((l) => ({ name: l.name, color: l.color, lt: l.lt })))}${legend}
현재 엔티티(${ents.length}개${ents.length > 400 ? ', 앞 400개만' : ''}): ${JSON.stringify(brief, (k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v))}`;
  const photo = opt.images && opt.images.length
    ? `\n\n첨부 사진 ${opt.images.length}장: 손스케치·현장 사진·종이 도면·평면도일 수 있다. 사진의 형상과 치수 표기를 읽어 CAD 도면으로 옮겨라. 치수가 적혀 있으면 그대로 따르고, 없으면 사진 비율로 합리적인 mm 치수를 추정하고 message에 추정했다고 밝혀라. 전기·통신 기호가 보이면 범례 기호(insert)로 바꿔 넣어라. 글자는 text로 옮겨라.`
    : '';
  const msgs = [];
  for (const h of history.slice(-6)) if (h.content) msgs.push({ role: h.role, content: h.content });
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  msgs.push({ role: 'user', content: `${SCHEMA}\n\n${ctx}${photo}\n\n요청: ${request || '첨부 사진을 도면으로 그려줘'}` });
  const res = await sample(msgs, { ...mopts(opt.model), cache: false, ...(opt.images && opt.images.length ? { images: opt.images } : {}) });
  const r = parseReply(res.text);
  r.applied = appliedName(res);
  return r;
}

// 범례표 사진 → 기호 정의
function mopts(m) {
  if (!m) return { modelTier: 'complex' };
  const o = { modelTier: m.modelTier || 'complex' };
  if (m.model) o.model = m.model;
  if (m.effort) o.effort = m.effort;
  return o;
}
function appliedName(res) {
  const a = res && res.modelApplied; if (!a) return '';
  if (typeof a === 'string') return a;
  return [a.model || a.tier || a.modelTier, a.effort].filter(Boolean).join(' · ');
}
export async function askLegend(sample, images, note, model) {
  const prompt = `너는 전기·통신 CAD 도면의 범례표를 읽는 AI다. 첨부 사진은 범례표(기호와 명칭이 나란히 적힌 표)다.
표의 각 줄마다 기호 모양을 CAD 엔티티로 정확히 다시 그리고, 명칭과 설명(규격 등)을 읽어라.
기호 좌표: 기호의 중심이 (0,0), 기호 전체가 대략 가로·세로 10 단위 안에 들어가게 그려라. Y는 위쪽+.
기호를 이루는 엔티티 형식 (layer는 쓰지 마라):
- {"type":"line","p1":{"x":-5,"y":0},"p2":{"x":5,"y":0}}
- {"type":"circle","c":{"x":0,"y":0},"r":5}
- {"type":"arc","c":{"x":0,"y":0},"r":5,"a1":0,"a2":180,"deg":true}
- {"type":"poly","pts":[{x,y},...],"closed":true}
- {"type":"hatch","pat":"SOLID","loops":[[{x,y},...]]}   (검게 칠한 부분)
- {"type":"text","p":{x,y},"h":3,"text":"E","align":"center"}   (기호 안의 글자, p는 글자 기준선 시작/가운데)
명칭이 같은 줄이 두 번 나오지 않게 하고, 표 제목·머리글 줄은 기호로 만들지 마라.${note ? `
사용자 메모: ${note}` : ''}
반드시 JSON 하나만 출력: {"project":"표에 프로젝트·공사명이 보이면 그 이름, 없으면 빈 문자열","symbols":[{"name":"명칭","desc":"설명·규격(없으면 빈 문자열)","ents":[...]}]}`;
  const o = await sample.json(prompt, { ...mopts(model), cache: false, images });
  if (!o || !Array.isArray(o.symbols)) throw new Error('범례를 읽지 못했습니다.');
  return o;
}

export function parseReply(text) {
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  if (s < 0 || e < 0) throw new Error('AI 응답을 해석하지 못했습니다.');
  const o = JSON.parse(text.slice(s, e + 1));
  let steps = Array.isArray(o.steps) ? o.steps.filter((x) => x && Array.isArray(x.ops)).map((x) => ({ title: String(x.title || ''), cmd: String(x.cmd || ''), ops: x.ops })) : [];
  if (!steps.length && Array.isArray(o.ops)) steps = [{ title: '도면', cmd: '', ops: o.ops }];
  return { message: String(o.message || '완료했습니다.'), steps, ops: steps.flatMap((x) => x.ops) };
}

// AI 연결이 없을 때 쓰는 규칙 기반 해석기
export function localCaddy(req, ents) {
  const r = localCaddy0(req, ents);
  return { ...r, steps: r.ops.length ? [{ title: '도면', cmd: '', ops: r.ops }] : [] };
}
function localCaddy0(req, ents) {
  const t = req.replace(/\s+/g, ' ').trim();
  const num = (re) => { const m = t.match(re); return m ? +m[1] : null; };
  const ops = [];
  const ex = extents(ents);
  const gap = ex ? Math.max(20, (ex.x2 - ex.x1) * 0.1) : 0;
  const ox = num(/x\s*=\s*(-?\d+(?:\.\d+)?)/i) ?? (ex ? ex.x2 + gap : 0), oy = num(/y\s*=\s*(-?\d+(?:\.\d+)?)/i) ?? (ex ? ex.y1 : 0);
  const dimOn = /치수/.test(t);
  let m;
  if ((m = t.match(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/)) && /(사각|직사각|박스|방|네모|rect)/i.test(t)) {
    const w = +m[1], h = +m[2], id = uid();
    ops.push({ op: 'add', entity: { id, type: 'rect', p1: { x: ox, y: oy }, p2: { x: ox + w, y: oy + h } } });
    if (dimOn) {
      ops.push({ op: 'add', entity: { type: 'dim', kind: 'horizontal', a: { ref: { id, key: 'v0' } }, b: { ref: { id, key: 'v1' } }, off: -Math.max(10, h * 0.15) } });
      ops.push({ op: 'add', entity: { type: 'dim', kind: 'vertical', a: { ref: { id, key: 'v1' } }, b: { ref: { id, key: 'v2' } }, off: Math.max(10, w * 0.15) } });
    }
    return { message: `${w}×${h} 사각형을 그렸습니다${dimOn ? ' (연관치수 포함)' : ''}.`, ops };
  }
  if (/원/.test(t) && (m = t.match(/(반지름|반경|R|지름|직경|Ø|D)\s*(\d+(?:\.\d+)?)/i))) {
    const r = /지름|직경|Ø|^D/i.test(m[1]) ? +m[2] / 2 : +m[2], id = uid();
    ops.push({ op: 'add', entity: { id, type: 'circle', c: { x: ox, y: oy }, r } });
    if (dimOn) ops.push({ op: 'add', entity: { type: 'dim', kind: /지름|직경/.test(m[1]) ? 'diameter' : 'radius', ref: id, angle: Math.PI / 4 } });
    return { message: `반지름 ${r} 원을 그렸습니다.`, ops };
  }
  if (/선/.test(t) && (m = t.match(/(?:길이)?\s*(\d+(?:\.\d+)?)\s*(?:mm)?\s*(?:짜리)?/))) {
    const L = +m[1], a = (num(/(-?\d+(?:\.\d+)?)\s*도/) || 0) * Math.PI / 180, id = uid();
    ops.push({ op: 'add', entity: { id, type: 'line', p1: { x: ox, y: oy }, p2: { x: ox + L * Math.cos(a), y: oy + L * Math.sin(a) } } });
    if (dimOn) ops.push({ op: 'add', entity: { type: 'dim', kind: 'aligned', a: { ref: { id, key: 'p1' } }, b: { ref: { id, key: 'p2' } }, off: 10 } });
    return { message: `길이 ${L} 선을 그렸습니다.`, ops };
  }
  if (/(다각형|육각형|오각형|삼각형|팔각형)/.test(t)) {
    const n = /삼각/.test(t) ? 3 : /오각/.test(t) ? 5 : /육각/.test(t) ? 6 : /팔각/.test(t) ? 8 : (num(/(\d+)\s*각/) || 6);
    const r = num(/(?:반지름|크기|변|R)\s*(\d+(?:\.\d+)?)/i) || 50, pts = [];
    for (let i = 0; i < n; i++) pts.push({ x: ox + r * Math.cos(Math.PI / 2 + (i * 2 * Math.PI) / n), y: oy + r * Math.sin(Math.PI / 2 + (i * 2 * Math.PI) / n) });
    ops.push({ op: 'add', entity: { type: 'poly', pts, closed: true } });
    return { message: `정${n}각형을 그렸습니다.`, ops };
  }
  if (/(전부|모두|다)\s*(지워|삭제)/.test(t)) return { message: '도면을 비웠습니다.', ops: [{ op: 'clear' }] };
  if ((m = t.match(/["“](.+?)["”]/)) && /(글자|문자|텍스트|써)/.test(t)) {
    ops.push({ op: 'add', entity: { type: 'text', p: { x: ox, y: oy }, h: num(/높이\s*(\d+(?:\.\d+)?)/) || 5, text: m[1] } });
    return { message: '문자를 넣었습니다.', ops };
  }
  return { message: 'AI 연결 없이 이해할 수 있는 요청은 "300x200 사각형 치수 넣어줘", "반지름 50 원", "길이 100 선 30도", "육각형 반지름 40", "\"제목\" 글자 써줘" 같은 형식입니다. 화면 상단의 AI 연결이 켜지면 자유로운 문장으로 요청할 수 있어요.', ops: [] };
}
