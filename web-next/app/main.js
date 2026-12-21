/**
 * 首言 · First Utterance —— 前端入口
 * ------------------------------------------------------------
 * 组装外壳（顶栏 / 三界面滑动轨道）并启动路由。
 * 播放器与编辑器都是覆盖在轨道之上的整屏层，从这里打开。
 */

import { h, clear, qs, toast, modal } from './core/dom.js';
import { btn, barcode } from './core/kit.js';
import { api } from './core/api.js';
import { createRouter } from './core/router.js';
import { loadPlugins } from './core/plugins.js';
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
  openPlayer: (saveId, opts = {}) => openPlayer(saveId, { onExit: () => router.refresh(), ...opts }),
  /** 打开剧本编辑器（先把原文读出来） */
  openEditor: async (saveId) => {
    try {
      const res = await api.readSave(saveId);
      const program = parseScript(res.content || '');
      openEditor({
        id: saveId,
        content: res.content || '',
        title: program.meta.title || saveId.replace(/\.vns$/i, ''),
        onSaved: () => router.refresh(),
        onPlay: (newId) => ctx.openPlayer(newId),
      });
    } catch (err) {
      toast(err.message, 'error', 4200);
    }
  },
  openSpec: () => openSpecModal(),
  openDirector: () => openDirectorSettings({ onSaved: () => { checkStatus(); router.refresh(); } }),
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

const topbar = h('header', { class: 'ak-topbar' },
  h('div', { class: 'ak-brand' },
    h('span', { class: 'ak-brand__mark' }, '首'),
    h('div', { class: 'ak-brand__text' },
      h('b', null, '首言'),
      h('span', null, 'FIRST UTTERANCE · NARRATIVE ENGINE')
    )
  ),
  h('div', { class: 'ak-nav-mount' }),
  h('div', { class: 'ak-topbar__right' },
    h('div', { class: 'ak-topbar__deco' }, barcode(), h('b', null, 'REV 0.3.0'), h('span', { class: 'is-web' }, 'WEB PROFILE'), clock),
    badge,
    btn({ label: '导演接口', icon: 'spark', kind: 'accent', size: 'sm', onClick: () => ctx.openDirector() }),
    toolBtn({ label: '格式速查', icon: 'script', kind: 'line', size: 'sm', title: '格式速查', onClick: () => openSpecModal() }),
    toolBtn({ label: '重载', icon: 'refresh', kind: 'line', size: 'sm', title: '重新载入整个界面', onClick: () => window.location.reload() })
  )
);

const app = qs('#app');
clear(app);
const shell = h('div', { class: 'ak-shell' }, topbar);
/* 右侧的装饰轨：竖排小字 + 一把竖着的标尺 */
shell.appendChild(h('div', { class: 'ak-rail' }, h('span', null, 'FIRST UTTERANCE · VNS'), h('i')));
app.appendChild(shell);

/* ------------------------------------------------------------------ 路由 */

const router = createRouter({
  mount: shell,
  navMount: topbar.querySelector('.ak-nav-mount'),
  context: ctx,
  routes: [
    { id: 'story', title: '故事', en: 'STORY', icon: 'story', create: createStoryView },
    { id: 'world', title: '世界', en: 'WORLD', icon: 'world', create: createWorldView },
    { id: 'assets', title: '角色与素材', en: 'ASSETS', icon: 'assets', create: createAssetsView },
  ],
  initial: 0,
});
ctx.router = router;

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

router.go(router.fromHash(), { instant: true });
checkStatus();

/* 撤掉启动画面 */
const boot = qs('#boot');
if (boot) {
  boot.classList.add('is-out');
  setTimeout(() => boot.remove(), 320);
}

/* 便于在浏览器控制台里调试引擎 */
window.__shouyan = { ctx, router, api, openPlayer, openEditor };
