/**
 * 首言 · 三界面滑动路由
 * ------------------------------------------------------------
 * 三个主界面并排放在一条横向轨道上，靠 transform 平移切换，
 * 于是切换时天然带有左右滑动过渡，且每页的滚动位置各自保留。
 *
 * 注意层级：
 *   .views > .track > .view(面板：整屏宽、负责平移与滚动) > .view-inner(内容：限宽居中)
 * 视图模块返回的元素是内容本身，路由会替它套一层整屏宽的面板。
 * 两者绝不能是同一个元素——否则面板会被内容的 max-width 卡窄，
 * 而轨道每步仍按整屏平移，于是三页会错位、右侧留白。
 */

import { h } from './dom.js';
import { iconEl } from './icons.js';

export function createRouter({ mount, routes, context = {}, initial = 0 }) {
  const track = h('div', { class: 'track' });
  const tabs = [];
  const items = [];

  routes.forEach((route, index) => {
    const view = route.create(context);
    const panel = h('section', { class: 'view', dataset: { route: route.id } }, view.el);
    track.appendChild(panel);
    items.push({ route, view, el: panel });

    const tab = h('button', {
      class: 'tab',
      dataset: { route: route.id },
      onclick: () => router.go(index),
    },
      h('span', { class: 'tab-ic' }, iconEl(route.icon)),
      h('span', { class: 'tab-label' }, route.title)
    );
    tabs.push(tab);
  });

  const indicator = h('div', { class: 'tab-indicator' });
  const tabbar = h('nav', { class: 'tabbar' },
    h('div', { class: 'tab-track' }, indicator, tabs)
  );

  const shelf = h('main', { class: 'views' }, track);
  mount.appendChild(shelf);
  mount.appendChild(tabbar);

  let current = -1;

  const router = {
    routes,
    items,
    tabbar,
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
      indicator.style.transform = `translateX(${i * 100}%)`;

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
  window.addEventListener('hashchange', () => router.go(fromHash(), { silent: true }));

  return router;
}

export default createRouter;
