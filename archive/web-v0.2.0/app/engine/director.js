/**
 * 首言 · 「导演」接口：把上下文交给 LLM，再把它写回来的东西拆开
 * ------------------------------------------------------------
 * 一次往返长这样：
 *
 *   玩家写下自己角色的行动
 *        ↓
 *   本地组装请求：前文（自然文本 + 演出文本）+ 玩家输入 + 世界书抓取结果 + 扫描到的角色
 *        ↓
 *   LLM（导演）返回三段：
 *        <自然文本>  给读者读的小说正文，进「剧情梗概」        </自然文本>
 *        <剧本文本>  可被叙事引擎识别的 VNScript 演出文本      </剧本文本>
 *        <状态栏>    世界绑定的状态栏目，每轮都必须完整输出   </状态栏>
 *        ↓
 *   本地：第一段进剧情摘要，第二段交给解析器演出，第三段刷新右上角状态栏
 *
 * 本文件里的解析与组装都是纯函数，不碰 DOM、不碰网络 —— 可以在 Node 里直接测。
 */

import { renderTemplate, DEFAULT_OUTPUT_FORMAT, DEFAULT_BEHAVIOR_PROMPT } from './prompts.js';
import { splitStatusBlock } from './status.js';

/* ------------------------------------------------------------ 输出格式约定 */

/** 三段文本的标签名（中英文都认，容错） */
export const TAG_ALIASES = {
  narration: ['自然文本', '剧情文本', '叙事文本', '梗概', 'narration', 'story', 'novel'],
  script: ['剧本文本', '演出文本', '脚本', '剧本', 'script', 'vns', 'vnscript'],
  status: ['状态栏', '状态', '面板', 'status', 'statusbar'],
};

const TAG_RE = (names) => new RegExp(`<\\s*(?:${names.join('|')})\\s*>([\\s\\S]*?)<\\s*/\\s*(?:${names.join('|')})\\s*>`, 'i');
const OPEN_RE = (names) => new RegExp(`<\\s*(?:${names.join('|')})\\s*>`, 'i');
const ANY_TAG_RE = /<\s*\/?\s*(?:自然文本|剧情文本|叙事文本|梗概|剧本文本|演出文本|脚本|剧本|状态栏|状态|面板|narration|story|novel|script|vns|vnscript|status|statusbar)\s*>/gi;

/** 去掉 AI 习惯性包上的 markdown 代码围栏 */
function stripFence(text) {
  const t = String(text || '').trim();
  const m = /^```[a-zA-Z]*\s*\n([\s\S]*?)\n?```$/.exec(t);
  return m ? m[1] : t;
}

/** 这段文字像不像一份演出脚本 */
function looksLikeScript(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return false;
  const scripty = lines.filter((l) => l.startsWith('@') || /^[^\s:：]{1,16}\s*[：:]/.test(l)).length;
  return scripty / lines.length >= 0.4;
}

/**
 * 拆开导演的回复。
 *
 * 模型不总是守规矩，这里按「从最可靠到最兜底」的顺序试：
 *   1. 闭合的标签
 *   2. 标签开了没闭合（多半是被 max_tokens 截断）→ 取其后全部
 *   3. markdown 代码块里最像脚本的那一段
 *   4. 去掉自然文本之后，剩下的文字看起来像脚本 → 就用它
 *
 * @returns {{narration:string, script:string, status:string, raw:string, warnings:string[], truncated:boolean}}
 */
