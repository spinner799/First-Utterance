/**
 * 首言 · First Utterance —— 前端入口
 * 组装外壳（顶栏 / 三界面滑动轨道 / 底部导航）并启动路由。
 */

import { h, qs, toast } from './dom.js';
import { iconEl } from './icons.js';
import { api } from './api.js';
import { createRouter } from './router.js';
import { createStoryView } from './views/storyView.js';
import { createWorldView } from './views/worldView.js';
import { createAssetsView } from './views/assetsView.js';
import { openDirectorPanel } from './views/directorView.js';
import { openPlayer } from './views/playerView.js';
import { openSpec } from './views/specView.js';
import { loadPlugins } from './plugins.js';

const app = qs('#app');
app.innerHTML = '';

/* ---------------------------------------------------------------- 上下文 */
const ctx = {
  api,
  toast,
  assets: null,
  worlds: [],
  router: null,
  openPlayer: (opts) => openPlayer({ assets: ctx.assets, worlds: ctx.worlds, ...opts }),
  openSpec,
  onAssetsChanged: (data) => {
    ctx.assets = data;
  },
  onWorldsChanged: () => {
    api.listWorlds().then((list) => {
      ctx.worlds = list;
    }).catch(() => {});
  },
};

/* ------------------------------------------------------------------ 顶栏 */
const statusDot = h('span', { class: 'status-dot' });
const statusText = h('span', { class: 'status-text' }, '正在连接本地服务……');
const statusChip = h('div', { class: 'status-chip is-pending' }, statusDot, statusText);

const appbar = h('header', { class: 'appbar' },
  h('div', { class: 'brand' },
    h('span', { class: 'brand-mark' }, '首'),
    h('div', { class: 'brand-text' },
      h('b', null, '首言'),
      h('span', null, 'First Utterance · 叙事引擎 v0.1')
    )
  ),
  h('div', { class: 'appbar-right' },
    statusChip,
    h('button', { class: 'btn btn-sm btn-accent', onclick: () => openDirectorPanel(ctx) }, iconEl('spark'), '导演接口'),
    h('button', { class: 'btn btn-sm', onclick: () => openSpec() }, iconEl('script'), '格式速查'),
    h('button', { class: 'btn btn-sm', onclick: () => window.location.reload() }, iconEl('refresh'), '重载')
  )
);
app.appendChild(appbar);

/* ------------------------------------------------------------------ 路由 */
const router = createRouter({
  mount: app,
  context: ctx,
  routes: [
    { id: 'story', title: '故事', icon: 'story', create: createStoryView },
    { id: 'world', title: '世界', icon: 'world', create: createWorldView },
    { id: 'assets', title: '角色与素材', icon: 'assets', create: createAssetsView },
  ],
  initial: 0,
});
ctx.router = router;

/* -------------------------------------------------------------- 连接状态 */
/* 插件：装进来就生效（启用列表在 config/plugins.json 里）。加载失败不影响主流程。 */
loadPlugins().catch((err) => console.warn('[plugin] 加载失败：', err));

async function checkStatus() {
  try {
    const status = await api.status();
    statusChip.classList.remove('is-pending', 'is-error');
    statusChip.classList.add('is-ok');
    statusText.textContent = `本地服务 · ${status.root ? '已连接' : '就绪'}`;
    statusChip.title = `根目录：${status.root}\n存档：${status.dirs?.saves}\n素材：${status.dirs?.assets}`;
  } catch (err) {
    statusChip.classList.remove('is-pending', 'is-ok');
    statusChip.classList.add('is-error');
    statusText.textContent = '本地服务未连接';
    statusChip.title = err.message;
    toast('无法连接本地服务：请确认「启动.cmd」窗口还在运行。', 'error', 6000);
  }
}

/* ------------------------------------------------------------------ 启动 */
router.go(router.fromHash(), { instant: true });
checkStatus();

// 便于在浏览器控制台里调试引擎
window.__shouyan = { ctx, router, api, openPlayer, openSpec };
