/**
 * 首言 · VNScript 解析器
 * ------------------------------------------------------------
 * 把一份纯文本文档（.vns）解析成叙事引擎可执行的一串「指令」。
 *
 * 设计原则：
 *   1. 纯函数、零 DOM 依赖 —— 既能在浏览器里跑，也能在 Node 里跑无头测试。
 *   2. 面向大语言模型写作 —— 逐行、显式、容错；已知错误只记警告不中断。
 *   3. 解析与执行分离 —— 解析产物是一份可检查、可统计、可跳转的程序。
 *
 * 语法详见 docs/VNScript-叙事脚本格式规范.md
 */

/* ------------------------------------------------------------------ 常量表 */

/** 舞台上的立绘位置（左中右为主，另有远近两个可选位） */
export const POSITIONS = ['farleft', 'left', 'center', 'right', 'farright'];

export const POSITION_ALIAS = {
  farleft: 'farleft', left2: 'farleft', 远左: 'farleft', 最左: 'farleft', ll: 'farleft',
  left: 'left', l: 'left', 左: 'left', 左侧: 'left', 左边: 'left',
  center: 'center', centre: 'center', c: 'center', middle: 'center', mid: 'center',
  中: 'center', 中央: 'center', 中间: 'center',
  right: 'right', r: 'right', 右: 'right', 右侧: 'right', 右边: 'right',
  farright: 'farright', right2: 'farright', 远右: 'farright', 最右: 'farright', rr: 'farright',
};

/** 视觉过渡效果（背景 / 立绘共用） */
export const EFFECTS = {
  none: { default: 0, desc: '无过渡，瞬间切换' },
  fade: { default: 480, desc: '淡入 / 淡出（最常用，默认）' },
  slide: { default: 420, desc: '从舞台外侧滑入 / 滑出' },
  rise: { default: 460, desc: '从下方浮起 / 沉下（立绘入场常用）' },
  zoom: { default: 520, desc: '由小放大浮现 / 缩小消失' },
  black: { default: 700, desc: '先黑屏再切换（仅背景，转折场常用）' },
  white: { default: 700, desc: '先闪白再切换（仅背景，激烈处常用）' },
  dissolve: { default: 640, desc: '亮部溶解（仅背景，回忆 / 幻境）' },
};

/** 时长写法：数字=毫秒；带 s 后缀=秒；也支持几个预设词 */
export const DURATION_PRESET = { instant: 0, fast: 200, normal: 480, slow: 900, veryfast: 120, veryslow: 1600 };

/** @flash 支持的颜色 */
export const FLASH_COLORS = {
  white: '#ffffff', 白: '#ffffff', 闪白: '#ffffff',
  black: '#000000', 黑: '#000000',
  red: '#e5484d', 红: '#e5484d', 血红: '#8e1d20',
  blue: '#3f5bd9', 蓝: '#3f5bd9', 青: '#3aa6b9',
  green: '#3f9d6d', 绿: '#3f9d6d',
  amber: '#e0a33e', gold: '#e0a33e', 金: '#e0a33e', 琥珀: '#e0a33e',
  purple: '#7a5af0', 紫: '#7a5af0',
};

/** @shake 的强度预设 */
export const SHAKE_PRESETS = {
  light: 4, soft: 4, 轻: 4, slight: 3, 微: 3,
  normal: 9, 普通: 9, 中: 9,
  strong: 16, 强: 16, 强烈: 16,
  heavy: 22, 剧烈: 22, 猛: 22,
  quake: 30, 地震: 30, 崩塌: 30,
};

const BLACKOUT_MODE = { in: 'in', out: 'out', on: 'in', off: 'out', hold: 'in', clear: 'clear', reset: 'clear', 黑: 'in', 亮: 'out' };

/** 指令别名表：写法 -> 规范指令名。中英文均可。 */
export const DIRECTIVE_ALIAS = {
  meta: 'meta', 元信息: 'meta', title: 'meta', 标题: 'meta', author: 'meta', 作者: 'meta',
  desc: 'meta', description: 'meta', 简介: 'meta', 描述: 'meta',
  bg: 'bg', background: 'bg', 背景: 'bg', 背景图: 'bg', scene: 'bg',
  cg: 'cg', 演出图: 'cg', 插图: 'cg', cg图: 'cg', illustration: 'cg',
  show: 'show', 立绘: 'show', 显示: 'show', 出场: 'show', sprite: 'show', enter: 'show',
  hide: 'hide', 隐藏: 'hide', 退场: 'hide', 消失: 'hide', exit: 'hide',
  move: 'move', 移动: 'move', 换位: 'move',
  clear: 'clear', 清空: 'clear', 全员退场: 'clear',
  focus: 'focus', 聚焦: 'focus', 聚光: 'focus', 特写: 'focus',
  shake: 'shake', 震动: 'shake', 抖屏: 'shake', 摇屏: 'shake',
  flash: 'flash', 闪白: 'flash', 闪光: 'flash', 闪: 'flash',
  blackout: 'blackout', 黑屏: 'blackout', 遮黑: 'blackout',
  wait: 'wait', 等待: 'wait', pause: 'wait',
  click: 'click', wait_click: 'click', 等待点击: 'click', 点击继续: 'click',
  letterbox: 'letterbox', 黑边: 'letterbox', 电影黑边: 'letterbox',
  say: 'say', 说: 'say', 台词: 'say',
  narration: 'narration', narr: 'narration', n: 'narration', 旁白: 'narration', 叙述: 'narration',
  text: 'text', textspeed: 'text', 文本: 'text', 打字速度: 'text',
  status: 'status', 状态栏: 'status', 状态: 'status', panel: 'status', 面板: 'status',
  textbox: 'textbox', 对话框: 'textbox', 文本框: 'textbox', box: 'textbox',
  label: 'label', mark: 'label', 标签: 'label', 标记: 'label',
  jump: 'jump', goto: 'jump', 跳转: 'jump', 前往: 'jump',
  choice: 'choice', 选择: 'choice', 选项: 'choice',
  option: 'option', opt: 'option', 分支: 'option',
  input: 'input', 输入: 'input', 玩家输入: 'input',
  set: 'set', var: 'set', 设置: 'set', 变量: 'set',
  if: 'if', 如果: 'if',
  else: 'else', 否则: 'else',
  endif: 'endif', 结束如果: 'endif', 如果结束: 'endif',
  end: 'end', 结束: 'end', 完结: 'end', finish: 'end',
  bgm: 'bgm', 音乐: 'bgm', 背景音乐: 'bgm',
  se: 'se', 音效: 'se', sound: 'se',
  note: 'note', 注释: 'note', comment: 'note',
};