export function parseDirectorReply(raw) {
  const full = String(raw == null ? '' : raw);
  const warnings = [];

  /* --- 0. 先把状态栏整段摘出去，剩下的才按「小说 + 剧本」处理 --- */
  const split = splitStatusBlock(full);
  const status = split.status;
  let text = split.rest;

  let narration = '';
  let script = '';

  /* --- 1. 闭合的标签 --- */
  const nClosed = TAG_RE(TAG_ALIASES.narration).exec(text);
  const sClosed = TAG_RE(TAG_ALIASES.script).exec(text);
  if (nClosed) narration = nClosed[1].trim();
  if (sClosed) script = sClosed[1].trim();

  /* --- 2. 标签开了却没闭合（截断） --- */
  if (!script) {
    const sOpen = OPEN_RE(TAG_ALIASES.script).exec(text);
    if (sOpen) {
      script = text.slice(sOpen.index + sOpen[0].length).replace(ANY_TAG_RE, '').trim();
      warnings.push('剧本标签没有闭合 —— 回复很可能被输出上限截断了，已取其后全部内容');
    }
  }
  if (!narration) {
    const nOpen = OPEN_RE(TAG_ALIASES.narration).exec(text);
    if (nOpen) {
      const tail = text.slice(nOpen.index + nOpen[0].length).split(OPEN_RE(TAG_ALIASES.script))[0];
      narration = tail.replace(ANY_TAG_RE, '').trim();
      if (narration) warnings.push('剧情标签没有闭合，已取到剧本开始为止');
    }
  }

  /* --- 3. 代码块 --- */
  if (!script) {
    const fences = [...text.matchAll(/```[a-zA-Z]*\s*\n([\s\S]*?)\n?```/g)].map((m) => m[1].trim());
    const pick = fences.find(looksLikeScript) || fences[fences.length - 1];
    if (pick && looksLikeScript(pick)) {
      script = pick;
      warnings.push('回复里没有找到 <剧本文本> 标签，已从代码块里取出脚本');
    }
  }

  /* --- 4. 去掉自然文本后剩下的部分 --- */
  if (!script) {
    let rest = text;
    if (nClosed) rest = rest.replace(nClosed[0], '');
    else if (narration) rest = rest.replace(narration, '');
    rest = rest.replace(/```[a-zA-Z]*\s*\n[\s\S]*?\n?```/g, '').replace(ANY_TAG_RE, '').trim();

    // 前面几行可能还是散文，真正的脚本从第一行「像指令或台词」的地方开始
    const lines = rest.split(/\r?\n/);
    const firstScriptLine = lines.findIndex((l) => {
      const t = l.trim();
      return t.startsWith('@') || /^[^\s:：]{1,16}\s*[：:]/.test(t);
    });
    if (firstScriptLine > 0) {
      const tail = lines.slice(firstScriptLine).join('\n').trim();
      if (looksLikeScript(tail)) {
        if (!narration) narration = lines.slice(0, firstScriptLine).join('\n').trim();
        rest = tail;
      }
    }
    if (looksLikeScript(rest)) {
      script = rest;
      warnings.push('没有找到剧本标签，但剩余文字看起来是脚本，已直接用上');
    }
  }

  /* --- 自然文本的兜底 --- */
  if (!narration && script) {
    let rest = text.replace(script, '').replace(/```[a-zA-Z]*\s*\n[\s\S]*?\n?```/g, '').replace(ANY_TAG_RE, '').trim();
    if (rest) {
      narration = rest;
      warnings.push('回复里没有找到 <自然文本> 标签，已把其余文字当作剧情梗概');
    }
  }

  if (!script) warnings.push('没有解析出剧本文本 —— 这一段没法演出');

  /* --- 状态栏兜底：标签开了没闭合（截断），取其后全部 --- */
  let statusText = status;
  if (!statusText) {
    const sOpen = OPEN_RE(TAG_ALIASES.status).exec(full);
    if (sOpen) {
      statusText = full.slice(sOpen.index + sOpen[0].length).replace(ANY_TAG_RE, '').trim();
      if (statusText) warnings.push('状态栏标签没有闭合，已取其后全部内容');
    }
  }

  const truncated = /截断|没有闭合/.test(warnings.join(''));
  return {
    narration: stripFence(narration),
    script: stripFence(script),
    status: statusText.trim(),
    raw: full,
    warnings,
    truncated,
  };
}

/** 给列表 / 按钮用的短梗概 */
export function shortenNarration(text, max = 96) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : s.slice(0, max - 1) + '…';
}

/* ------------------------------------------------------------ 提示词骨架 */

/**
 * 下面两块只是**默认值**，界面上可以逐字改掉。
 * 真正的来源是引擎的 prompts.js；这里保留导出是为了兼容与测试。
 */
