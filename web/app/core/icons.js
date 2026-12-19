/**
 * 首言 · 图标集
 * ------------------------------------------------------------
 * 24×24 网格、只用直线与基本几何形，方头方角（不圆滑），
 * 与界面的「斜切 + 细线 + 块面」是同一套语言。
 */

const wrap = (inner) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${inner}</svg>`;

export const ICONS = {
  /* --- 三个主界面 --- */
  story: wrap('<path d="M5 3.5h11l3.5 3.5v13.5H5z"/><path d="M8.5 9.5h7M8.5 13h7M8.5 16.5h4"/>'),
  world: wrap('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5 15.5 12 12 20.5 8.5 12z"/>'),
  assets: wrap('<path d="M3.5 3.5h7v7h-7z"/><path d="M13.5 3.5h7v7h-7z"/><path d="M3.5 13.5h7v7h-7z"/><path d="M13.5 13.5h7v7h-7z"/>'),

  /* --- 素材三分类 --- */
  sprite: wrap('<path d="M12 3.5 15.5 8v4.5l3 8h-13l3-8z"/><path d="M9 12.5h6"/>'),
  card: wrap('<path d="M3.5 5.5h17v13h-17z"/><path d="M3.5 9.5h17"/><path d="M7 13h5M7 15.5h3"/>'),
  background: wrap('<path d="M3.5 4.5h17v15h-17z"/><path d="M3.5 16 9 11l3.5 3 2.5-2 5.5 4.5"/><path d="M15.5 8h.01"/>'),

  /* --- 操作 --- */
  play: wrap('<path d="M8 5.5 18.5 12 8 18.5z"/>'),
  edit: wrap('<path d="M4.5 19.5 5.5 15 16 4.5 19.5 8 9 18.5z"/><path d="M14 6.5 17.5 10"/>'),
  trash: wrap('<path d="M4.5 6.5h15"/><path d="M9.5 6.5V4h5v2.5"/><path d="M6.5 6.5 7.5 20h9l1-13.5"/><path d="M10.5 10v6M13.5 10v6"/>'),
  plus: wrap('<path d="M12 4.5v15M4.5 12h15"/>'),
  minus: wrap('<path d="M4.5 12h15"/>'),
  upload: wrap('<path d="M12 16V4.5"/><path d="M7.5 9 12 4.5 16.5 9"/><path d="M4.5 15v5h15v-5"/>'),
  download: wrap('<path d="M12 4.5V16"/><path d="M7.5 11.5 12 16l4.5-4.5"/><path d="M4.5 15v5h15v-5"/>'),
  refresh: wrap('<path d="M19.5 12a7.5 7.5 0 1 1-2.6-5.7"/><path d="M19.5 4v4.5H15"/>'),
  close: wrap('<path d="M6 6 18 18M18 6 6 18"/>'),
  check: wrap('<path d="M4.5 12.5 9.5 17.5 19.5 6.5"/>'),
  back: wrap('<path d="M19.5 12H5"/><path d="M10.5 6 4.5 12l6 6"/>'),
  forward: wrap('<path d="M4.5 12h14.5"/><path d="M13.5 6 19.5 12l-6 6"/>'),
  chevron: wrap('<path d="M9 5.5 16 12l-7 6.5"/>'),
  up: wrap('<path d="M5.5 15 12 8.5 18.5 15"/>'),
  down: wrap('<path d="M5.5 9 12 15.5 18.5 9"/>'),
  search: wrap('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15 20 20"/>'),
  copy: wrap('<path d="M8.5 8.5h11v11h-11z"/><path d="M15.5 8.5v-4h-11v11h4"/>'),
  filter: wrap('<path d="M4 5.5h16l-6 7v6l-4 2v-8z"/>'),
  branch: wrap('<circle cx="7" cy="6" r="2.5"/><circle cx="7" cy="18" r="2.5"/><circle cx="17" cy="9" r="2.5"/><path d="M7 8.5v7M17 11.5c0 3.5-4 3-10 4"/>'),
  warning: wrap('<path d="M12 4 21 19.5H3z"/><path d="M12 10v4.5M12 17h.01"/>'),
  menu: wrap('<path d="M4 6.5h16M4 12h16M4 17.5h16"/>'),
  link: wrap('<path d="M10 14 14 10"/><path d="M8.5 16.5 6.5 18.5a3.5 3.5 0 0 1-5-5l2-2"/><path d="M15.5 7.5 17.5 5.5a3.5 3.5 0 0 1 5 5l-2 2"/>'),

  /* --- 叙事语义 --- */
  script: wrap('<path d="M5 3.5h14v17H5z"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4"/>'),
  spark: wrap('<path d="M12 3 13.8 9.2 20 11l-6.2 1.8L12 19l-1.8-6.2L4 11l6.2-1.8z"/>'),
  eye: wrap('<path d="M2.5 12 6 6.5h12l3.5 5.5-3.5 5.5H6z"/><circle cx="12" cy="12" r="2.8"/>'),
  eyeoff: wrap('<path d="M4 4 20 20"/><path d="M9.5 6.5H6L2.5 12 6 17.5h12l2.2-3.4"/><path d="M14.5 6.5 18 6.5l3.5 5.5"/>'),
  list: wrap('<path d="M4.5 7h15M4.5 12h15M4.5 17h9"/>'),
  clock: wrap('<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.5l3.5 2"/>'),
  help: wrap('<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7"/><path d="M12 16.8h.01"/>'),
  folder: wrap('<path d="M3.5 6.5h6l2 2.5h9v10h-17z"/>'),
  terminal: wrap('<path d="M3.5 4.5h17v15h-17z"/><path d="M7 9.5 10 12l-3 2.5"/><path d="M12.5 15h4.5"/>'),
  gear: wrap('<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6 7.8 7.8M16.2 16.2l2.2 2.2M18.4 5.6 16.2 7.8M7.8 16.2l-2.2 2.2"/>'),
  pause: wrap('<path d="M9 5.5v13M15 5.5v13"/>'),
  auto: wrap('<path d="M12 3 14 9.5 20.5 12 14 14.5 12 21l-2-6.5L3.5 12 10 9.5z"/>'),
  brush: wrap('<path d="M4.5 19.5c2.5 0 3.5-1.4 4-2.6.5-1.3 1.3-1.9 2.6-1.9L18.5 7.5 16.5 5.5 9 13.2c-1.6 0-3 .6-4 1.8"/>'),
  save: wrap('<path d="M4.5 4.5h12l3 3v12h-15z"/><path d="M8 4.5v5h7v-5"/><path d="M8 19.5v-6h8v6"/>'),
  dots: wrap('<path d="M6 12h.01M12 12h.01M18 12h.01"/>'),
  archive: wrap('<path d="M3.5 4.5h17v4h-17z"/><path d="M5 8.5v11h14v-11"/><path d="M10 12.5h4"/>'),
  book: wrap('<path d="M4.5 4.5h6a2.5 2.5 0 0 1 2.5 2.5v13a2 2 0 0 0-2-1.5h-6.5z"/><path d="M19.5 4.5h-6A2.5 2.5 0 0 0 11 7v13a2 2 0 0 1 2-1.5h6.5z"/>'),
  audio: wrap('<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
  report: wrap('<path d="M4.5 3.5h15v17h-15z"/><path d="M8 8.5h8M8 12h8M8 15.5h5"/><path d="M4.5 7.5h15"/>'),
  play2: wrap('<circle cx="12" cy="12" r="8.5"/><path d="M10 8.5 16 12l-6 3.5z"/>'),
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
