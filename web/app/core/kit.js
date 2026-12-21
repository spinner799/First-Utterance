/**
 * 首言 · 界面零件
 * ------------------------------------------------------------
 * 视图层只拼装这些零件，不再各自手写 DOM 结构：
 * 按钮 / 图标按钮 / 标签 / 面板 / 页头 / 空态 / 提示 / 表单行 / 子选项卡 / 滑块。
 *
 * 约定：按钮必须走 btn()（外层切角 + 内层铺底），其余元素只用 base.css 里的原子类。
 */

import { h } from './dom.js';
import { iconEl } from './icons.js';
import { isTheme } from './theme.js';
import { mountHero } from './art5.js';
import { mountSanctumHero } from './art6.js';
import { mountHero as mountHero7 } from './art7.js';

/* ------------------------------------------------------------------ 按钮 */

/**
 * @param {object} o
 * @param {string} [o.label]      文字
 * @param {string} [o.icon]       图标名
 * @param {'primary'|'line'|'accent'|'danger'|'ghost'} [o.kind]
 * @param {'sm'|'md'|'lg'} [o.size]
 */
export function btn({ label, icon, kind = 'line', size = 'md', onClick, title, disabled = false, block = false, type = 'button', stop = false } = {}) {
  const inner = h('span', { class: 'ak-btn__in' }, icon ? iconEl(icon) : null, label ? h('span', null, label) : null);
  const el = h(
    'button',
    {
      class: ['ak-btn', `ak-btn--${kind}`, size !== 'md' ? `ak-btn--${size}` : '', block ? 'ak-btn--block' : ''],
      type,
      title: title || null,
      disabled: disabled || null,
      onclick: onClick
        ? (e) => {
            if (stop) e.stopPropagation();
            onClick(e);
          }
        : null,
    },
    inner
  );
  return el;
}

/** 方形图标按钮 */
export function iconBtn({ icon, title, onClick, danger = false, on = false, small = false, stop = false } = {}) {
  return h(
    'button',
    {
      class: ['ak-ibtn', danger ? 'is-danger' : '', on ? 'is-on' : '', small ? 'ak-ibtn--sm' : ''],
      type: 'button',
      title: title || null,
      onclick: (e) => {
        if (stop) e.stopPropagation();
        if (onClick) onClick(e);
      },
    },
    iconEl(icon)
  );
}

/* ------------------------------------------------------------------ 小件 */

export function tag(text, kind = '') {
  return h('span', { class: ['ak-tag', kind ? `ak-tag--${kind}` : ''] }, text);
}

export function chip(text, kind = '') {
  return h('span', { class: ['ak-chip', kind ? `ak-chip--${kind}` : ''] }, text);
}

export function code(text) {
  return h('code', { class: 'ak-code' }, text);
}

export function dot() {
  return h('span', { class: 'ak-dot' });
}

export function hr(text) {
  return h('div', { class: 'ak-hr' }, text || '');
}

export function barcode() {
  return h('div', { class: 'ak-barcode' });
}

export function hazard() {
  return h('div', { class: 'ak-hazard' });
}

/* ------------------------------------------------------------------ 面板 */

export function panel({ title, sub, actions, children, flush = false, accent = true, className = '' } = {}) {
  const el = h('section', { class: ['ak-panel', accent ? 'ak-panel--accent' : '', className] });
  if (title) {
    el.appendChild(
      h('div', { class: 'ak-panel__head' },
        h('div', { class: 'ak-panel__title' }, title),
        sub ? h('div', { class: 'ak-panel__sub' }, sub) : null,
        h('div', { class: 'ak-panel__spacer' }),
        actions || null
      )
    );
  }
  el.appendChild(h('div', { class: ['ak-panel__body', flush ? 'ak-panel__body--flush' : ''] }, children));
  return el;
}

