/**
 * 首言 · First Utterance —— 前端入口
 * ------------------------------------------------------------
 * 组装外壳（顶栏 / 三界面滑动轨道）并启动路由。
 * 播放器与编辑器都是覆盖在轨道之上的整屏层，从这里打开。
 *
 * 这份入口服务合并版（web-next-themes）：主题存在 localStorage，顶栏多一枚主题下拉（五套：v2 归尘 / v4 青岸 / v5 澄金 / v7 星沙 / v6 圣迹）；
 * 同一份代码也随各独立主题发布（<html data-theme="vX"> 钉死主题，没有下拉）。
 * 切换主题时样式表立刻换掉，三个界面按新主题重建（v5 / v6 / v7 在 JS 里有按主题分支的元素）。
 */

import { h, clear, qs, toast, modal, confirmDialog } from './core/dom.js';
import { btn, barcode } from './core/kit.js';
import { api } from './core/api.js';
import { createRouter } from './core/router.js';
import { loadPlugins } from './core/plugins.js';
import { THEMES, currentTheme, isPinned, isTheme, setTheme, applyTheme, themeName } from './core/theme.js';
import { ruler } from './core/art5.js';
import { sanctumSpine6, mountAmbientLight6 } from './core/art6.js';
import { parseScript } from './engine/parser.js';
import { createStoryView } from './views/storyView.js';
import { createWorldView } from './views/worldView.js';
import { createAssetsView } from './views/assetsView.js';
import { openDirectorSettings } from './views/directorView.js';
import { openPlayer } from './views/playerView.js';
import { openEditor } from './views/editorView.js';
import { createSpecView } from './views/specView.js';

/* ------------------------------------------------------------------ 上下文 */

const ctx = {
  api,
  toast,
  router: null,
  /** 打开播放器；退出后刷新当前界面（存档数、进度会变） */
  openPlayer: (saveId, opts = {}) => openPlayer(saveId, { onExit: () => ctx.router && ctx.router.refresh(), ...opts }),
  /** 打开剧本编辑器（先把原文读出来） */
  openEditor: async (saveId) => {
    try {
      const res = await api.readSave(saveId);
      const program = parseScript(res.content || '');
      openEditor({
        id: saveId,
        content: res.content || '',
        title: program.meta.title || saveId.replace(/\.vns$/i, ''),
        onSaved: () => ctx.router && ctx.router.refresh(),
        onPlay: (newId) => ctx.openPlayer(newId),
      });
    } catch (err) {
      toast(err.message, 'error', 4200);
    }
  },
  openSpec: () => openSpecModal(),
  openDirector: () => openDirectorSettings({ onSaved: () => { checkStatus(); ctx.router && ctx.router.refresh(); } }),
};

/* ------------------------------------------------------------------ 顶栏 */

const badgeText = h('span', null, '正在连接本地服务……');
const badge = h('div', { class: 'ak-badge is-pending' }, h('i'), badgeText);

/* 顶栏右侧的小字：版本号 + 实时时间（REV 0.3.0 · WEB PROFILE 22:02:03） */
const clock = h('span', null, '');
const tickClock = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  clock.textContent = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};
tickClock();
setInterval(tickClock, 1000);

/* 工具按钮：窄屏下收成图标（见 shell.css 的响应式段） */
const toolBtn = (opts) => {
  const el = btn(opts);
  el.classList.add('ak-btn--tool');
  return el;
};

const topbarRight = h('div', { class: 'ak-topbar__right' },
  h('div', { class: 'ak-topbar__deco' }, barcode(), h('b', null, 'REV 0.3.0'), h('span', { class: 'is-web' }, 'WEB PROFILE'), clock),
  badge
);
const topbar = h('header', { class: 'ak-topbar' },
  h('div', { class: 'ak-brand' },
    h('span', { class: 'ak-brand__mark' }, '首'),
    h('div', { class: 'ak-brand__text' },
      h('b', null, '首言'),
      h('span', null, 'FIRST UTTERANCE · NARRATIVE ENGINE')
    )
  ),
  h('div', { class: 'ak-nav-mount' }),
  topbarRight
);
const navMount = topbar.querySelector('.ak-nav-mount');

const app = qs('#app');
clear(app);
const shell = h('div', { class: 'ak-shell' }, topbar);
/* 右侧的装饰轨：竖排小字 + 一把竖着的标尺；v7「星沙」在轨上再挂一颗跟着滚动走的金珠（见 syncRuler） */
const railBead = h('b', { class: 'ak-rail__bead' });
shell.appendChild(h('div', { class: 'ak-rail' }, h('span', null, 'FIRST UTTERANCE · VNS'), h('i')));
app.appendChild(shell);

/* -------------------------------------------------------------- 主题下拉 */

let themeEl = null;