/** 元信息的键名归一化 */
const META_KEY_ALIAS = {
  title: 'title', 标题: 'title', name: 'title',
  author: 'author', 作者: 'author',
  desc: 'description', description: 'description', 简介: 'description', 描述: 'description', summary: 'description',
  start: 'start', 起始标签: 'start', 起点: 'start',
  world: 'world', 世界: 'world', 世界预设: 'world',
  version: 'version', 版本: 'version',
  tags: 'tags', 标签: 'tags',
};

/** 说话人写成这些名字时按旁白处理 */
const NARRATOR_ALIAS = new Set(['旁白', 'narrator', 'narration', 'n', '画外', '旁白君']);

/** 角色名合法性：1~16 个字符，不含空白与冒号 */
const SPEAKER_RE = /^[\u4e00-\u9fa5\u3040-\u30ffA-Za-z0-9_·・'’\-]{1,16}$/;
const SPEAKER_BAN = new Set(['http', 'https', 'file', 'mailto', 'data', 'www']);

/* ------------------------------------------------------------------ 小工具 */

/** "600" -> 600 ; "0.6s" -> 600 ; "fast" -> 200 */
export function parseDuration(input, fallback = 0) {
  if (input == null || input === '') return fallback;
  const raw = String(input).trim().toLowerCase();
  if (raw in DURATION_PRESET) return DURATION_PRESET[raw];
  const m = /^(-?\d+(?:\.\d+)?)\s*(ms|s|秒|毫秒)?$/.exec(raw);
  if (!m) return fallback;
  const num = Number(m[1]);
  const unit = m[2];
  if (unit === 's' || unit === '秒') return Math.round(num * 1000);
  return Math.round(num);
}

/** 把一段参数切成 token；支持 "引号包住 空格" 的写法 */
export function tokenizeArgs(str) {
  const tokens = [];
  const s = String(str || '');
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;
    let buf = '';
    let quoted = false;
    while (i < s.length && !/\s/.test(s[i])) {
      const c = s[i];
      const close = { '"': '"', '“': '”', '「': '」', '『': '』', "'": "'", '‘': '’' }[c];
      if (close) {
        quoted = true;
        i++;
        while (i < s.length && s[i] !== close) {
          buf += s[i];
          i++;
        }
        if (i < s.length) i++;
        continue;
      }
      buf += c;
      i++;
    }
    let key = null;
    let value = buf;
    const ci = buf.search(/[:：]/);
    if (ci > 0) {
      const maybeKey = buf.slice(0, ci);
      if (/^[A-Za-z_][\w-]*$/.test(maybeKey)) {
        key = maybeKey.toLowerCase();
        value = buf.slice(ci + 1);
      }
    }
    tokens.push({ raw: buf, key, value, quoted });
  }
  return tokens;
}

/** 参数访问器：让各指令用同一种方式读参数 */
export class Args {
  constructor(str) {
    this.tokens = tokenizeArgs(str);
    this.raw = String(str || '').trim();
  }
  get(...keys) {
    for (const t of this.tokens) {
      if (t.key && keys.includes(t.key)) return t.value;
    }
    return undefined;
  }
  has(...keys) {
    return this.get(...keys) !== undefined;
  }
  /** 第 n 个「没有 key」的参数（含引号包住的） */
  pos(n) {
    const list = this.tokens.filter((t) => !t.key);
    return list[n] ? list[n].value : undefined;
  }
  token(n) {
    return this.tokens[n];
  }
  /** 裸关键词后面的那个 token 的原始写法，例如 at / with / to */
  after(keyword) {
    for (let i = 0; i < this.tokens.length; i++) {
      const t = this.tokens[i];
      if (!t.key && t.value.toLowerCase() === keyword) {
        return this.tokens[i + 1] ? this.tokens[i + 1].raw : undefined;
      }
    }
    return undefined;
  }
  flag(name) {
    return this.tokens.some((t) => !t.key && t.value.toLowerCase() === name);
  }
  get rawTokens() {
    return this.tokens.map((t) => t.raw);
  }
  /** 第一个既不是 key 也不在 exclude 里的自由参数 */
  firstFree(exclude = []) {
    for (const t of this.tokens) {
      if (t.key) continue;
      if (exclude.includes(t.value.toLowerCase())) continue;
      return t.value;
    }
    return undefined;
  }

