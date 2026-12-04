// 선 아이콘(디자인 C): 도구·메뉴의 이모지 자리를 같은 굵기의 선 그림으로 바꾼다. 없는 기호는 글자 그대로 둔다.
const P = {
  '✋': '<path d="M8 12V5.5a1.5 1.5 0 013 0V11M11 10.5V4.5a1.5 1.5 0 013 0V11M14 10V6.5a1.5 1.5 0 013 0V14a7 7 0 01-7 7h-.5a6 6 0 01-4.6-2.2L3.6 16.3a1.6 1.6 0 012.5-2L8 16V12"/>',
  '🔍': '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5"/>',
  '✎': '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
  '▬': '<path d="M4 21h16"/><path d="M7 17l2-4 8-8 3 3-8 8z"/><path d="M7 17h4"/>',
  'T': '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  '🖼': '<rect x="3" y="5" width="18" height="14" rx="1.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4 4 3 3-2 4 3"/>',
  '✐': '<path d="M4 7h10M4 12h6M4 17h5"/><path d="M13 20l1-3 6-6 2 2-6 6z"/>',
  '☑': '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 12l3 3 5-6"/>',
  '📏': '<path d="M3 16L16 3l5 5L8 21z"/><path d="M7 12l2 2M10 9l2 2M13 6l2 2"/>',
  '▤': '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  '←': '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  '⬠': '<path d="M12 3l9 6.5-3.4 10.5H6.4L3 9.5z"/>',
  '✓': '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  '↶': '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
  '☰': '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  '⤢': '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  '▼': '<path d="M6 9l6 6 6-6"/>',
  '▲': '<path d="M6 15l6-6 6 6"/>',
  '✕': '<path d="M6 6l12 12M18 6L6 18"/>',
  '◉': '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
  '🧹': '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
  'ℹ': '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  '💾': '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h8V3M8 21v-7h8v7"/>',
  '📄': '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 13h6M9 17h4"/>',
  '📤': '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 13v7h14v-7"/>',
  '📐': '<path d="M4 20V4l16 16z"/><path d="M8 16V12l4 4z"/>',
  '▭': '<rect x="4" y="6" width="16" height="12" rx="1"/>',
  '◯': '<ellipse cx="12" cy="12" rx="8.5" ry="7"/>',
  '╱': '<path d="M5 19L19 5"/>',
  '➚': '<path d="M5 19L19 5M10 5h9v9"/>',
  '‹': '<path d="M15 5l-7 7 7 7"/>',
  '⋮': '<circle cx="12" cy="5.5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="18.5" r="1.2"/>',
  '📂': '<path d="M3 6h6l2 2h10v11H3z"/>',
};

export function ico(sym, size = 22) {
  const d = P[sym];
  if (!d) return sym;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
}
