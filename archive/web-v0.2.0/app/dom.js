/**
 * 首言 · DOM 小工具
 * 极简的元素构造器，避免引入任何框架。
 */

/**
 * h('div', {class:'x', onclick:fn}, child1, child2)
 * 支持：class / style(对象) / html(字符串) / on* 事件 / dataset / 其它属性
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props && typeof props === 'object' && !(props instanceof Node) && !Array.isArray(props)) {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class' || key === 'className') {
        el.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : String(value);
      } else if (key === 'style') {
        if (typeof value === 'string') el.setAttribute('style', value);
        else for (const [k, v] of Object.entries(value)) {
          if (v === null || v === undefined) continue;
          if (k.startsWith('--')) el.style.setProperty(k, String(v));
          else el.style[k] = v;
        }
      } else if (key === 'html') {
        el.innerHTML = String(value);
      } else if (key === 'text') {
        el.textContent = String(value);
      } else if (key === 'dataset') {
        for (const [k, v] of Object.entries(value)) if (v !== null && v !== undefined) el.dataset[k] = String(v);
      } else if (key.startsWith('on') && typeof value === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (value === true) {
        el.setAttribute(key, '');
      } else {
        el.setAttribute(key, String(value));
      }
    }
  } else if (props !== undefined && props !== null) {
    children.unshift(props);
  }
  append(el, children);
  return el;
}

/** 把任意内容追加到元素上 */
export function append(el, children) {
  for (const child of children.flat(4)) {
    if (child === null || child === undefined || child === false || child === true) continue;
    el.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

/** 清空一个元素 */
export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export function qs(sel, root = document) {
  return root.querySelector(sel);
}

export function qsa(sel, root = document) {
  return [...root.querySelectorAll(sel)];
}

/** 转义 HTML（渲染任何外来文本前必须调用） */
export function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 等一帧（让浏览器把初始样式渲染出来） */
export function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ------------------------------------------------------------ 格式化工具 */

export function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function fmtTime(ms) {
  const d = new Date(Number(ms) || Date.now());
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 相对时间：刚刚 / 3 分钟前 / 2 天前 */
export function fmtRelative(ms) {
  const diff = Date.now() - (Number(ms) || 0);
  if (diff < 60_000) return '刚刚';
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`;
  if (diff < 30 * 86400_000) return `${Math.floor(diff / 86400_000)} 天前`;
  return fmtTime(ms);
}

/* ------------------------------------------------------------------ 提示条 */

let toastHost = null;

export function toast(message, kind = 'info', ms = 2600) {
  if (!toastHost) {
    toastHost = h('div', { class: 'toast-host' });
    document.body.appendChild(toastHost);
  }
  const el = h('div', { class: ['toast', `is-${kind}`] }, message);
  toastHost.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-in'));
  setTimeout(() => {
    el.classList.remove('is-in');
    setTimeout(() => el.remove(), 320);
  }, ms);
  return el;
}

/* -------------------------------------------------------------------- 弹窗 */

/**
 * 通用模态框。返回 { el, close, closed }
 * content 可以是节点或返回节点的函数
 */
export function modal({ title, subtitle, content, actions = [], width = '640px', onClose } = {}) {
  const body = h('div', { class: 'modal-body' });
  append(body, [typeof content === 'function' ? content() : content]);

  const close = () => {
    root.classList.remove('is-in');
    setTimeout(() => {
      root.remove();
      if (typeof onClose === 'function') onClose();
    }, 200);
  };

  const footer = actions.length
    ? h('div', { class: 'modal-footer' },
        actions.map((a) =>
          h('button', {
            class: ['btn', a.kind ? `btn-${a.kind}` : ''],
            onclick: () => a.onClick ? a.onClick(close) : close(),
          }, a.label)
        ))
    : null;

  const root = h('div', { class: 'modal-root' },
    h('div', { class: 'modal-mask', onclick: close }),
    h('div', { class: 'modal', style: { '--modal-w': width } },
      h('div', { class: 'modal-head' },
        h('div', { class: 'modal-title' }, title || ''),
        subtitle ? h('div', { class: 'modal-sub' }, subtitle) : null,
        h('button', { class: 'icon-btn modal-close', title: '关闭', onclick: close }, '✕')
      ),
      body,
      footer
    )
  );

  document.body.appendChild(root);
  requestAnimationFrame(() => root.classList.add('is-in'));

  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      document.removeEventListener('keydown', onKey, true);
    }
  };
  document.addEventListener('keydown', onKey, true);

  return { el: root, body, close };
}

/** 确认框 */
export function confirmDialog({ title, message, okLabel = '确定', cancelLabel = '取消', danger = false } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    const m = modal({
      title,
      width: '440px',
      content: h('div', { class: 'confirm-text' }, message),
      actions: [
        { label: cancelLabel, onClick: (close) => { done(false); close(); } },
        { label: okLabel, kind: danger ? 'danger' : 'primary', onClick: (close) => { done(true); close(); } },
      ],
      onClose: () => done(false),
    });
    return m;
  });
}