/** 页头：标签条 + 编号 + 中文标题 + 英文小标 + 说明 + 右侧动作 */
export function pageHead({ idx = '01', title, en = '', sub = '', actions = [] } = {}) {
  // 页头右侧那个巨大的衬线字母：取英文名的首字母，没有就用标题的首字
  const letter = String(en || title || 'S').trim().charAt(0).toUpperCase();
  const el = h('header', { class: 'ak-phead', dataset: { letter } },
    h('div', { class: 'ak-phead__main' },
      h('div', { class: 'ak-phead__tag' }, `OPERATION ${idx}${en ? ` · ${en}` : ''}`),
      h('div', { class: 'ak-phead__line' },
        h('span', { class: 'ak-phead__idx' }, idx),
        h('h2', { class: 'ak-phead__title' }, title),
        en ? h('span', { class: 'ak-phead__en' }, en) : null
      ),
      sub ? h('p', { class: 'ak-phead__sub' }, sub) : null
    ),
    actions && actions.length ? h('div', { class: 'ak-phead__actions' }, actions) : null
  );
  /* v5「澄金」/ v6「圣迹」/ v7「星沙」各自挂载独立页头艺术，其余主题保持纯 CSS */
  if (isTheme('v5')) mountHero(el, { idx, letter, en });
  else if (isTheme('v6')) mountSanctumHero(el, { idx, letter, en });
  else if (isTheme('v7')) mountHero7(el, { idx, letter, en });
  return el;
}

/** 小节标题 */
export function sectionTitle(text, sub = '') {
  return h('div', { class: 'ak-sect' }, h('b', null, text), sub ? h('span', null, sub) : null);
}

/* ------------------------------------------------------------ 空态 / 提示 */

export function empty({ icon, title, text, action, error = false } = {}) {
  return h('div', { class: ['ak-empty', title ? 'ak-empty--big' : '', error ? 'is-error' : ''] },
    icon ? h('div', { class: 'ak-empty__ic' }, iconEl(icon)) : null,
    title ? h('b', null, title) : null,
    text ? h('span', null, text) : null,
    action || null
  );
}

/**
 * 提示卡。text 可以是字符串、字符串数组或节点数组（每段一个 <p>）。
 */
export function notice({ title, text, kind = 'info', icon = 'help' } = {}) {
  const paragraphs = (Array.isArray(text) ? text : [text])
    .filter(Boolean)
    .map((t) => (typeof t === 'string' ? h('p', null, t) : t));
  return h('div', { class: ['ak-notice', kind !== 'info' ? `ak-notice--${kind}` : ''] },
    h('span', { class: 'ak-notice__ic' }, iconEl(icon)),
    h('div', { class: 'ak-notice__body' }, title ? h('b', null, title) : null, paragraphs)
  );
}

/* ------------------------------------------------------------------ 表单 */

export function field(label, control, hint) {
  return h('label', { class: 'ak-field' },
    label ? h('span', { class: 'ak-field__label' }, label) : null,
    control,
    hint ? h('span', { class: 'ak-field__hint' }, hint) : null
  );
}

export function checkRow(input, text) {
  return h('label', { class: 'ak-check' }, input, h('span', null, text));
}

/**
 * 搜索框（中文输入法友好）。
 * 组词期间不回调，compositionend 才回调一次；元素本身常驻，调用方只重绘列表。
 */
export function searchInput({ value = '', placeholder = '', onInput, className = '' } = {}) {
  const input = h('input', { class: ['ak-input', 'ak-search', className], type: 'search', value, placeholder });
  let composing = false;
  const emit = (e) => {
    if (onInput) onInput(input.value, e);
  };
  input.addEventListener('compositionstart', () => {
    composing = true;
  });
  input.addEventListener('compositionend', () => {
    composing = false;
    emit();
  });
  input.addEventListener('input', (e) => {
    if (composing || e.isComposing) return;
    emit(e);
  });
  input.addEventListener('search', () => emit());
  return input;
}

/* ------------------------------------------------------------------ 导航 */

