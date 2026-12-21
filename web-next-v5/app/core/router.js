/**
 * 首言 · 三界面滑动路由
 * ------------------------------------------------------------
 * 三个主界面并排放在一条横向轨道上，靠 transform 平移切换，
 * 于是切换时天然带有左右滑动过渡，且每页的滚动位置各自保留。
 *
 * 层级：
 *   .ak-views > .ak-track > .ak-view（整屏宽、负责平移与滚动） > 视图自己给的 el（限宽内容）
 * 视图模块返回的元素是内容本身，路由会替它套一层整屏宽的面板。
 */

import { h } from './dom.js';
import { iconEl } from './icons.js';

export function createRouter({ mount, navMount = null, routes, context = {}, initial = 0 }) {
  const track = h('div', { class: 'ak-track' });
  const tabs = [];
  const items = [];

  routes.forEach((route, index) => {
    const view = route.create(context);
    const panel = h('section', { class: 'ak-view', dataset: { route: route.id } }, view.el);
    track.appendChild(panel);
    items.push({ route, view, el: panel });

    const tab = h('button', {
      class: 'ak-nav__tab',
      type: 'button',
      dataset: { route: route.id },
      onclick: () => router.go(index),
    },
      h('span', { class: 'ak-nav__idx' }, String(index + 1).padStart(2, '0')),
      iconEl(route.icon, 'ak-nav__ic'),
      h('span', { class: 'ak-nav__label' }, route.title),
      route.en ? h('span', { class: 'ak-nav__en' }, route.en) : null
    );
    tabs.push(tab);
  });

  const nav = h('nav', { class: 'ak-nav' }, tabs);
  if (navMount) navMount.appendChild(nav);

  const shelf = h('main', { class: 'ak-views' }, track);
  mount.appendChild(shelf);

  let current = -1;

  const router = {
    routes,
    items,
    nav,
    get index() {
      return current;
    },
    /** 切换到第 index 个界面 */
    go(index, { instant = false, silent = false } = {}) {
      const i = Math.max(0, Math.min(routes.length - 1, Number(index) || 0));
      if (i === current && !instant) return;
      const previous = current;
      current = i;

      if (instant) track.classList.add('no-transition');
      track.style.transform = `translateX(${-i * 100}%)`;
      if (instant) {
        void track.offsetWidth;
        requestAnimationFrame(() => track.classList.remove('no-transition'));
      }

      tabs.forEach((tab, ti) => {
        tab.classList.toggle('is-active', ti === i);
        tab.setAttribute('aria-selected', ti === i ? 'true' : 'false');
      });

      items.forEach((item, ii) => {
        const active = ii === i;
        item.el.classList.toggle('is-active', active);
        try {
          item.el.inert = !active;
        } catch {
          /* 旧浏览器忽略 */
        }
      });

      const view = items[i].view;
      if (typeof view.activate === 'function') view.activate({ previous, instant });
      if (!silent) {
        const hash = `#/${routes[i].id}`;
        if (location.hash !== hash) history.replaceState(null, '', hash);
      }
    },
    /** 按 id 切换 */
    goId(id, opts) {
      const idx = routes.findIndex((r) => r.id === id);
      if (idx >= 0) router.go(idx, opts);
    },
    /** 刷新当前界面数据 */
    refresh() {
      const view = items[current]?.view;
      if (view && typeof view.refresh === 'function') return view.refresh();
      return undefined;
    },
    /** 当前界面有没有没保存的改动（合并版切主题前会问一句） */
    isDirty() {
      return items.some((item) => typeof item.view.isDirty === 'function' && item.view.isDirty());
    },
    /**
     * 拆掉整条路由：摘掉 hashchange 监听，让每个视图收尾。
     * 合并版切换主题时要把三个界面按新主题重建，就先调它。
     */
    destroy() {
      window.removeEventListener('hashchange', onHash);
      for (const item of items) {
        if (typeof item.view.destroy === 'function') item.view.destroy();
      }
    },
  };

  // 把 router 交给各视图（视图创建时还拿不到它）
  items.forEach((item) => {
    if (typeof item.view.setRouter === 'function') item.view.setRouter(router);
    item.view.router = router;
  });

  const fromHash = () => {
    const id = (location.hash || '').replace(/^#\/?/, '');
    const idx = routes.findIndex((r) => r.id === id);
    return idx >= 0 ? idx : initial;
  };
  router.fromHash = fromHash;
  const onHash = () => router.go(fromHash(), { silent: true });
  window.addEventListener('hashchange', onHash);

  return router;
}

export default createRouter;
