/**
 * 首言 · 主题
 * ------------------------------------------------------------
 * 独立版（web-next-v7）：<html data-theme="v7"> 把主题钉死，没有主题下拉。
 * 「星沙」是定名，名字只是气质、不代表画法 —— 这一版画的是舟味：白 / 淡香槟金 / 蓝，
 * 画面语言从参考图里学来（见 docs/DECISIONS.md §11）。
 */

export const THEME_KEY = 'shouyan.theme';
export const DEFAULT_THEME = 'v7';

/** 顺序即下拉菜单里的顺序；swatch 是下拉里那枚小色片 */
export const THEMES = [
  { id: 'v7', name: '星沙', en: 'STARDUST', swatch: 'linear-gradient(135deg, #fcfbf8 0 50%, #1f3fd0 50% 100%)' },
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