  /**
   * 取一个「名字」参数，并把被空格切开的括号后缀接回去。
   *
   * 素材名里常常带空格和括号：`卡西米尔·竞技场·夜晚 (23_G08).png`、`瀑布·碧潭 (falls_1).png`。
   * 而参数是按空白切分的，不写引号就会变成两个 token，名字被截断成
   * `卡西米尔·竞技场·夜晚` —— 于是「找不到背景」，舞台上出现一块占位色块。
   * 写引号能解决，但导演模型不会记得加。
   *
   * 所以这里兜一层：**只看紧跟其后的那一个 token 是不是以括号开头**。
   * 只接括号，不接普通词 —— 否则 `@show 岚 at left flip` 里的 `flip` 会被粘进名字里。
   */
  nameFree(exclude = []) {
    for (let i = 0; i < this.tokens.length; i++) {
      const t = this.tokens[i];
      if (t.key) continue;
      if (exclude.includes(t.value.toLowerCase())) continue;
      const next = this.tokens[i + 1];
      if (next && /^[（(]/.test(String(next.raw || ''))) {
        return `${t.value} ${next.value}`;
      }
      return t.value;
    }
    return undefined;
  }
}

/** 解析 "fade:600" 这样的过渡描述 */
export function parseEffect(raw, fallbackType = 'fade') {
  if (raw == null || raw === '') return null;
  const [nameRaw, durRaw] = String(raw).split(/[:：]/);
  const name = String(nameRaw || '').trim().toLowerCase();
  const known = Object.prototype.hasOwnProperty.call(EFFECTS, name);
  const type = known ? name : fallbackType;
  const dur = durRaw != null ? parseDuration(durRaw, EFFECTS[type].default) : EFFECTS[type].default;
  return { type, duration: dur, unknown: known ? undefined : name };
}

/**
 * 从参数里读出「过渡效果」。支持全部常见写法：
 *   with fade:600 / with fade / fade:600 / effect:zoom:500 / with:900
 */
function readEffect(args, fallbackType = 'fade', defaultOn = true) {
  const withRaw = args.after('with');
  if (withRaw) {
    const e = parseEffect(withRaw, fallbackType);
    if (e) return e;
  }
  const direct = args.get('with', 'effect', 'transition', 'fade', '转场');
  if (direct !== undefined && direct !== '') {
    if (/^\d+(\.\d+)?(ms|s|秒)?$/.test(direct)) return { type: fallbackType, duration: parseDuration(direct, EFFECTS[fallbackType].default) };
    const e = parseEffect(direct, fallbackType);
    if (e) return e;
  }
  // 形如 "fade:600" 直接出现在参数里（key 恰好是效果名）
  for (const t of args.tokens) {
    if (t.key && Object.prototype.hasOwnProperty.call(EFFECTS, t.key)) {
      return parseEffect(`${t.key}:${t.value}`, fallbackType);
    }
  }
  return defaultOn ? { type: fallbackType, duration: EFFECTS[fallbackType].default } : null;
}

/* --------------------------------------------------------------- 内联标记 */

/**
 * 台词里的内联标记 -> 节点数组。
 *   **强调**   -> 加粗强调
 *   {w:400}    -> 停顿 400ms（不写数字默认 200）
 *   \n         -> 换行
 */
export function parseInline(text) {
  const src = String(text == null ? '' : text);
  const nodes = [];
  let buf = '';
  const flush = () => {
    if (buf) {
      nodes.push({ t: 'text', v: buf });
      buf = '';
    }
  };
  let i = 0;
  while (i < src.length) {
    if (src[i] === '\\' && (src[i + 1] === 'n' || src[i + 1] === 'N')) {
      flush();
      nodes.push({ t: 'br' });
      i += 2;
      continue;
    }
    if (src[i] === '{') {
      const end = src.indexOf('}', i);
      if (end > -1) {
        const body = src.slice(i + 1, end).trim();
        const m = /^(?:w|wait|pause|停顿)\s*[:：]?\s*(\d+)?$/i.exec(body);
        if (m) {
          flush();
          nodes.push({ t: 'pause', ms: m[1] ? Number(m[1]) : 200 });
          i = end + 1;
          continue;
        }
      }
    }
    if (src[i] === '*' && src[i + 1] === '*') {
      const end = src.indexOf('**', i + 2);
      if (end > -1) {
        flush();
        nodes.push({ t: 'em', v: src.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    }
    buf += src[i];
    i++;
  }
  flush();
  return nodes;
}

/** 把内联标记降级成纯文本（列表预览、日志用） */
export function inlineToPlain(text) {
  return parseInline(text)
    .map((n) => (n.t === 'text' ? n.v : n.t === 'em' ? n.v : n.t === 'br' ? '\n' : ''))
    .join('');
}

/**
 * 变量插值：台词里写 {{变量名}} 会被替换成该变量的值。
 * 支持默认值写法 {{变量名|默认文字}}。
 * 用于把玩家的 @input 内容回显进后续台词。
 */
export function interpolate(text, vars) {
  const src = String(text == null ? '' : text);
  if (!src.includes('{{')) return src;
  const table = vars || {};
  return src.replace(/\{\{\s*([^}|]+?)\s*(?:\|([^}]*))?\}\}/g, (whole, name, fallback) => {
    const v = table[name];
    if (v === undefined || v === null || v === '') return fallback === undefined ? '' : fallback;
    return String(v);
  });
}

/* ------------------------------------------------------------ 主解析流程 */

function warn(warnings, line, text, message) {
  warnings.push({ line, text, message });
}

/**
 * 解析一份脚本文本。
 * @param {string} source
 * @param {{strict?: boolean}} [options]
 */
export function parseScript(source, options = {}) {
  const text = String(source == null ? '' : source).replace(/^\uFEFF/, '');
  const lines = text.split(/\r\n|\r|\n/);
  const instructions = [];
  const warnings = [];
  const meta = {};
  const stats = { lines: lines.length, instructions: 0, dialogues: 0, commands: 0, byOp: {} };
  const used = { backgrounds: new Set(), sprites: new Set(), speakers: new Set(), bgm: new Set(), se: new Set(), cgs: new Set() };
  let pendingChoice = null;
  const conditionalStack = [];

  const push = (ins) => {
    ins.index = instructions.length;
    instructions.push(ins);
    stats.instructions++;
    stats.byOp[ins.op] = (stats.byOp[ins.op] || 0) + 1;
    if (ins.op === 'say' || ins.op === 'narration') stats.dialogues++;
    return ins;
  };

  for (let li = 0; li < lines.length; li++) {
    const lineNo = li + 1;
    const line = lines[li].trim();

    if (!line) continue;
    if (line.startsWith('#') || line.startsWith('//') || line.startsWith(';')) continue;
    if (/^[=\-—]{3,}$/.test(line)) continue; // 装饰性分隔线

    /* ---------------------------------------------------------- 台词 / 旁白 */
    if (!line.startsWith('@')) {
      pendingChoice = null;
      const d = matchDialogue(line);
      if (d) {
        if (NARRATOR_ALIAS.has(d.speaker)) {
          push({ op: 'narration', text: d.text, line: lineNo, source: line });
        } else {
          used.speakers.add(d.speaker);
          push({ op: 'say', speaker: d.speaker, emotion: d.emotion, text: d.text, line: lineNo, source: line });
        }
      } else {
        push({ op: 'narration', text: line, line: lineNo, source: line });
      }
      continue;
    }

    /* --------------------------------------------------------------- 指令行 */
    const m = /^@([A-Za-z_\u4e00-\u9fa5][\w\u4e00-\u9fa5-]*)\s*([\s\S]*)$/.exec(line);
    if (!m) {
      warn(warnings, lineNo, line, '无法识别的指令写法（@ 后面应为指令名）');
      continue;
    }
    const nameRaw = m[1];
    const rest = m[2] || '';
    const op = DIRECTIVE_ALIAS[nameRaw.toLowerCase()] || DIRECTIVE_ALIAS[nameRaw];
    if (!op) {
      warn(warnings, lineNo, line, `未知指令 @${nameRaw}（已忽略，请查阅《叙事脚本格式规范》）`);
      continue;
    }

    const args = new Args(rest);
    stats.commands++;
    // 除 @option 外，任何指令都结束上一个选项块
    if (op !== 'option') pendingChoice = null;

    switch (op) {
      /* ------------------------------------------------------- 元信息 */
      case 'meta': {
        let key = null;
        let value = '';
        const kv = /^([^\s:：]{1,16})\s*[:：]\s*([\s\S]*)$/.exec(rest.trim());
        if (kv) {
          key = kv[1];
          value = kv[2];
        } else {
          key = nameRaw;
          value = rest;
        }
        if (nameRaw.toLowerCase() === 'meta' && !kv) {
          warn(warnings, lineNo, line, '@meta 应写成 "@meta 键: 值"（例如 @meta title: 序章）');
        }
        const norm = META_KEY_ALIAS[key] || META_KEY_ALIAS[key.toLowerCase()] || key;
        value = value.trim().replace(/^["'“「『]/, '').replace(/["'”」』]$/, '');
        if (value) meta[norm] = value;
        break;
      }

      /* ------------------------------------------------------- 状态栏 */
      // @status 时间：艾尔德兰历 312 年 4 月 8 日 07:30
      // 一条一个栏目。演到这里就把右上角面板刷成这一栏的值；
      // 写在剧本最前面 = 开局就有状态栏，不用等模型第一次回复。
      case 'status': {
        const sv = /^([^:：]{1,24})\s*[:：]\s*([\s\S]*)$/.exec(rest.trim());
        if (!sv) {
          warn(warnings, lineNo, line, '@status 应写成 "@status 栏目名：值"（例如 @status 时间：次日 07:30）');
          break;
        }
        const label = sv[1].trim();
        const value = sv[2].trim();
        if (!label) break;
        push({
          op: 'status',
          label,
          value,
          line: lineNo,
          source: line,
        });
        break;
      }

      /* --------------------------------------------------------- 背景 */
      case 'bg': {
        let name = args.nameFree(['with', 'as', 'at', 'to']);
        const t0 = args.token(0);
        if (!name && t0) name = t0.value;
        const effect = readEffect(args, 'fade');
        if (name) used.backgrounds.add(name);
        push({
          op: 'bg',
          name: name && !['none', '无', 'off', 'clear', '黑', 'black'].includes(String(name).toLowerCase()) ? name : (name ? '__black__' : null),
          raw: name || null,
          effect,
          line: lineNo,
          source: line,
        });
        break;
      }

      /* --------------------------------------------------------- 演出 CG */
      /* `@cg <路径或文件名>` 全屏显示一张 CG（在立绘之上、黑屏之下）。
         `@cg clear` 收起。路径可以直接是插件生成的图片，也可以是 assets 里的图。
         注意：不把「显示 CG 之前要先 @hide 立绘」写进引擎 ——
         那是演出习惯，交给提示词和模型判断（引擎照做即可）。 */
      case 'cg': {
        let name = args.nameFree(['with']);
        const t0 = args.token(0);
        if (!name && t0) name = t0.value;
        const effect = readEffect(args, 'fade');
        const raw = String(name || '').trim();
        const isClear = !!raw && ['clear', 'none', 'off', '无', '收起', '清除'].includes(raw.toLowerCase());
        if (!isClear && raw) used.cgs.add(raw);
        push({
          op: 'cg',
          name: isClear ? null : (raw || null),
          raw: raw || null,
          effect,
          line: lineNo,
          source: line,
        });
        break;
      }

      /* --------------------------------------------------------- 立绘 */
      case 'show': {
        const sprite = args.nameFree(['at', 'with', 'as', 'pos', 'position']);
        const posRaw = (args.after('at') || args.get('pos', 'position') || 'center').toString();
        const posKey = posRaw.toLowerCase();
        const pos = POSITION_ALIAS[posKey] || POSITION_ALIAS[posRaw];
        if (!pos) warn(warnings, lineNo, line, `未知的立绘位置 "${posRaw}"，已按 center 处理`);
        if (args.has('emotion', 'emo', 'expression', '表情', 'mood')) {
          warn(warnings, lineNo, line, '@show 不再接受 emotion: 参数——角色与状态请直接写进立绘名（例如 岚_微笑）');
        }
        // 立绘默认「无缝硬切」：不写 with 就没有任何过渡动画
        const effect = readEffect(args, 'none');
        const scaleRaw = args.get('scale', 'size', '缩放');
        const scale = scaleRaw !== undefined ? Number(scaleRaw) : 1;
        const flip = args.flag('flip') || args.flag('mirror') || args.flag('镜像') || String(args.get('facing', '朝向') || '').toLowerCase().startsWith('l');
        if (!sprite) {
          warn(warnings, lineNo, line, '@show 缺少立绘名，已忽略（写成 @show 岚_微笑 at left 这样）');
          break;
        }
        used.sprites.add(sprite);
        push({
          op: 'show',
          sprite,
          pos: pos || 'center',
          effect,
          scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
          flip: !!flip,
          dim: args.flag('dim') || args.flag('暗'),
          line: lineNo,
          source: line,
        });
        break;
      }

      case 'hide': {
        const raw = args.nameFree(['with']);
        const effect = readEffect(args, 'none');
        const key = raw ? String(raw).toLowerCase() : '';
        if (!raw || ['all', '*', '全部', '所有人'].includes(key) || args.flag('all')) {
          push({ op: 'hide', all: true, effect, line: lineNo, source: line });
          break;
        }
        const pos = POSITION_ALIAS[key] || POSITION_ALIAS[raw];
        if (pos) push({ op: 'hide', pos, effect, line: lineNo, source: line });
        else {
          used.sprites.add(raw);
          push({ op: 'hide', sprite: raw, effect, line: lineNo, source: line });
        }
        break;
      }

      case 'move': {
        const from = args.nameFree(['to', 'with', 'at']);
        const toRaw = (args.after('to') || args.after('at') || args.get('to', 'pos', 'position') || '').toString();
        const pos = POSITION_ALIAS[toRaw.toLowerCase()] || POSITION_ALIAS[toRaw] || null;
        if (!from) {
          warn(warnings, lineNo, line, '@move 缺少立绘名或起始位置，已忽略');
          break;
        }
        if (!pos) {
          warn(warnings, lineNo, line, `@move 的目标位置 "${toRaw}" 无法识别，已忽略`);
          break;
        }
        const fromPos = POSITION_ALIAS[String(from).toLowerCase()] || POSITION_ALIAS[from];
        if (fromPos) push({ op: 'move', fromPos, pos, effect: readEffect(args, 'none'), line: lineNo, source: line });
        else {
          used.sprites.add(from);
          push({ op: 'move', sprite: from, pos, effect: readEffect(args, 'none'), line: lineNo, source: line });
        }
        break;
      }

      case 'clear': {
        push({ op: 'clear', effect: readEffect(args, 'none'), line: lineNo, source: line });
        break;
      }

      case 'focus': {
        const raw = args.nameFree();
        const key = raw ? String(raw).toLowerCase() : '';
        if (!raw || ['none', 'off', '无', '全部', 'all'].includes(key)) {
          push({ op: 'focus', target: null, line: lineNo, source: line });
          break;
        }
        const pos = POSITION_ALIAS[key] || POSITION_ALIAS[raw];
        if (pos) push({ op: 'focus', pos, line: lineNo, source: line });
        else {
          used.sprites.add(raw);
          push({ op: 'focus', sprite: raw, line: lineNo, source: line });
        }
        break;
      }

      /* --------------------------------------------------------- 特效 */
      case 'shake': {
        const t0 = args.token(0);
        let intensity = 9;
        let duration = 600;
        if (t0) {
          const key = t0.key || t0.value.toLowerCase();
          if (key in SHAKE_PRESETS) {
            intensity = SHAKE_PRESETS[key];
            if (t0.key && t0.value) duration = parseDuration(t0.value, 600);
          } else if (!t0.key && /^\d+(\.\d+)?$/.test(t0.value)) {
            intensity = Number(t0.value);
            const second = args.pos(1);
            if (second && /^\d+(ms|s|秒)?$/.test(second)) duration = parseDuration(second, 600);
          } else if (/^\d+(\.\d+)?[:：]\d+$/.test(t0.value)) {
            const [a, b] = t0.value.split(/[:：]/);
            intensity = Number(a);
            duration = parseDuration(b, 600);
          }
        }
        if (args.has('intensity', 'power', 'force', '强度')) intensity = Number(args.get('intensity', 'power', 'force', '强度')) || intensity;
        if (args.has('duration', 'dur', 'time', '时长')) duration = parseDuration(args.get('duration', 'dur', 'time', '时长'), 600);
        intensity = Math.max(0, Math.min(60, intensity));
        push({ op: 'shake', intensity, duration, axis: String(args.get('axis', '方向') || 'both').toLowerCase(), line: lineNo, source: line });
        break;
      }

      case 'flash': {
        let colorRaw = args.get('color', '颜色');
        let duration = null;
        const t0 = args.token(0);
        if (t0) {
          if (t0.key && t0.key in FLASH_COLORS) {
            colorRaw = colorRaw || t0.key;
            if (t0.value) duration = parseDuration(t0.value);
          } else if (!t0.key) {
            const key = t0.value.toLowerCase();
            if (key in FLASH_COLORS) colorRaw = colorRaw || t0.value;
            else if (/^#?[0-9a-fA-F]{3,8}$/.test(t0.value)) colorRaw = colorRaw || t0.value;
            else if (/^\d+(ms|s|秒)?$/.test(t0.value)) duration = parseDuration(t0.value);
          }
        }
        if (!colorRaw) colorRaw = 'white';
        const ckey = String(colorRaw).toLowerCase();
        const color = FLASH_COLORS[ckey] || FLASH_COLORS[colorRaw] ||
          (/^#?[0-9a-fA-F]{3,8}$/.test(colorRaw) ? (colorRaw.startsWith('#') ? colorRaw : '#' + colorRaw) : '#ffffff');
        if (duration == null) duration = parseDuration(args.get('duration', 'dur', 'time', '时长'), 220);
        let intensity = args.has('intensity', 'power', '强度') ? Number(args.get('intensity', 'power', '强度')) : 0.92;
        if (!Number.isFinite(intensity)) intensity = 0.92;
        push({ op: 'flash', color, duration, intensity: Math.max(0, Math.min(1, intensity)), line: lineNo, source: line });
        break;
      }

      case 'blackout': {
        let mode = 'in';
        let duration = null;
        const t0 = args.token(0);
        if (t0) {
          const key = t0.key || t0.value.toLowerCase();
          if (key in BLACKOUT_MODE) {
            mode = BLACKOUT_MODE[key];
            if (t0.key && t0.value) duration = parseDuration(t0.value);
          } else if (/^\d+(ms|s|秒)?$/.test(t0.value)) {
            duration = parseDuration(t0.value);
          }
        }
        if (duration == null) duration = parseDuration(args.get('duration', 'dur', 'time', '时长') || (t0 && t0.key ? null : args.pos(1)), 700);
        push({ op: 'blackout', mode, duration, line: lineNo, source: line });
        break;
      }

      case 'wait': {
        const raw = args.firstFree() || args.get('duration', 'dur', 'time', '时长');
        push({ op: 'wait', duration: parseDuration(raw, 600), line: lineNo, source: line });
        break;
      }

      case 'click': {
        push({ op: 'click', hint: args.raw, line: lineNo, source: line });
        break;
      }

      case 'letterbox': {
        const v = (args.firstFree() || 'on').toLowerCase();
        push({ op: 'letterbox', on: !['off', 'false', '0', 'no', '关', '关闭'].includes(v), line: lineNo, source: line });
        break;
      }

      /* --------------------------------------------------------- 文本 */
      case 'say': {
        const speaker = args.pos(0);
        let body = rest.trim();
        if (speaker && body.startsWith(speaker)) body = body.slice(speaker.length).trim();
        body = body.replace(/^[:：]\s*/, '').replace(/^["'“「『]/, '').replace(/["'”」』]$/, '');
        if (!speaker) {
          warn(warnings, lineNo, line, '@say 缺少说话人，已按旁白处理');
          push({ op: 'narration', text: body, line: lineNo, source: line });
          break;
        }
        const emo = /[（(]([^）)]{1,10})[）)]\s*$/.exec(speaker);
        const name = emo ? speaker.replace(emo[0], '') : speaker;
        used.speakers.add(name);
        push({ op: 'say', speaker: name, emotion: emo ? emo[1] : null, text: body, line: lineNo, source: line });
        break;
      }

      case 'narration': {
        push({ op: 'narration', text: rest.trim().replace(/^[:：]\s*/, ''), line: lineNo, source: line });
        break;
      }

      case 'text': {
        const instant = args.flag('instant') || args.flag('瞬间');
        const raw = args.get('speed', '打字速度', 'textspeed') || args.firstFree();
        push({ op: 'text', speed: instant ? 0 : parseDuration(raw, 26), line: lineNo, source: line });
        break;
      }

      case 'textbox': {
        const v = (args.firstFree() || 'on').toLowerCase();
        push({ op: 'textbox', visible: !['off', 'false', '0', 'no', 'hide', 'hidden', '关', '关闭', '隐藏'].includes(v), line: lineNo, source: line });
        break;
      }

      /* --------------------------------------------------------- 流程 */
      case 'label': {
        const name = args.pos(0) || args.get('name', 'id');
        if (!name) {
          warn(warnings, lineNo, line, '@label 缺少标签名，已忽略');
          break;
        }
        push({ op: 'label', name, line: lineNo, source: line });
        break;
      }

      case 'jump': {
        const target = args.pos(0) || args.get('to', 'target', 'label');
        if (!target) {
          warn(warnings, lineNo, line, '@jump 缺少目标标签，已忽略');
          break;
        }
        push({ op: 'jump', target, line: lineNo, source: line });
        break;
      }

      case 'choice': {
        let prompt = rest.trim();
        prompt = prompt.replace(/^prompt\s*[:：]\s*/i, '');
        prompt = prompt.replace(/^["'“「『]/, '').replace(/["'”」』]$/, '');
        const timeout = args.has('timeout', '超时') ? parseDuration(args.get('timeout', '超时'), 0) : 0;
        pendingChoice = push({ op: 'choice', prompt, options: [], timeout, line: lineNo, source: line });
        break;
      }

      case 'option': {
        if (!pendingChoice) {
          warn(warnings, lineNo, line, '@option 必须紧跟在 @choice 之后，已忽略');
          break;
        }
        // 形如：  选项文字 -> 目标标签  [hint:"…"] [set:变量=值]
        const arrow = /^(.*?)\s*(?:->|→|=>|＞)\s*([^\s:：]+)\s*([\s\S]*)$/.exec(rest.trim());
        if (!arrow) {
          warn(warnings, lineNo, line, '@option 缺少 "-> 目标标签"，已忽略');
          break;
        }
        const optArgs = new Args(arrow[3] || '');
        const text2 = arrow[1].trim().replace(/^[-*·]\s*/, '').replace(/^["'“「『]/, '').replace(/["'”」』]$/, '');
        if (!text2) warn(warnings, lineNo, line, '@option 的选项文字为空');
        const option = { text: text2, target: arrow[2].trim() };
        const setRaw = optArgs.get('set');
        if (setRaw) {
          const sm = /^([^=\s]+)\s*=\s*(.*)$/.exec(setRaw);
          if (sm) option.set = { name: sm[1], value: sm[2] };
        }
        const hint = optArgs.get('hint', '提示', 'desc');
        if (hint) option.hint = hint;
        stats.byOp.option = (stats.byOp.option || 0) + 1;
        pendingChoice.options.push(option);
        break;
      }

      case 'input': {
        let prompt = args.get('prompt', '提示', 'text');
        if (prompt === undefined || prompt === '') {
          const stripped = rest.replace(
            /\b(prompt|var|as|placeholder|ph|fallback|then|jump|goto|hint|rows|label|id|actor|for|提示|变量)\s*[:：]\s*("[^"]*"|“[^”]*”|「[^」]*」|\S+)/gi,
            ''
          );
          prompt = stripped.trim().replace(/^["'“「『]/, '').replace(/["'”」』]$/, '');
        }
        push({
          op: 'input',
          prompt: prompt || '你打算怎么做？',
          varName: args.get('var', 'as', 'name', 'id', '变量') || 'action',
          placeholder: args.get('placeholder', 'ph', 'hint', '提示词') || '用一两句话写下你此刻的行动……',
          fallback: args.get('fallback', 'then', 'jump', 'goto') || null,
          label: args.get('label') || null,
          actor: args.get('actor', 'for', '角色') || null,
          line: lineNo,
          source: line,
        });
        break;
      }

      case 'set': {
        let name = args.pos(0);
        let value = args.pos(1);
        if (value === '=' || value === '＝') value = args.pos(2);
        if (args.has('name', 'var') && args.has('value')) {
          name = args.get('name', 'var');
          value = args.get('value');
        }
        if (value === undefined) {
          const eq = /^(.+?)\s*=\s*([\s\S]*)$/.exec(rest.trim());
          if (eq) {
            name = eq[1].trim();
            value = eq[2].trim();
          }
        }
        if (!name) {
          warn(warnings, lineNo, line, '@set 缺少变量名，已忽略');
          break;
        }
        push({ op: 'set', name, value: value === undefined ? '' : value, line: lineNo, source: line });
        break;
      }

      case 'if': {
        const expr = parseCondition(rest.trim());
        if (!expr) warn(warnings, lineNo, line, '@if 条件无法解析，将始终按「不成立」处理');
        const ins = push({ op: 'if', expr, elseTarget: null, endTarget: null, line: lineNo, source: line });
        conditionalStack.push(ins);
        break;
      }

      case 'else': {
        const open = conditionalStack[conditionalStack.length - 1];
        if (!open) {
          warn(warnings, lineNo, line, '@else 没有对应的 @if，已忽略');
          break;
        }
        if (open.elseTarget !== null) warn(warnings, lineNo, line, '同一个 @if 里出现了多个 @else');
        const ins = push({ op: 'else', ifIndex: open.index, endTarget: null, line: lineNo, source: line });
        open.elseTarget = ins.index;
        break;
      }

      case 'endif': {
        const open = conditionalStack.pop();
        if (!open) {
          warn(warnings, lineNo, line, '@endif 没有对应的 @if，已忽略');
          break;
        }
        const endIndex = instructions.length;
        open.endTarget = endIndex;
        if (open.elseTarget !== null && instructions[open.elseTarget]) instructions[open.elseTarget].endTarget = endIndex;
        stats.byOp.endif = (stats.byOp.endif || 0) + 1;
        break;
      }

      case 'end': {
        let body = args.get('text', 'title') || args.firstFree() || '';
        body = String(body).replace(/^["'“「『]/, '').replace(/["'”」』]$/, '');
        push({ op: 'end', text: body, line: lineNo, source: line });
        break;
      }

      /* --------------------------------------------------- 音频（预留） */
      case 'bgm': {
        const name = args.firstFree(['with', 'fade']);
        const stop = !name || ['stop', 'off', 'none', '停止', '无'].includes(String(name).toLowerCase());
        const e = readEffect(args, 'fade', false);
        if (!stop) used.bgm.add(name);
        push({ op: 'bgm', name: stop ? null : name, fade: e ? e.duration : 800, line: lineNo, source: line });
        break;
      }

      case 'se': {
        const name = args.firstFree();
        if (name) used.se.add(name);
        push({ op: 'se', name: name || null, line: lineNo, source: line });
        break;
      }

      case 'note': {
        push({ op: 'note', text: rest.trim(), line: lineNo, source: line });
        break;
      }

      default:
        warn(warnings, lineNo, line, `指令 @${nameRaw} 尚未实现`);
    }
  }

  /* ------------------------------------------------------------- 后处理 */
  while (conditionalStack.length) {
    const open = conditionalStack.pop();
    warn(warnings, open.line, open.source, '@if 没有对应的 @endif（已自动闭合到脚本结尾）');
    open.endTarget = instructions.length;
    if (open.elseTarget !== null && instructions[open.elseTarget]) instructions[open.elseTarget].endTarget = instructions.length;
  }

  /* 黑幕收支要平 —— 但**结尾淡出到黑是正当的收场**，不算错。
     @blackout in 不会自己回来：忘写 out/clear 的话黑幕一直盖着，
     而故事还在正常往前走 —— 玩家什么都看不见，看起来就像卡死了。
     （真实踩过：006 开局黑屏之后一直黑着。）

     判据分两步，缺一不可：
       1. 这一层黑幕**从头到尾没被收掉**（后面没有对应的 out/clear）；
       2. 收掉之前还有**要玩家交互**的指令（旁白/台词/输入）。
     所以「@blackout in → 旁白 → @blackout out」不报（在黑幕上念一段再亮回来，正当），
     「@blackout in → @wait → @end」也不报（黑屏收尾，正当），
     只有「黑了就再也没亮过、还继续演」才报。 */
  const INTERACTIVE = new Set(['say', 'narration', 'input', 'choice', 'click', 'cg']);
  const open = [];
  const unmatched = [];
  instructions.forEach((ins, i) => {
    if (ins.op === 'blackout') {
      if (ins.mode === 'in') open.push(i);
      else if ((ins.mode === 'out' || ins.mode === 'clear') && open.length) open.pop();
    } else if (ins.op === 'end') {
      open.length = 0;
    }
  });
  unmatched.push(...open);
  for (const start of unmatched) {
    for (let i = start + 1; i < instructions.length; i++) {
      const ins = instructions[i];
      if (ins.op === 'end') break; // 收场了，黑着也无所谓
      if (INTERACTIVE.has(ins.op)) {
        const src = instructions[start];
        warn(warnings, src.line, src.source,
          '@blackout in 之后没有再写 @blackout out（或 clear）—— 画面会一直黑着，观众什么都看不见，还以为是卡死了。补一行 @blackout out:800 收掉它');
        break;
      }
    }
  }

  if (pendingChoice && !pendingChoice.options.length) {
    warn(warnings, pendingChoice.line, pendingChoice.source, '@choice 没有任何 @option 分支，播放时会卡住');
  }

  const labels = new Map();
  for (const ins of instructions) {
    if (ins.op !== 'label') continue;
    if (labels.has(ins.name)) warn(warnings, ins.line, ins.source, `标签「${ins.name}」重复定义，后面的会覆盖前面的`);
    labels.set(ins.name, ins.index);
  }

  const checkTarget = (target, ins, what) => {
    if (target && !labels.has(target)) warn(warnings, ins.line, ins.source, `${what}「${target}」不存在`);
  };
  for (const ins of instructions) {
    if (ins.op === 'jump') checkTarget(ins.target, ins, '跳转目标');
    if (ins.op === 'choice') for (const o of ins.options) checkTarget(o.target, ins, '选项目标');
    if (ins.op === 'input' && ins.fallback) checkTarget(ins.fallback, ins, 'input 的 fallback 目标');
  }

  if (meta.start && !labels.has(meta.start)) {
    warn(warnings, 0, '', `@meta start: ${meta.start} 指向的标签不存在，将从头播放`);
  }
  if (!instructions.length) warn(warnings, 0, '', '脚本是空的（没有任何可播放的内容）');

  /**
   * 开头的连续 @status = 这个剧本的「初始状态栏」。
   *
   * 为什么要在解析阶段就挑出来：剧本可以被 `@meta start: <标签>` 指到中间开始演，
   * 那样开头这几行就永远执行不到 —— 但它表达的是「开局状态」，跟从哪儿开始演无关。
   * 所以播放器会无条件先把它应用上，再看要不要从头演。
   * 写在剧情中段的 @status 不属于这里，它们由运行时按顺序执行。
   */
  const initialStatus = [];
  for (const ins of instructions) {
    if (ins.op === 'note') continue;
    if (ins.op === 'status') {
      initialStatus.push({ label: ins.label, value: ins.value });
      continue;
    }
    break;
  }

  return {
    meta,
    instructions,
    labels,
    warnings,
    stats,
    initialStatus,
    used: {
      backgrounds: [...used.backgrounds],
    cgs: [...used.cgs],
      sprites: [...used.sprites],
      speakers: [...used.speakers],
      bgm: [...used.bgm],
      se: [...used.se],
    },
  };
}

/** 判断一行是不是「角色：台词」 */
function matchDialogue(line) {
  const withEmotion = /^([^\s:：]{1,16})\s*[（(]([^）)]{1,10})[）)]\s*[：:]\s*([\s\S]*)$/.exec(line);
  if (withEmotion) {
    const sp = withEmotion[1];
    if (SPEAKER_RE.test(sp) && !SPEAKER_BAN.has(sp.toLowerCase())) {
      return { speaker: sp, emotion: withEmotion[2], text: withEmotion[3] };
    }
  }
  const plain = /^([^\s:：]{1,16})\s*[：:]\s*([\s\S]*)$/.exec(line);
  if (plain) {
    const sp = plain[1];
    if (SPEAKER_RE.test(sp) && !SPEAKER_BAN.has(sp.toLowerCase())) {
      return { speaker: sp, emotion: null, text: plain[2] };
    }
  }
  return null;
}

/** 解析 @if 的条件表达式： name / name == value / name > 3 ... */
export function parseCondition(str) {
  const s = String(str || '').trim();
  if (!s) return null;
  const m = /^(.+?)\s*(==|!=|>=|<=|>|<)\s*(.+)$/.exec(s);
  if (m) {
    let value = m[3].trim().replace(/^["'“「『]/, '').replace(/["'”」』]$/, '');
    const num = Number(value);
    if (value !== '' && !Number.isNaN(num)) value = num;
    return { name: m[1].trim(), op: m[2], value };
  }
  return { name: s, op: 'truthy', value: true };
}

/** 条件求值 */
export function evalCondition(expr, vars) {
  if (!expr) return false;
  const left = vars[expr.name];
  switch (expr.op) {
    case 'truthy': {
      if (left === undefined || left === null) return false;
      if (typeof left === 'boolean') return left;
      if (typeof left === 'number') return left !== 0;
      const s = String(left);
      return s !== '' && s !== 'false' && s !== '0';
    }
    case '==': return String(left ?? '') === String(expr.value);
    case '!=': return String(left ?? '') !== String(expr.value);
    default: {
      const a = Number(left);
      const b = Number(expr.value);
      if (Number.isNaN(a) || Number.isNaN(b)) {
        const cmp = String(left ?? '').localeCompare(String(expr.value), 'zh-Hans-CN');
        if (expr.op === '>') return cmp > 0;
        if (expr.op === '<') return cmp < 0;
        if (expr.op === '>=') return cmp >= 0;
        if (expr.op === '<=') return cmp <= 0;
        return false;
      }
      if (expr.op === '>') return a > b;
      if (expr.op === '<') return a < b;
      if (expr.op === '>=') return a >= b;
      if (expr.op === '<=') return a <= b;
      return false;
    }
  }
}

/** 找播放起点（@meta start 指定的标签，否则从头） */
export function resolveStart(program) {
  const label = program.meta.start || null;
  if (label && program.labels.has(label)) return program.labels.get(label);
  return 0;
}

/** 一句话摘要 */
export function summarizeProgram(program) {
  const s = program.stats;
  return `${s.instructions} 条指令 · ${s.dialogues} 句台词 · ${program.warnings.length} 条警告`;
}
