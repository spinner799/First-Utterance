/**
 * 首言 · 主题
 * ------------------------------------------------------------
 * 独立版（web-next / web-next-v4 / web-next-v5 / web-next-v6 / web-next-v7）在 <html data-theme="vX"> 上把主题钉死；
 * 合并版（web-next-themes）读 localStorage —— index.html 的内联脚本已经先按它把样式表启用好了，
 * 这里只负责「现在是谁」「怎么换」。
 *
 * 视图层想知道「当前是不是某套主题」时用 isTheme()：
 * v5「澄金」/ v6「圣迹」/ v7「星沙」各自拥有独立的 JS 艺术模块（art5 / art6 / art7），互不复用。
 */

export const THEME_KEY = 'shouyan.theme';
export const DEFAULT_THEME = 'v2';

/** 顺序即下拉菜单里的顺序；swatch 是下拉里那枚小色片 */
export const THEMES = [
  { id: 'v2', name: '归尘', en: 'PAPER', swatch: 'linear-gradient(135deg, #e9e9e6 0 50%, #111216 50% 100%)' },
  { id: 'v4', name: '青岸', en: 'MIST', swatch: 'linear-gradient(135deg, #f4f7f5 0 50%, #587c6d 50% 100%)' },
  { id: 'v5', name: '澄金', en: 'GILT', swatch: 'linear-gradient(135deg, #f1e9d2 0 50%, #1f3fd0 50% 100%)' },
  { id: 'v7', name: '星沙', en: 'STARDUST', swatch: 'linear-gradient(135deg, #fcfbf8 0 50%, #1f3fd0 50% 100%)' },
  { id: 'v6', name: '圣迹', en: 'SANCTUS', swatch: 'linear-gradient(135deg, #ffffff 0 52%, #cfd9d4 52% 82%, #0f1116 82% 94%, #2349cc 94% 100%)' },
];

const valid = (id) => THEMES.some((t) => t.id === id);

/** <html data-theme> 上钉死的那个（独立版） */
const pinned = valid(document.documentElement.dataset.theme) ? document.documentElement.dataset.theme : '';

export function isPinned() {
  return !!pinned;
}

export function currentTheme() {
  if (pinned) return pinned;
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (valid(saved)) return saved;
  } catch {
    /* 隐私模式下拿不到 localStorage，用默认主题 */
  }
  return DEFAULT_THEME;
}

export function isTheme(id) {
  return currentTheme() === id;
}

export function themeName(id) {
  const t = THEMES.find((x) => x.id === id);
  return t ? t.name : '';
}

/** 记住选择（独立版钉死，调用它没有意义） */
export function setTheme(id) {
  if (pinned || !valid(id)) return false;
  try {
    localStorage.setItem(THEME_KEY, id);
  } catch {
    /* 存不了就只在这一次会话里生效 */
  }
  return true;
}

/** 切换样式表：每套主题 6 个 <link data-theme>，只留当前这一套 */
export function applyTheme(id) {
  if (pinned) return;
  for (const link of document.querySelectorAll('link[data-theme]')) {
    link.disabled = link.dataset.theme !== id;
  }
  document.documentElement.dataset.themeOn = id;
}
