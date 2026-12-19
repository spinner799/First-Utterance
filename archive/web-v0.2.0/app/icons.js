/**
 * 首言 · 几何图标集
 * 全部是 24×24、只用基础几何形（线、圆、方、三角）构造的描边图标，
 * 与界面「平面 + 长条方块」的设计语言保持一致。
 */

const wrap = (inner) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

export const ICONS = {
  /* --- 三个主界面 --- */
  story: wrap('<rect x="3.5" y="4.5" width="12" height="15" rx="2"/><path d="M18.5 6.5v11.2a2 2 0 0 1-2 2H7"/><path d="M7.5 9h5M7.5 12.5h5"/>'),
  world: wrap('<circle cx="12" cy="12" r="8.2"/><path d="M3.8 12h16.4"/><path d="M12 3.8c2.2 2.4 3.3 5.2 3.3 8.2S14.2 17.8 12 20.2C9.8 17.8 8.7 15 8.7 12S9.8 6.2 12 3.8Z"/>'),
  assets: wrap('<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.6"/><circle cx="17" cy="7.2" r="3.7"/><path d="M3.5 20.5h7.5v-7.5H3.5z"/><path d="M13.3 20.5 17 13.5l3.7 7z"/>'),

  /* --- 素材三分类 --- */
  sprite: wrap('<circle cx="12" cy="7.5" r="3.5"/><path d="M5 20.5c0-3.6 3.1-6.5 7-6.5s7 2.9 7 6.5"/>'),
  card: wrap('<rect x="3.5" y="5.5" width="17" height="13" rx="2.2"/><circle cx="9" cy="11" r="2.2"/><path d="M5.6 16.4c.9-1.7 2-2.6 3.4-2.6s2.5.9 3.4 2.6"/><path d="M15 10h3.2M15 13.4h3.2"/>'),
  background: wrap('<rect x="3.5" y="4.5" width="17" height="15" rx="2.2"/><circle cx="8.6" cy="9.6" r="1.8"/><path d="M4 17.6 9.8 12l4 3.6 2.6-2.3 3.6 4.3"/>'),

  /* --- 操作 --- */
  play: wrap('<path d="M8.5 5.6 18 12l-9.5 6.4z"/>'),
  edit: wrap('<path d="M15.6 4.9 19 8.3 8.8 18.5l-4.3 1 1-4.3z"/><path d="M14 6.5 17.4 9.9"/>'),
  trash: wrap('<path d="M4.5 7h15"/><path d="M9.5 7V5.4c0-.6.5-1.1 1.1-1.1h2.8c.6 0 1.1.5 1.1 1.1V7"/><path d="M6.6 7l.9 11.2c0 .9.8 1.6 1.7 1.6h5.6c.9 0 1.7-.7 1.7-1.6L17.4 7"/><path d="M10.5 10.5v6M13.5 10.5v6"/>'),
  plus: wrap('<path d="M12 5v14M5 12h14"/>'),
  upload: wrap('<path d="M12 16.5V4.8"/><path d="M7.4 9.2 12 4.6l4.6 4.6"/><path d="M4.5 15.5v2.7c0 .9.7 1.6 1.6 1.6h11.8c.9 0 1.6-.7 1.6-1.6v-2.7"/>'),
  download: wrap('<path d="M12 4.5v11.7"/><path d="M7.4 11.8 12 16.4l4.6-4.6"/><path d="M4.5 15.5v2.7c0 .9.7 1.6 1.6 1.6h11.8c.9 0 1.6-.7 1.6-1.6v-2.7"/>'),
  refresh: wrap('<path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4"/><path d="M19.8 4.5v4.2h-4.2"/>'),
  close: wrap('<path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5"/>'),
  check: wrap('<path d="M5 12.8 9.8 17.5 19 6.8"/>'),
  back: wrap('<path d="M19 12H5"/><path d="M11 5.5 4.5 12 11 18.5"/>'),
  forward: wrap('<path d="M5 12h14"/><path d="M13 5.5 19.5 12 13 18.5"/>'),
  chevron: wrap('<path d="M9.5 5.5 16 12l-6.5 6.5"/>'),
  up: wrap('<path d="M5.5 14.5 12 8l6.5 6.5"/>'),
  down: wrap('<path d="M5.5 9.5 12 16l6.5-6.5"/>'),

  /* --- 叙事相关的语义图标 --- */
  script: wrap('<rect x="4.5" y="3.5" width="15" height="17" rx="2.2"/><path d="M8 8h8M8 12h8M8 16h4.5"/>'),
  spark: wrap('<path d="M12 3.5 13.9 9l5.6 2-5.6 2-1.9 5.5-1.9-5.5L4.5 11l5.6-2z"/>'),
  eye: wrap('<path d="M2.8 12S6 6.2 12 6.2 21.2 12 21.2 12 18 17.8 12 17.8 2.8 12 2.8 12Z"/><circle cx="12" cy="12" r="2.8"/>'),
  list: wrap('<path d="M4.5 7h15M4.5 12h15M4.5 17h9"/>'),
  clock: wrap('<circle cx="12" cy="12" r="8.2"/><path d="M12 7.6V12l3 1.9"/>'),
  help: wrap('<circle cx="12" cy="12" r="8.2"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.6v.3"/><path d="M12 16.9h.01"/>'),
  folder: wrap('<path d="M3.5 7.6c0-.9.7-1.6 1.6-1.6h3.4l2 2.4h7.4c.9 0 1.6.7 1.6 1.6v7.4c0 .9-.7 1.6-1.6 1.6H5.1c-.9 0-1.6-.7-1.6-1.6z"/>'),
  terminal: wrap('<rect x="3.5" y="4.5" width="17" height="15" rx="2.2"/><path d="M7.5 10 10 12.2l-2.5 2.2"/><path d="M12.5 14.6h4"/>'),
  gear: wrap('<circle cx="12" cy="12" r="3"/><path d="M12 3.6v2.2M12 18.2v2.2M4.6 12H2.4M21.6 12h-2.2M6.8 6.8 5.2 5.2M18.8 18.8l-1.6-1.6M17.2 6.8l1.6-1.6M5.2 18.8l1.6-1.6"/>'),
  pause: wrap('<path d="M9.5 5.5v13M14.5 5.5v13"/>'),
  auto: wrap('<path d="M12 3.6 14 9.4l5.8 2-5.8 2-2 5.8-2-5.8-5.8-2 5.8-2z"/><path d="M18.6 17.4l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>'),
  eyeoff: wrap('<path d="M4 4.5 20 19.5"/><path d="M9.6 6.6A9.6 9.6 0 0 1 12 6.2c6 0 9.2 5.8 9.2 5.8a17 17 0 0 1-3 3.7"/><path d="M6.4 8.3A16.6 16.6 0 0 0 2.8 12s3.2 5.8 9.2 5.8c1 0 1.9-.2 2.7-.5"/>'),
  brush: wrap('<path d="M4.5 19.5c2.5 0 3.4-1.4 3.9-2.6.5-1.3 1.3-1.9 2.6-1.9l7-7.6"/><path d="M13.6 5.6 18 10l1.2-1.3c.6-.7.6-1.7 0-2.4l-.9-1c-.7-.7-1.7-.7-2.4 0z"/>'),
  save: wrap('<path d="M5.1 4.5h9.8l4.6 4.6v10.4c0 .9-.7 1.6-1.6 1.6H5.1c-.9 0-1.6-.7-1.6-1.6V6.1c0-.9.7-1.6 1.6-1.6Z"/><path d="M8 4.5v5h7v-5"/><rect x="8" y="13" width="8" height="7"/>'),
  dots: wrap('<circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/>'),
};

/** 生成一个图标元素 */
export function iconEl(name, className = '') {
  const svg = ICONS[name] || ICONS.chevron;
  const span = document.createElement('span');
  span.className = `ic-svg ${className}`.trim();
  span.innerHTML = svg;
  return span;
}

export default ICONS;