export const OUTPUT_FORMAT_BLOCK = DEFAULT_OUTPUT_FORMAT;

export const BEHAVIOR_BLOCK = DEFAULT_BEHAVIOR_PROMPT;

/* ------------------------------------------------------------ 上下文组装 */

/**
 * 组装发给导演的消息数组（OpenAI / DeepSeek 兼容格式）。
 *
 * 发给模型的东西 = 五块固定提示词 + 上下文模板渲染结果 + 对话历史 + 玩家这一轮的输入。
 * 五块提示词与模板全部来自配置，界面上可看可改。
 *
 * @returns {{messages:Array, systemText:string, stats:object}}
 */
export function buildDirectorMessages({
  prompts = {},
  templateVars = {},
  history = [],
  historyLimit = 6,
  playerInput = '',
  contextLimit = 0,
  outputReserve = 0,
} = {}) {
  const p = prompts || {};
  // 顺序固定：① 身份 ② 行为约束 ③ 输出格式 ④ 状态栏 ⑤ 格式速查 ⑥ 舞台调度（放最后，离上下文最近）
  const parts = [p.system, p.behavior, p.outputFormat, p.statusBar, p.cheatsheet, p.stage]
    .map((s) => String(s || '').trim())
    .filter(Boolean);

  const contextBlock = renderTemplate(p.contextTemplate || '', templateVars);
  if (contextBlock) parts.push(contextBlock);

  const head = parts.join('\n\n');
  const rounds = Array.isArray(history) ? history : [];

  const assemble = (keep) => {
    const messages = [{ role: 'system', content: head }];
    const recent = keep > 0 ? rounds.slice(-keep) : [];
    const olderCount = rounds.length - recent.length;
    if (olderCount > 0) {
      messages.push({
        role: 'system',
        content: `【更早的剧情】已折叠为梗概（共 ${olderCount} 轮），见上文「此前剧情梗概」。`,
      });
    }
    for (const round of recent) {
      if (round.player) messages.push({ role: 'user', content: String(round.player) });
      if (round.raw || round.narration || round.script) {
        // 有原始回复就直接用它 —— 那正是模型当初说过的话
        const content = round.raw
          ? String(round.raw).trim()
          : `<自然文本>\n${round.narration || ''}\n</自然文本>\n<剧本文本>\n${round.script || ''}\n</剧本文本>`;
        messages.push({ role: 'assistant', content });
      }
    }
    messages.push({ role: 'user', content: String(playerInput || '').trim() || '（玩家没有写下具体行动，请让他继续。）' });
    return messages;
  };

  let keep = Math.max(0, Number(historyLimit) || 0);
  let messages = assemble(keep);
  const budget = Number(contextLimit) > 0 ? Number(contextLimit) - Math.max(0, Number(outputReserve) || 0) : 0;

  // 超预算就从最老的一轮开始丢，直到装得下（或历史全丢光）
  while (budget > 0 && keep > 0 && estimateRequest(messages).tokens > budget) {
    keep -= 1;
    messages = assemble(keep);
  }

  const est = estimateRequest(messages);
  return {
    messages,
    systemText: head,
    stats: {
      tokens: est.tokens,
      chars: est.chars,
      rounds: Math.min(keep, rounds.length),
      droppedRounds: Math.max(0, rounds.length - Math.min(keep, rounds.length)),
      trimmed: keep < Math.max(0, Number(historyLimit) || 0),
      contextLimit: Number(contextLimit) || 0,
      outputReserve: Math.max(0, Number(outputReserve) || 0),
      overBudget: budget > 0 && est.tokens > budget,
    },
  };
}

/** 粗估一次请求的大小，界面上给个参考 */
export function estimateRequest(messages) {
  const text = (messages || []).map((m) => m.content || '').join('\n');
  const cjk = (text.match(/[\u3400-\u9fff\u3040-\u30ff\uff00-\uffef]/g) || []).length;
  return { chars: text.length, tokens: Math.ceil(cjk + (text.length - cjk) * 0.28) };
}

export default parseDirectorReply;
