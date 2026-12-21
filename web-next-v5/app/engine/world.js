/**
 * 首言 · 世界预设的数据模型（纯函数）
 * ------------------------------------------------------------
 * 一个「世界」包含三部分：
 *   1. 世界资源 —— 允许被这个世界的故事调用（因而会被发给 AI 接口）的背景与立绘
 *   2. 世界角色 —— 同上，允许调用的角色卡
 *   3. 世界书   —— 一本按触发词抓取的设定集（见 lore.js）
 *
 * 剧情与世界的关系：剧本自己声明 `@meta world: <世界名>`，
 * 程序据此去调这个世界的内容。没有世界就不该开演。
 */

import { DEFAULT_LORE_SETTINGS, normalizeLorebook } from './lore.js';
import { normalizeStatusBar, emptyStatusBar } from './status.js';

export function emptyWorld(name = '未命名世界') {
  return {
    id: name,
    name,
    description: '',
    settings: { ...DEFAULT_LORE_SETTINGS },
    resources: { mode: 'all', backgrounds: [], sprites: [], audio: [] },
    characters: { mode: 'all', cards: [] },
    /* 状态栏：这个世界里的人「随时能被查到」的几栏数据，由模型每轮输出 */
    statusBar: emptyStatusBar(),
    createdAt: 0,
    updatedAt: 0,
  };
}

/** 把任意来源的世界数据补齐成规范形状 */
export function normalizeWorld(raw, id = '') {
  const base = emptyWorld(raw && raw.name ? raw.name : id || '未命名世界');
  const world = Object.assign(base, raw || {});
  world.id = id || raw?.id || world.name;
  world.name = world.name || world.id;
  world.settings = Object.assign({}, DEFAULT_LORE_SETTINGS, raw?.settings || {});
  const res = raw?.resources || {};
  world.resources = {
    mode: res.mode === 'list' ? 'list' : 'all',
    backgrounds: Array.isArray(res.backgrounds) ? res.backgrounds.slice() : [],
    sprites: Array.isArray(res.sprites) ? res.sprites.slice() : [],
    audio: Array.isArray(res.audio) ? res.audio.slice() : [],
  };
  const cast = raw?.characters || {};
  world.characters = {
    mode: cast.mode === 'list' ? 'list' : 'all',
    cards: Array.isArray(cast.cards) ? cast.cards.slice() : [],
  };
  world.statusBar = normalizeStatusBar(raw?.statusBar);
  return world;
}

/** 名字归一化：忽略大小写与扩展名 */
export function normName(s) {
  return String(s == null ? '' : s)
    .trim()
    .toLowerCase()
    .replace(/\.[^.]+$/, '');
}

/** 这个名字是否在世界允许的资源清单里 */
export function allowsResource(world, kind, name) {
  const res = world?.resources;
  if (!res || res.mode !== 'list') return true; // 全库可用
  const list = res[kind] || [];
  const target = normName(name);
  return list.some((x) => normName(x) === target);
}

/**
 * 这个角色是否在世界允许的角色清单里。
 * 清单里存的是**角色卡文件名**（如 lan.json），而剧本里写的是**显示名**（如 岚），
 * 所以这里同时接受：文件名、id、显示名 —— 传 cards（来自 /api/assets?type=characters）即可。
 */
export function allowsCharacter(world, cardName, cards = []) {
  const cast = world?.characters;
  if (!cast || cast.mode !== 'list') return true;
  const target = normName(cardName);
  for (const entry of cast.cards || []) {
    if (normName(entry) === target) return true;
    const card = cards.find((c) => normName(c.name) === normName(entry) || normName(c.id) === normName(entry));
    if (!card) continue;
    if (normName(card.displayName) === target) return true;
    if (normName(card.data?.name) === target) return true;
    if (normName(card.id) === target) return true;
    if (normName(card.data?.id) === target) return true;
  }
  return false;
}

/**
 * 拿剧本去核对世界：剧本引用了、但不在本世界允许清单里的东西。
 * 这是「软约束」——只报告，不阻止演出（写第一稿时不该被卡住）。
 *
 * @param {object} program parseScript 的产物
 * @param {object} world   世界预设
 * @param {Array}  cards   角色卡列表（来自 /api/assets?type=characters），用于把文件名对到显示名
 */
export function auditScriptAgainstWorld(program, world, cards = []) {
  const result = { sprites: [], backgrounds: [], speakers: [], limited: { sprites: false, backgrounds: false, characters: false } };
  if (!program || !world) return result;

  const res = world.resources || {};
  const cast = world.characters || {};
  result.limited.sprites = res.mode === 'list' && (res.sprites || []).length > 0;
  result.limited.backgrounds = res.mode === 'list' && (res.backgrounds || []).length > 0;
  result.limited.characters = cast.mode === 'list' && (cast.cards || []).length > 0;

  if (result.limited.sprites) {
    result.sprites = (program.used?.sprites || []).filter((n) => !allowsResource(world, 'sprites', n));
  }
  if (result.limited.backgrounds) {
    result.backgrounds = (program.used?.backgrounds || []).filter((n) => n !== '__black__' && !allowsResource(world, 'backgrounds', n));
  }
  if (result.limited.characters) {
    result.speakers = (program.used?.speakers || []).filter((n) => !allowsCharacter(world, n, cards));
  }
  result.ok = !result.sprites.length && !result.backgrounds.length && !result.speakers.length;
  return result;
}

/** 一句话摘要，用于列表与徽记 */
export function summarizeWorld(world, lorebook) {
  const entries = normalizeLorebook(lorebook).entries;
  const enabled = entries.filter((e) => e.enabled).length;
  const res = world?.resources || {};
  const cast = world?.characters || {};
  const resCount = res.mode === 'list' ? (res.backgrounds || []).length + (res.sprites || []).length : -1;
  const castCount = cast.mode === 'list' ? (cast.cards || []).length : -1;
  return {
    entries: entries.length,
    enabledEntries: enabled,
    resources: resCount,
    cast: castCount,
    line: [
      `${enabled}/${entries.length} 条词条生效`,
      resCount < 0 ? '素材全库可用' : `素材 ${resCount} 项`,
      castCount < 0 ? '角色全库可用' : `角色 ${castCount} 位`,
    ].join(' · '),
  };
}

/** 剧本里声明的世界名（@meta world: xxx） */
export function worldNameOfProgram(program) {
  const meta = (program && program.meta) || {};
  return String(meta.world || meta['世界'] || '').trim();
}

/**
 * 把一份剧本里的世界绑定改成 worldName。
 * 有 @meta world: 就改那一行，没有就插在第一个 @meta 后面（都没有就放最前面）。
 */
export function setWorldInScript(content, worldName) {
  const lines = String(content == null ? '' : content).split(/\r?\n/);
  const re = /^@(?:meta\s+(?:world|世界|世界预设)\s*[:：]|(?:world|世界)\s+)/i;
  let replaced = false;
  const out = lines.map((line) => {
    if (!replaced && re.test(line.trim())) {
      replaced = true;
      return `@meta world: ${worldName}`;
    }
    return line;
  });
  if (!replaced) {
    const idx = out.findIndex((l) => l.trim().startsWith('@meta'));
    const at = idx >= 0 ? idx + 1 : 0;
    out.splice(at, 0, `@meta world: ${worldName}`);
  }
  return out.join('\n');
}

export default normalizeWorld;