/** 合并版顶栏那枚主题下拉：按钮 + 菜单（点外面 / Esc 收起） */
function themeSelect() {
  const cur = currentTheme();
  const swatchOf = (id) => (THEMES.find((t) => t.id === id) || {}).swatch || '';
  const trigger = h('button', {
    class: 'ak-theme__btn',
    type: 'button',
    title: '界面主题',
    'aria-haspopup': 'listbox',
    'aria-expanded': 'false',
    onclick: (e) => {
      e.stopPropagation();
      setOpen(el.dataset.open !== 'true');
    },
  },
    h('i', { class: 'ak-theme__swatch', style: { background: swatchOf(cur) } }),
    h('span', { class: 'ak-theme__label' }, themeName(cur)),
    h('i', { class: 'ak-theme__caret' })
  );
  const menu = h('div', { class: 'ak-theme__menu', role: 'listbox' },
    THEMES.map((t) => h('button', {
      class: ['ak-theme__opt', t.id === cur ? 'is-active' : ''],
      type: 'button',
      role: 'option',
      'aria-selected': t.id === cur ? 'true' : 'false',
      onclick: () => switchTheme(t.id),
    },
      h('i', { class: 'ak-theme__swatch', style: { background: t.swatch } }),
      h('span', null, t.name),
      h('em', null, t.en)
    ))
  );
  const el = h('div', { class: 'ak-theme' }, trigger, menu);

  const onOutside = (e) => {
    if (!el.contains(e.target)) setOpen(false);
  };
  const onKey = (e) => {
    if (e.key !== 'Escape') return;
    setOpen(false);
    trigger.focus();
  };
  function setOpen(open) {
    el.dataset.open = open ? 'true' : 'false';
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      document.addEventListener('pointerdown', onOutside, true);
      document.addEventListener('keydown', onKey, true);
    } else {
      document.removeEventListener('pointerdown', onOutside, true);
      document.removeEventListener('keydown', onKey, true);
    }
  }
  return el;
}

if (!isPinned()) {
  themeEl = themeSelect();
  topbarRight.appendChild(themeEl);
}
/* 注意用 append()：appendChild() 只接受一个节点，多传的参数会被静默丢弃（格式速查 / 重载曾因此没挂上顶栏） */
topbarRight.append(
  btn({ label: '导演接口', icon: 'spark', kind: 'accent', size: 'sm', onClick: () => ctx.openDirector() }),
  toolBtn({ label: '格式速查', icon: 'script', kind: 'line', size: 'sm', title: '格式速查', onClick: () => openSpecModal() }),
  toolBtn({ label: '重载', icon: 'refresh', kind: 'line', size: 'sm', title: '重新载入整个界面', onClick: () => window.location.reload() })
);

/* ------------------------------------------------------------------ 路由 */

const ROUTES = [
  { id: 'story', title: '故事', en: 'STORY', icon: 'story', create: createStoryView },
  { id: 'world', title: '世界', en: 'WORLD', icon: 'world', create: createWorldView },
  { id: 'assets', title: '角色与素材', en: 'ASSETS', icon: 'assets', create: createAssetsView },
];

let router = null;

/** 建（或重建）三个界面。合并版切换主题时走第二遍：旧界面拆掉，按新主题的分支重新拼 */
function mountRouter() {
  if (router) {
    router.destroy();
    const old = shell.querySelector('.ak-views');
    if (old) old.remove();
    clear(navMount);
  }
  router = createRouter({ mount: shell, navMount, context: ctx, routes: ROUTES, initial: 0 });
  ctx.router = router;
  if (window.__shouyan) window.__shouyan.router = router;
  router.go(router.fromHash(), { instant: true });
}

/** 切换主题：样式表立刻换，界面重建；有没保存的改动先问一句 */
async function switchTheme(id) {
  if (id === currentTheme()) return;
  if (router && router.isDirty()) {
    const ok = await confirmDialog({
      title: '切换主题',
      message: '当前世界有没保存的改动，切换主题后会丢失。',
      okLabel: '放弃改动并切换',
      danger: true,
    });
    if (!ok) return;
  }
  /* 用户点头（或本来就没有改动）之后才写 localStorage —— 取消了就什么都不该变 */
  if (!setTheme(id)) return;
  applyTheme(id);
  syncRuler();
  if (themeEl) themeEl.replaceWith((themeEl = themeSelect()));
  mountRouter();
}

mountRouter();

/* ---------------------------------------------------------------- 格式速查 */

let specModal = null;
function openSpecModal() {
  if (specModal) return;
  const view = createSpecView();
  specModal = modal({
    title: '格式速查',
    subtitle: '剧本指令 · 演出效果 · 命名规则',
    content: view.el,
    width: '920px',
    onClose: () => { specModal = null; },
  });
}

/* -------------------------------------------------------------- 连接状态 */