/** 子选项卡 */
export function subtabs(items, activeId, onChange) {
  const bar = h('div', { class: 'ak-tabs' });
  for (const t of items) {
    bar.appendChild(
      h('button', {
        class: ['ak-tab', t.id === activeId ? 'is-active' : ''],
        type: 'button',
        onclick: () => onChange(t.id),
      }, t.icon ? iconEl(t.icon) : null, t.label)
    );
  }
  return bar;
}

/** 二选一开关：mode 为 'all' | 'list' */
export function modeSwitch(mode, onChange, allLabel, listLabel) {
  const isList = mode === 'list';
  return h('div', { class: 'ak-switch' },
    h('button', { class: ['ak-switch__btn', !isList ? 'is-active' : ''], type: 'button', onclick: () => (isList ? onChange('all') : null) }, allLabel),
    h('button', { class: ['ak-switch__btn', isList ? 'is-active' : ''], type: 'button', onclick: () => (isList ? null : onChange('list')) }, listLabel)
  );
}

/* ------------------------------------------------------------------ 数据 */

/** 键值表：[[key, value], …] */
export function kv(pairs) {
  return h('div', { class: 'ak-kv' }, pairs.map(([k, v]) => [h('span', null, k), h('b', null, v)]));
}

/** 数字统计条：[[value, label], …] */
export function stats(items) {
  return h('div', { class: 'ak-stats' }, items.map(([v, l]) => h('div', { class: 'ak-stat' }, h('b', null, v), h('span', null, l))));
}

/* ------------------------------------------------------------------ 滑块 */

/**
 * 一行「滑块 + 数字框」。log = true 时滑块走对数刻度（跨两三个数量级时用）。
 * 返回 { el, set(value) }：外部改了值（比如切了预设）用 set() 同步两个控件。
 */
export function sliderRow({ label, hint, min, max, step = 1, log = false, value, onCommit }) {
  const toSlider = (v) => {
    const clamped = Math.min(max, Math.max(min, Number(v) || min));
    if (!log) return Math.round(clamped);
    return Math.round((1000 * Math.log(clamped / min)) / Math.log(max / min));
  };
  const fromSlider = (t) => {
    if (!log) return Number(t);
    const v = min * Math.pow(max / min, t / 1000);
    /* 对数刻度出来的数很难看，按量级取整：8,213 → 8,000 */
    const mag = Math.pow(10, Math.max(0, String(Math.round(v)).length - 2));
    return Math.max(min, Math.round(v / mag) * mag);
  };

  const range = h('input', { class: 'ak-range', type: 'range', min: '0', max: log ? '1000' : String(max), step: log ? '1' : String(step) });
  const box = h('input', { class: 'ak-input ak-input--sm ak-range-box', type: 'number', min: String(min), max: String(max), step: String(step) });

  const paint = (v) => {
    range.value = String(toSlider(v));
    box.value = String(v);
    const span = log ? 1000 : max;
    const pct = log ? (Number(range.value) / 1000) * 100 : ((Number(range.value) - 0) / span) * 100;
    range.style.setProperty('--pct', `${Math.max(0, Math.min(100, pct)).toFixed(2)}%`);
  };

  const commit = (v) => {
    let next = Math.min(max, Math.max(min, Number(v)));
    if (!Number.isFinite(next)) next = value;
    if (log) next = fromSlider(toSlider(next));
    paint(next);
    if (onCommit) onCommit(next);
  };

  range.addEventListener('input', () => commit(fromSlider(Number(range.value))));
  box.addEventListener('change', () => commit(Number(box.value)));

  paint(value);

  const el = h('div', { class: 'ak-slider' },
    h('div', { class: 'ak-slider__head' },
      h('span', { class: 'ak-slider__label' }, label),
      box
    ),
    range,
    hint ? h('span', { class: 'ak-field__hint' }, hint) : null
  );

  return { el, set: paint };
}
