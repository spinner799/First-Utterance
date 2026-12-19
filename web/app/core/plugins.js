/**
 * 前端插件装载器
 * ------------------------------------------------------------
 * 服务端扫 `plugins/<id>/plugin.json`，这里按 `/api/plugins` 给的清单，
 * 把启用插件的 `client.mjs` 动态 import 进来，调它的 `register(api)`。
 *
 * 插件能拿到的东西（`api`）：
 *   hook(name, fn)          挂一个钩子。目前只有 `beforePerform`
 *   promptNote(fn)          返回一段文字，会被接在系统提示词后面（可为空）
 *   settingsSection(fn)     在「导演设置」里画一块自己的设置区（fn(el, api)）
 *   roundOption(fn)         在玩家输入框旁边画一个每轮选项（fn(el, api)）
 *   request(path, body)     调自己插件的服务端（自动补 /api/plugin/<id>/）
 *   base                    插件自身信息
 *
 * 插件可以没有 client.mjs —— 那就只有服务端能力。
 */

import { toast } from './dom.js';

const state = {
  plugins: [],
  loaded: false,
};

/* --------------------------------------------------------------- 插件 API */

function makeApi(id) {
  const hooks = { beforePerform: [] };
  const notes = [];
  const sections = [];
  const roundOptions = [];

  return {
    base: { id },
    /** 插件可以直接弹一条提示（生成要等很久的时候很有用） */
    toast: (msg, level = 'info', ms = 3200) => toast(msg, level, ms),
    hook(name, fn) {
      if (!hooks[name]) hooks[name] = [];
      hooks[name].push(fn);
    },
    promptNote(fn) {
      notes.push(fn);
    },
    settingsSection(fn) {
      sections.push(fn);
    },
    roundOption(fn) {
      roundOptions.push(fn);
    },
    async request(path, body) {
      const url = `/api/plugin/${id}/${String(path || '').replace(/^\//, '')}`;
      const opt =
        body === undefined
          ? { headers: { Accept: 'application/json' } }
          : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
      const r = await fetch(url, opt);
      const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
      if (!r.ok || j.ok === false) throw new Error(j.error || `HTTP ${r.status}`);
      return j;
    },
    _internals: { hooks, notes, sections, roundOptions },
  };
}

/* --------------------------------------------------------------- 加载 */

export async function loadPlugins() {
  if (state.loaded) return state.plugins;
  state.loaded = true;
  state.plugins = [];

  let list = [];
  try {
    const r = await fetch('/api/plugins');
    const j = await r.json();
    list = Array.isArray(j.plugins) ? j.plugins : [];
  } catch {
    return state.plugins;
  }

  for (const meta of list) {
    if (!meta.enabled || !meta.hasClient) continue;
    try {
      const mod = await import(`/plugins/${meta.id}/${meta.client}?v=${Date.now()}`);
      const api = makeApi(meta.id);
      api.base = { ...meta };
      if (typeof mod.register === 'function') await mod.register(api);
      state.plugins.push({ meta, api });
    } catch (err) {
      console.warn(`[plugin] ${meta.id} 的客户端加载失败：`, err);
    }
  }
  return state.plugins;
}

export function getPlugins() {
  return state.plugins;
}

/** 插件列表（含未启用的），给设置面板用 */
export async function listPlugins() {
  try {
    const r = await fetch('/api/plugins');
    const j = await r.json();
    return Array.isArray(j.plugins) ? j.plugins : [];
  } catch {
    return [];
  }
}

export async function setEnabled(ids) {
  const r = await fetch('/api/plugins', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: ids }),
  });
  return (await r.json()).plugins || [];
}

/* --------------------------------------------------------------- 钩子 */

/**
 * 依次调用所有插件的某个钩子。
 * 目前只有 beforePerform 有「返回值传递」的语义：每个插件的返回值会成为下一个的输入。
 */
export async function runHook(name, payload) {
  let carried = payload;
  for (const { api } of state.plugins) {
    const list = api._internals.hooks[name] || [];
    for (const fn of list) {
      const out = await fn(carried);
      if (name === 'beforePerform' && typeof out === 'string') carried = { ...carried, script: out };
    }
  }
  return name === 'beforePerform' ? carried.script : undefined;
}

/** 汇总所有插件的提示词附注（接在系统提示词后面） */
export async function promptNotes(ctx) {
  const out = [];
  for (const { api } of state.plugins) {
    for (const fn of api._internals.notes) {
      try {
        const t = await fn(ctx);
        if (t && String(t).trim()) out.push(String(t).trim());
      } catch {
        /* 插件自己出错不影响主流程 */
      }
    }
  }
  return out.join('\n\n');
}

export function settingsSections() {
  return state.plugins.flatMap(({ api }) => api._internals.sections.map((fn) => ({ api, fn })));
}

export function roundOptions() {
  return state.plugins.flatMap(({ api }) => api._internals.roundOptions.map((fn) => ({ api, fn })));
}
