/**
 * 首言 · DOM 小工具
 * 极简的元素构造器 + 弹窗 / 提示条。零依赖，不引入任何框架。
 */

import { iconEl } from './icons.js';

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
        else {
          for (const [k, v] of Object.entries(value)) {
            if (v === null || v === undefined) continue;
            if (k.startsWith('--')) el.style.setProperty(k, String(v));
            else el.style[k] = v;
          }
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

/** 数字千分位 */
export function fmtNum(n) {
  return (Number(n) || 0).toLocaleString('en-US');
}

/** 「2026-12-19 16:42」这种短时间戳（存档命名用） */
export function stamp() {
  return new Date().toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/* ------------------------------------------------------------------ 提示条 */

let toastHost = null;

export function toast(message, kind = 'info', ms = 2600) {
  if (!toastHost || !toastHost.isConnected) {
    toastHost = h('div', { class: 'ak-toast-host' });
    document.body.appendChild(toastHost);
  }
  const el = h('div', { class: ['ak-toast', `is-${kind}`] }, message);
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
 * 通用模态框。返回 { el, body, close }
 * content 可以是节点或返回节点的函数；actions: [{label, kind, onClick(close)}]
 */
export function modal({ title, subtitle, content, actions = [], width = '640px', onClose, beforeClose, closable = true } = {}) {
  const body = h('div', { class: 'ak-modal__body' });
  append(body, [typeof content === 'function' ? content() : content]);

  let closed = false;
  let asking = false;
  /* 关闭前可以先问一句（比如「有没保存的改动」）；返回 false 就不关。
     注意：按钮回调里拿到的 close 不带参数，强制关闭请直接改 closed 之外的流程。 */
  const close = async () => {
    if (closed || asking) return;
    if (typeof beforeClose === 'function') {
      asking = true;
      let ok = true;
      try {
        ok = (await beforeClose()) !== false;
      } catch {
        ok = true;
      }
      asking = false;
      if (!ok || closed) return;
    }
    closed = true;
    root.classList.remove('is-in');
    document.removeEventListener('keydown', onKey, true);
    setTimeout(() => {
      root.remove();
      if (typeof onClose === 'function') onClose();
    }, 200);
  };

  const footer = actions.length
    ? h('div', { class: 'ak-modal__foot' },
        actions.map((a) =>
          h('button', {
            class: ['ak-btn', a.kind ? `ak-btn--${a.kind}` : 'ak-btn--line'],
            onclick: () => (a.onClick ? a.onClick(close) : close()),
          }, h('span', { class: 'ak-btn__in' }, a.icon ? iconEl(a.icon) : null, a.label))
        ))
    : null;

  const root = h('div', { class: 'ak-modal-root' },
    h('div', { class: 'ak-modal__mask', onclick: closable ? () => close() : null }),
    h('div', { class: 'ak-modal', style: { '--modal-w': width } },
      h('div', { class: 'ak-modal__head' },
        h('div', { class: 'ak-modal__titles' },
          h('div', { class: 'ak-modal__title' }, title || ''),
          subtitle ? h('div', { class: 'ak-modal__sub' }, subtitle) : null
        ),
        closable
          ? h('button', { class: 'ak-ibtn', title: '关闭', onclick: () => close() }, iconEl('close'))
          : null
      ),
      body,
      footer
    )
  );

  document.body.appendChild(root);
  requestAnimationFrame(() => root.classList.add('is-in'));

  const onKey = (e) => {
    if (e.key === 'Escape' && closable) {
      e.stopPropagation();
      close();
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
    modal({
      title,
      width: '460px',
      content: h('div', { class: 'ak-confirm-text' }, message),
      actions: [
        { label: cancelLabel, kind: 'line', onClick: (close) => { done(false); close(); } },
        { label: okLabel, kind: danger ? 'danger' : 'primary', onClick: (close) => { done(true); close(); } },
      ],
      onClose: () => done(false),
    });
  });
}

/** 单行输入框弹窗：resolve 输入值（取消返回 null） */
export function promptDialog({ title, subtitle = '', label = '', value = '', placeholder = '', okLabel = '确定' } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    const input = h('input', { class: 'ak-input', value, placeholder });
    const submit = (close) => {
      done(input.value.trim());
      close();
    };
    const m = modal({
      title,
      subtitle,
      width: '480px',
      content: h('label', { class: 'ak-field' }, label ? h('span', { class: 'ak-field__label' }, label) : null, input),
      actions: [
        { label: '取消', kind: 'line', onClick: (close) => { done(null); close(); } },
        { label: okLabel, kind: 'primary', onClick: submit },
      ],
      onClose: () => done(null),
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit(m.close);
      }
    });
    setTimeout(() => {
      input.focus();
      input.select();
    }, 120);
  });
}