/** 顶栏那枚徽记：服务通不通、导演是模拟还是真实、密钥配没配 */
async function checkStatus() {
  try {
    const status = await api.status();
    const cfg = await api.getConfig().catch(() => null);
    badge.classList.remove('is-pending', 'is-error', 'is-ok');
    if (cfg && cfg.mock) {
      badge.classList.add('is-pending');
      badgeText.textContent = '模拟导演 · 未调用真实模型';
    } else if (cfg && !cfg.apiKeySet) {
      badge.classList.add('is-pending');
      badgeText.textContent = '导演接口 · 未配置密钥';
    } else {
      badge.classList.add('is-ok');
      badgeText.textContent = cfg && cfg.model ? `导演接口 · ${cfg.model}` : '本地服务 · 已连接';
    }
    badge.title = status && status.root ? `根目录：${status.root}` : '';
  } catch (err) {
    badge.classList.remove('is-pending', 'is-ok');
    badge.classList.add('is-error');
    badgeText.textContent = '本地服务未连接';
    badge.title = err.message;
    toast('无法连接本地服务：请确认「启动.cmd」窗口还在运行。', 'error', 6000);
  }
}

/* ------------------------------------------------------------------ 启动 */

/* 插件：装进来就生效（启用列表在 config/plugins.json 里）。加载失败不影响主流程。 */
loadPlugins().catch((err) => console.warn('[plugin] 加载失败：', err));

/* v5「澄金」顶部标尺 / v6「圣迹」左侧圣殿纵脊与天光画布 / v7「星沙」右缘轨金珠：随主题按需装拆 */
let rulerEl = null;
let spineEl = null;
let ambientCtrl = null;
function syncRuler() {
  const want5 = isTheme('v5');
  const want6 = isTheme('v6');
  const want7 = isTheme('v7');
  const anchor = shell.querySelector('.ak-rail');
  /* v7 的金珠只挂在 v7 的右缘轨里：切到别的主题就摘掉，其它主题的轨保持原样 */
  const railTrack = anchor ? anchor.querySelector('i') : null;
  if (want7 && railTrack && !railBead.parentElement) {
    railBead.style.transform = '';
    railTrack.appendChild(railBead);
  } else if (!want7 && railBead.parentElement) {
    railBead.remove();
  }
  if (want5 && !rulerEl) {
    rulerEl = ruler();
    shell.insertBefore(rulerEl, anchor);
  } else if (!want5 && rulerEl) {
    rulerEl.remove();
    rulerEl = null;
  }
  if (want6 && !spineEl) {
    spineEl = sanctumSpine6();
    shell.insertBefore(spineEl, anchor);
  } else if (!want6 && spineEl) {
    spineEl.remove();
    spineEl = null;
  }
  if (want6 && !ambientCtrl) {
    ambientCtrl = mountAmbientLight6(shell);
  } else if (!want6 && ambientCtrl) {
    ambientCtrl.destroy();
    ambientCtrl = null;
  }
}
syncRuler();
/* 游标默认由 CSS 滚动驱动动画跟着走（见 shell.css），主线程不参与。
   浏览器不支持时才在这里兜底：直接写游标的 transform，监听用 passive，不挡合成滚动。 */
if (!(window.CSS && CSS.supports('animation-timeline', 'scroll()') && CSS.supports('timeline-scope', '--ak5') && CSS.supports('timeline-scope', '--ak7'))) {
  let pending = 0;
  shell.addEventListener('scroll', () => {
    if ((!rulerEl && !spineEl && !railBead.parentElement) || pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      const view = shell.querySelector('.ak-view.is-active');
      if (!view) return;
      const max = view.scrollHeight - view.clientHeight;
      const ratio = max > 0 ? view.scrollTop / max : 0;
      if (rulerEl) {
        const mark = rulerEl.querySelector('.ak5-ruler__mark');
        if (mark) mark.style.transform = `translateX(${(ratio * (rulerEl.clientWidth - 2)).toFixed(1)}px)`;
      }
      if (spineEl) {
        const track = spineEl.querySelector('.ak6-spine__track');
        const beacon = spineEl.querySelector('.ak6-spine__beacon');
        if (track && beacon) beacon.style.transform = `translateY(${(ratio * Math.max(0, track.clientHeight - 14)).toFixed(1)}px)`;
      }
      if (railBead.parentElement) {
        const track = railBead.parentElement;
        railBead.style.transform = `translateY(${(ratio * Math.max(0, track.clientHeight - 7)).toFixed(1)}px)`;
      }
    });
  }, { capture: true, passive: true });
}

checkStatus();

/* 撤掉启动画面（合并版里每个主题一套，内联脚本只留下当前主题那一套） */
for (const boot of document.querySelectorAll('.ak-boot')) {
  boot.classList.add('is-out');
  setTimeout(() => boot.remove(), 320);
}

/* 便于在浏览器控制台里调试引擎 */
window.__shouyan = { ctx, router, api, openPlayer, openEditor, switchTheme };
