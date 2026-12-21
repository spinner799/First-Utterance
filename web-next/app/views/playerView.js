/**
 * 首言 · 播放器
 * ------------------------------------------------------------
 * 把一份剧情脚本真正演出来：全屏舞台 + 解析器 + 运行时 + 导演接口。
 *
 *   剧本 ──parseScript──▶ program ──VNRuntime──▶ VNStage（舞台）
 *                                   │
 *                                   └─ @input ──▶ 导演（LLM）──▶ 新一段剧本 ──appendScript──▶ 接着演
 *
 * 侧栏：回看 / 梗概 / 存档 / 解析；弹窗：格式速查。
 * 存档是「每个存档一条独立时间线」，每生成一段就自动写盘。
 */

import { h, clear, toast, modal, confirmDialog, promptDialog, fmtRelative } from '../core/dom.js';
import { iconEl } from '../core/icons.js';
import { btn, iconBtn, tag, chip, empty, notice as noticeCard } from '../core/kit.js';
import { api } from '../core/api.js';
import { runHook, promptNotes, roundOptions as pluginRoundOptions } from '../core/plugins.js';
import { parseScript } from '../engine/parser.js';
import { VNRuntime, RT_EVENT } from '../engine/runtime.js';
import { VNStage } from '../engine/stage.js';
import { normalizeWorld, auditScriptAgainstWorld, allowsCharacter } from '../engine/world.js';
import { buildDirectorContext, transcriptToText } from '../engine/lore.js';
import { pickAssetsByKeywords, labelAsset } from '../engine/assets.js';
import { formatStatusBarSpec, parseStatusBlock, normalizeStatusBar, mergeInitialStatus } from '../engine/status.js';
import { parseDirectorReply, buildDirectorMessages } from '../engine/director.js';
import { mergePrompts, renderTemplate } from '../engine/prompts.js';
import { createSpecView } from './specView.js';

/* ------------------------------------------------------------------ 小工具 */

const bare = (name) => String(name || '').replace(/\.[^.]+$/, '');

/** 右侧滑出的辅助面板。返回 { el, close } */
function sidePanel(root, { title, sub = '', content, wide = false, onClose }) {
  let closed = false;
  const el = h('aside', { class: ['player-panel', wide ? 'is-wide' : ''] },
    h('div', { class: 'player-panel__head' },
      h('div', { class: 'player-panel__titles' },
        h('div', { class: 'player-panel__title' }, title),
        sub ? h('div', { class: 'player-panel__sub' }, sub) : null
      ),
      iconBtn({ icon: 'close', title: '关闭', onClick: () => close() })
    ),
    h('div', { class: 'player-panel__body' }, content)
  );

  const close = () => {
    if (closed) return;
    closed = true;
    el.classList.remove('is-open');
    setTimeout(() => el.remove(), 220);
    if (onClose) onClose();
  };

  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-open'));
  return { el, close };
}

/** 报告里的一格：标题 + 任意内容 */
function block(title, ...children) {
  return h('section', { class: 'pk-block' },
    h('div', { class: 'pk-block__head' }, h('b', null, title)),
    h('div', { class: 'pk-block__body' }, children.filter(Boolean))
  );
}

/** 折叠的原文预览 */
function detail(title, text) {
  return h('details', { class: 'pk-detail' },
    h('summary', null, title),
    h('pre', { class: 'pk-pre' }, String(text == null ? '' : text))
  );
}

/* -------------------------------------------------------------- 载入数据 */

/**
 * 打开一份存档需要的一切：剧本、世界、素材、导演配置、剧情存档。
 * 任何一项失败都不该让整个播放器起不来 —— 缺哪项就在界面上说清楚。
 */
async function loadStageData(saveId, chatId) {
  const [saveRes, saves, cfg, assetsRaw] = await Promise.all([
    api.readSave(saveId),
    api.listSaves().catch(() => []),
    api.getConfig().catch(() => null),
    api.listAssets('all').catch(() => ({ sprites: [], backgrounds: [], audio: [], characters: [] })),
  ]);

  const meta = (saves || []).find((s) => s.id === saveId) || {};
  const save = {
    id: saveId,
    title: meta.title || bare(saveId),
    world: meta.world || '',
    content: saveRes.content || '',
  };

  const program = parseScript(save.content);
  const worldName = String(program.meta.world || save.world || '').trim();

  let world = null;
  let lorebook = { entries: [] };
  let worldError = '';
  if (worldName) {
    try {
      const res = await api.readWorld(worldName);
      world = normalizeWorld(res.world, res.id || worldName);
      lorebook = res.lorebook || { entries: [] };
    } catch (err) {
      worldError = err.message;
    }
  }

  /*
   * 这份存档**自己生成的立绘**要当成可用素材。
   * 原创 NPC 的图存在 saves/<存档标题>.sprites/ 里，不在素材库中 ——
   * 重新进入存档、或重放到当时那一轮时，@show 会找不到人。
   * 插件没装、或者这份存档没生成过任何东西时，这里什么也不做。
   */
  let assets = assetsRaw;
  try {
    const r = await fetch(`/api/plugin/npc-sprite/list?save=${encodeURIComponent(save.title || saveId)}`);
    if (r.ok) {
      const j = await r.json();
      const extra = (j.items || [])
        .filter((it) => it && it.name && it.url)
        .map((it) => ({ name: it.name, url: it.url, generated: true }));
      if (extra.length) assets = { ...assets, sprites: [...(assets.sprites || []), ...extra] };
    }
  } catch {
    /* 没装插件、或者接口不通：当作没有生成过东西，正常继续 */
  }

  /* 剧情存档：优先读指定的，其次读当前激活的，都没有就开一条新的 */
  let chat = null;
  if (chatId) chat = await api.readChat(saveId, chatId).catch(() => null);
  if (!chat) {
    const list = await api.listChats(saveId).catch(() => ({ activeId: null, chats: [] }));
    if (list.activeId) chat = await api.readChat(saveId, list.activeId).catch(() => null);
    if (!chat) {
      const created = await api.newChat(saveId, '');
      chat = (created && created.chat) || null;
    }
  }

  return { save, program, world, worldName, worldError, lorebook, cfg, assets, chat };
}

/* ------------------------------------------------------------------ 播放器 */

/**
 * 进入演出。
 * @param {string} saveId 存档 id（文件名）
 * @param {{chatId?:string, onExit?:Function}} [opts] chatId = 要读的那条时间线；onExit = 退出时回调
 */
export async function openPlayer(saveId, opts = {}) {
  const { chatId = null, onExit = null } = opts;

  const root = h('div', { class: 'player-root' });
  const veil = h('div', { class: 'player-veil' },
    h('div', { class: 'player-veil__card' },
      h('div', { class: 'player-veil__spin' }, h('i'), h('i'), h('i'), h('b')),
      h('div', { class: 'player-veil__en' }, 'FIRST UTTERANCE · STANDBY'),
      h('div', { class: 'player-veil__text' }, '正在布置舞台……')
    )
  );
  root.appendChild(veil);
  document.body.appendChild(root);
  document.body.classList.add('is-playing');
  requestAnimationFrame(() => root.classList.add('is-in'));

  let closed = false;
  let stage = null;
  let runtime = null;

  /* 拆台：只负责把 DOM 和监听收干净，不触发 onExit（重开时也走它） */
  const teardown = () => {
    if (closed) return;
    closed = true;
    try {
      if (runtime) runtime.abort();
    } catch {
      /* 已经停了 */
    }
    try {
      if (stage) stage.destroy();
    } catch {
      /* 忽略 */
    }
    document.removeEventListener('keydown', onKey);
    root.classList.remove('is-in');
    setTimeout(() => root.remove(), 260);
    document.body.classList.remove('is-playing');
  };

  const close = () => {
    if (closed) return;
    teardown();
    if (onExit) onExit();
  };

  /** 换一条时间线（或同一条重播）：拆台再开 */
  const reopen = (nextChatId) => {
    teardown();
    setTimeout(() => openPlayer(saveId, { chatId: nextChatId, onExit }), 220);
  };

  const bail = (title, message) => {
    clear(veil);
    veil.classList.add('is-error');
    veil.appendChild(
      h('div', { class: 'player-veil__card' },
        h('div', { class: 'player-veil__mark' }, iconEl('warning')),
        h('div', { class: 'player-veil__en' }, 'ERROR'),
        h('div', { class: 'player-veil__text' }, title),
        h('div', { class: 'player-veil__detail' }, message),
        btn({ label: '回到故事列表', icon: 'back', kind: 'primary', onClick: close })
      )
    );
  };

  /* ------------------------------------------------------------ 载入 */
  let data;
  try {
    data = await loadStageData(saveId, chatId);
  } catch (err) {
    bail('这份故事没能打开', err.message);
    return null;
  }

  const { save, program, world, worldName, worldError, lorebook, assets: assetsData } = data;
  const chapterTitle = program.meta.title || save.title || save.id || '';

  /* ---------------------------------------------------------- 导演状态 */
  const director = {
    enabled: false,
    ready: false,
    config: data.cfg,
    prompts: mergePrompts(data.cfg ? data.cfg.prompts : {}),
    chatId: data.chat ? data.chat.id : null,
    story: {
      summary: (data.chat && data.chat.summary) || '',
      rounds: data.chat && Array.isArray(data.chat.rounds) ? data.chat.rounds : [],
    },
    replayIndex: 0,
    error: data.cfg ? '' : '没能读到导演接口的配置',
    last: null, // 上一轮请求 / 回复的现场，给「解析」面板看
  };
  director.enabled = true;
  director.ready = !!data.cfg;

  /* ------------------------------------------------- 世界清单过滤（软约束） */
  const allowedCards = () => {
    const all = assetsData.characters || [];
    return all.filter((c) => allowsCharacter(world, c.name, all));
  };
  const availableNames = (kind) => {
    const res = world && world.resources;
    if (res && res.mode === 'list') return (res[kind] || []).map(bare);
    return (assetsData[kind] || []).map((f) => bare(f.name));
  };

  /**
   * 本次可用背景 —— 用当前场景文本去触发。
   * 命中的全给（按相关度排序），让模型从里面挑，而不是自己编名字。
   * 命中太少时退回完整清单，免得模型无图可用。
   */
  const backgroundOptions = (scanText) => {
    const names = availableNames('backgrounds');
    let current = null;
    try {
      current = stage && stage.snapshot ? stage.snapshot().background : null;
    } catch {
      current = null;
    }
    return pickAssetsByKeywords(names, scanText, {
      cap: 200,
      floor: 0,
      minHits: 5,
      keep: current ? [current] : [],
    });
  };

  /** 候选背景渲染成给模型看的样子：名字 ｜ 视觉标签 */
  const withLabels = (picked) => (picked || []).map((n) => labelAsset(n)).join('、');

  /** 梗概：把每轮的自然文本接起来，只留最近 1400 字 */
  const nextSummary = (prev, narration) => {
    const text = [prev, narration].filter(Boolean).join('\n');
    return text.length > 1400 ? text.slice(text.length - 1400) : text;
  };

  /* --------------------------------------------------------------- 状态栏 */

  /** 本世界绑定的栏目名（顺序就是面板上的顺序） */
  const statusLabels = () => {
    const sb = normalizeStatusBar(world && world.statusBar);
    return sb.enabled ? sb.fields.map((f) => f.label) : [];
  };
  const statusTitle = () => normalizeStatusBar(world && world.statusBar).title || '状态';
  const statusText = () =>
    stage.getStatusRows().map((r) => `${r.label}：${r.value}`).join('\n');

  /**
   * 把一段状态文本刷到右上角面板上。
   * 模型偶尔会漏写（尤其被输出上限截断时）—— 那时保留上一次的内容，不要清空。
   */
  const applyStatusText = (text, opts2 = {}) => {
    let labels = statusLabels();
    if (!labels.length) labels = stage.getStatusRows().map((r) => String(r.label));
    if (!labels.length) return null;

    const parsed = parseStatusBlock(text || '', labels);
    if (!parsed.rows.some((r) => String(r.value || '').trim())) {
      if (!opts2.quiet) {
        stage.notice(
          text
            ? '这一轮的状态栏没解析出内容，右上角仍是上一轮的状态。'
            : '模型这一轮没有输出状态栏，右上角仍是上一轮的状态。',
          'warn'
        );
      }
      return null;
    }
    stage.setStatus(parsed.rows, { title: statusTitle() });
    if (parsed.missing.length && !opts2.quiet) {
      stage.notice(`状态栏少了几栏：${parsed.missing.join('、')}（已留空）`, 'warn');
    }
    return parsed.rows;
  };

  /**
   * 开演前把右上角面板摆好，三条路按优先级：
   *   ① 已经玩过的存档 → 用它最后一次输出的状态栏
   *   ② 剧本开头写了 @status → 用那份「初始状态栏」
   *   ③ 都没有 → 用世界的栏目表摆出空行
   */
  const restoreStatusFromRounds = () => {
    const labels = statusLabels();
    for (let i = director.story.rounds.length - 1; i >= 0; i--) {
      const t = director.story.rounds[i].status;
      if (t && String(t).trim()) {
        applyStatusText(t, { quiet: true });
        return;
      }
    }

    const initial = Array.isArray(program.initialStatus) ? program.initialStatus : [];
    if (initial.length) {
      stage.setStatus(
        mergeInitialStatus(labels, initial).map((r) => ({ label: r.label, value: r.value })),
        { title: statusTitle() }
      );
      if (director.story.rounds.length) {
        setTimeout(() => {
          toast('这个存档原有的几轮还没有状态栏记录，右上角先显示剧本设定的初始值；你写下下一段行动后就会刷新成当前状态。', 'warn', 7000);
        }, 1200);
      }
      return;
    }

    if (!labels.length) return;
    stage.setStatus(labels.map((l) => ({ label: l, value: '' })), { title: statusTitle() });
  };

  /* ------------------------------------------------------------ 侧栏面板 */

  let panel = null;
  const closePanel = () => {
    if (panel) {
      panel.close();
      panel = null;
    }
  };
  const openPanel = (cfg2) => {
    closePanel();
    panel = sidePanel(root, { ...cfg2, onClose: () => { panel = null; } });
    return panel;
  };

  /* 回看：演到这里为止的全部台词与输入 */
  const openBacklog = () => {
    const list = h('div', { class: 'pk-backlog' });
    const entries = runtime.transcript;
    if (!entries.length) {
      list.appendChild(empty({ icon: 'list', title: '还没有演出记录', text: '点一下舞台，故事就开始了。' }));
    }
    for (const item of entries) {
      const card = item.speaker ? stage.cardFor(item.speaker) : null;
      list.appendChild(
        h('div', { class: ['pk-log', item.type === 'narration' ? 'is-narration' : '', item.type === 'input' || item.type === 'choice' ? 'is-mine' : ''] },
          item.type === 'input'
            ? h('div', { class: 'pk-log__mine' }, h('b', null, '你的行动'), h('span', null, item.text || '（空）'))
            : item.type === 'choice'
              ? h('div', { class: 'pk-log__mine' }, h('b', null, '你的选择'), h('span', null, item.text))
              : null,
          item.speaker
            ? h('div', { class: 'pk-log__name', style: { color: (card && card.color) || '' } }, (card && card.displayName) || item.speaker)
            : null,
          item.type === 'input' || item.type === 'choice' ? null : h('div', { class: 'pk-log__text' }, item.text || '')
        )
      );
    }
    const p = openPanel({ title: '回看', sub: '演到这里为止的全部台词与你的输入', content: list });
    setTimeout(() => {
      list.scrollTop = list.scrollHeight;
    }, 60);
    return p;
  };

  /* 梗概：每一轮导演写下的「自然文本」都收在这里 */
  const openStory = () => {
    const box = h('div', { class: 'pk-story' });
    const rounds = director.story.rounds;

    box.appendChild(
      h('div', { class: 'pk-chips' },
        chip(director.ready ? (director.config.mock ? '导演接口 · 模拟模式' : `导演接口 · ${director.config.model}`) : '导演接口未配置', director.ready ? (director.config.mock ? 'warn' : 'ok') : 'warn'),
        chip(`${rounds.length} 段已生成`),
        director.story.summary ? chip(`梗概 ${director.story.summary.length} 字`) : null
      )
    );

    if (!rounds.length) {
      box.appendChild(empty({
        icon: 'archive',
        title: '还没有由导演生成的剧情',
        text: '在下一个「等待你的行动」节点写下你的行动，导演就会接着写。',
      }));
    } else {
      rounds.forEach((r, i) => {
        box.appendChild(
          h('div', { class: 'pk-round' },
            h('div', { class: 'pk-round__head' },
              h('b', null, `第 ${i + 1} 段`),
              r.mock ? tag('模拟', 'warn') : null,
              r.model ? tag(r.model) : null,
              h('span', { class: 'pk-round__at' }, fmtRelative(r.at))
            ),
            h('div', { class: 'pk-round__mine' }, h('b', null, '你的行动'), h('span', null, r.player || '（空）')),
            h('div', { class: 'pk-round__text' }, r.narration || '（这一段没有梗概）'),
            detail('这一段的演出剧本', r.script || '')
          )
        );
      });
    }

    box.appendChild(
      h('div', { class: 'pk-story__foot' },
        btn({
          label: '清空剧情记录',
          icon: 'trash',
          kind: 'danger',
          size: 'sm',
          onClick: async () => {
            const yes = await confirmDialog({
              title: '清空剧情记录',
              message: '会删掉这条时间线上所有由导演生成的段落与梗概，手写的剧本不受影响。下次进入时将从手写剧本的开头重新开始。',
              okLabel: '清空',
              danger: true,
            });
            if (!yes) return;
            try {
              await api.updateChat(save.id, director.chatId, { rounds: [], summary: '' });
              director.story = { summary: '', rounds: [] };
              director.replayIndex = 0;
              toast('已清空。重播一次即可从手写剧本重新开始。', 'ok');
              closePanel();
            } catch (err) {
              toast(err.message, 'error');
            }
          },
        })
      )
    );

    return openPanel({ title: '剧情梗概', sub: '导演写下的每一段自然文本，以及你在每个节点写下的行动', content: box });
  };

  /* 存档：一个剧情可以有很多条时间线，玩的时候自动保存进当前那条 */
  const openSaves = async () => {
    const box = h('div', { class: 'pk-saves' });
    const listHost = h('div', { class: 'pk-save-list' });

    box.appendChild(noticeCard({
      title: '每个存档是独立的一条时间线',
      text: '玩的时候会自动保存进当前存档。想同时走两条路，就「从这里另存为新存档」分一个岔出去。',
    }));
    box.appendChild(
      h('div', { class: 'pk-saves__actions' },
        btn({ label: '新建存档', icon: 'plus', kind: 'primary', size: 'sm', onClick: onNewChat }),
        btn({ label: '从当前进度分岔', icon: 'branch', size: 'sm', onClick: () => onBranch(director.chatId) })
      )
    );
    box.appendChild(listHost);

    async function onNewChat() {
      const name = await promptDialog({ title: '新建存档', label: '存档名', value: '', placeholder: '留空则自动编号' });
      if (name === null) return;
      try {
        const res = await api.newChat(save.id, name);
        toast('新存档已建好，从剧本开头开始。', 'ok');
        reopen(res.chat.id);
      } catch (err) {
        toast(err.message, 'error');
      }
    }

    async function onBranch(id) {
      try {
        const res = await api.branchChat(save.id, id);
        toast('已分岔出新存档，接着它继续演。', 'ok');
        reopen(res.chat.id);
      } catch (err) {
        toast(err.message, 'error');
      }
    }

    async function onRename(c) {
      const name = await promptDialog({ title: '重命名存档', label: '存档名', value: c.name });
      if (!name) return;
      try {
        await api.renameChat(save.id, c.id, name);
        await paint();
      } catch (err) {
        toast(err.message, 'error');
      }
    }

    async function onDelete(c) {
      const yes = await confirmDialog({
        title: '删除存档',
        message: `「${c.name}」这条时间线上的 ${c.roundCount || 0} 段剧情会一起删掉，删了找不回来。`,
        okLabel: '删除',
        danger: true,
      });
      if (!yes) return;
      try {
        const res = await api.deleteChat(save.id, c.id);
        if (c.id === director.chatId) {
          if (res.activeId) reopen(res.activeId);
          else reopen(null);
        } else {
          await paint();
        }
      } catch (err) {
        toast(err.message, 'error');
      }
    }

    async function paint() {
      let list = { chats: [] };
      try {
        list = await api.listChats(save.id);
      } catch (err) {
        clear(listHost);
        listHost.appendChild(empty({ icon: 'warning', title: '读不到存档列表', text: err.message, error: true }));
        return;
      }
      clear(listHost);
      if (!list.chats.length) {
        listHost.appendChild(empty({ icon: 'save', title: '还没有存档', text: '点「新建存档」开一条新的时间线。' }));
        return;
      }
      for (const c of list.chats) {
        const current = c.id === director.chatId;
        listHost.appendChild(
          h('div', { class: ['pk-save', current ? 'is-current' : ''] },
            h('div', { class: 'pk-save__main' },
              h('div', { class: 'pk-save__name' }, c.name, current ? tag('当前', 'ok') : null),
              h('div', { class: 'pk-save__meta' }, `${c.roundCount || 0} 段 · ${fmtRelative(c.at)}`),
              h('div', { class: 'pk-save__tail' }, c.summaryTail || '（这一段还没有梗概）')
            ),
            h('div', { class: 'pk-save__actions' },
              btn({
                label: current ? '重播' : '读取',
                icon: current ? 'refresh' : 'play',
                size: 'sm',
                kind: current ? 'ghost' : 'line',
                onClick: () => reopen(c.id),
              }),
              iconBtn({ icon: 'branch', title: '从这里另存为新存档', onClick: () => onBranch(c.id) }),
              iconBtn({ icon: 'edit', title: '重命名', onClick: () => onRename(c) }),
              iconBtn({ icon: 'trash', title: '删除', danger: true, onClick: () => onDelete(c) })
            )
          )
        );
      }
    }

    await paint();
    return openPanel({ title: '存档', sub: '每条时间线各自自动保存', content: box });
  };

  /* ---------------------------------------------------------- 解析报告 */
  const buildWorldSection = () => {
    const box = h('div', { class: 'pk-report__world' });

    if (!worldName) {
      box.appendChild(h('div', { class: 'pk-warn is-error' }, '这份剧本没有声明世界。在剧本里写一行 @meta world: <世界名>，导演模型才知道该翻哪本设定集。'));
      return box;
    }
    if (worldError) {
      box.appendChild(h('div', { class: 'pk-warn is-error' }, `剧本声明的世界「${worldName}」读取失败：${worldError}`));
      return box;
    }

    const entries = lorebook.entries || [];
    box.appendChild(
      h('div', { class: 'ak-kv' },
        h('span', null, '世界'), h('b', null, world.name),
        h('span', null, '词条'), h('b', null, `${entries.filter((e) => e.enabled !== false).length} 条生效 / 共 ${entries.length} 条`),
        h('span', null, '递归'), h('b', null, world.settings.recursionEnabled === false ? '关闭' : `最多 ${world.settings.recursionDepth} 层`),
        h('span', null, '预算'), h('b', null, `${world.settings.budget} 字`)
      )
    );

    /* 世界资源核对（软约束：只报告，不阻止演出） */
    const audit = auditScriptAgainstWorld(program, world, assetsData.characters || []);
    if (!audit.ok) {
      const lines = [];
      if (audit.sprites.length) lines.push(`立绘：${audit.sprites.join('、')}`);
      if (audit.backgrounds.length) lines.push(`背景：${audit.backgrounds.join('、')}`);
      if (audit.speakers.length) lines.push(`角色：${audit.speakers.join('、')}`);
      box.appendChild(
        h('div', { class: 'pk-warn' },
          h('span', null, `这份剧本用到了 ${lines.length} 类不在本世界清单里的素材（演出不受影响，但 AI 接口不会拿到它们）：`),
          lines.map((l) => h('em', null, l))
        )
      );
    } else {
      box.appendChild(h('div', { class: 'pk-ok' }, iconEl('check'), '剧本用到的素材与角色都在本世界的清单里。'));
    }

    /* 现场的设定抓取：如果现在把上下文交给导演模型，会注入哪几页 */
    const snap = runtime.snapshot();
    const ctxPack = buildDirectorContext({
      world,
      lorebook,
      program,
      transcript: snap.transcript,
      vars: snap.vars,
      playerAction: Object.values(snap.vars || {}).slice(-1)[0] || '',
    });

    const st = ctxPack.scan.stats;
    box.appendChild(
      h('div', { class: 'pk-chips' },
        chip(`此刻命中 ${st.matched} 条设定`),
        chip(`约 ${st.tokens} tokens`),
        chip(`扫描最近 ${ctxPack.settings.scanDepth} 条记录`)
      )
    );

    if (ctxPack.scan.matches.length) {
      box.appendChild(
        h('div', { class: 'pk-assets' },
          ctxPack.scan.matches.map((m) =>
            h('div', { class: 'pk-asset is-ok' },
              h('span', { class: 'pk-asset__ic' }, iconEl(m.level === 0 ? 'eye' : m.entry.kind === 'character' ? 'card' : 'script')),
              h('code', null, m.entry.title),
              h('span', { class: 'pk-asset__state' },
                (m.entry.kind === 'character' ? '角色 · ' : '') + (m.level === 0 ? '常驻' : `第 ${m.level} 层 · ${m.key}`))
            )
          )
        )
      );
      box.appendChild(detail('看看现在会塞进提示词的那段设定文本', [ctxPack.loreText, ctxPack.castText].filter(Boolean).join('\n\n')));
    } else {
      box.appendChild(h('div', { class: 'pk-muted' }, '此刻没有任何词条或角色被触发——剧情里还没出现设定书里的触发词。'));
    }

    /* 完整提示词预览：六块固定提示词 + 模板渲染结果，就是发给模型的 system 原文 */
    const previewBg = backgroundOptions(ctxPack.contextText);
    const rendered = renderTemplate(director.prompts.contextTemplate, {
      title: program.meta.title || save.title || '',
      world: world ? world.name : worldName,
      summary: director.story.summary,
      lore: ctxPack.loreBody,
      cast: ctxPack.castBody,
      sprites: availableNames('sprites').join('、'),
      backgrounds: withLabels(previewBg.picked),
    });
    const fullSystem = [
      director.prompts.system,
      director.prompts.behavior,
      director.prompts.outputFormat,
      director.prompts.statusBar,
      director.prompts.cheatsheet,
      director.prompts.stage,
      rendered,
    ]
      .filter(Boolean)
      .join('\n\n');
    box.appendChild(detail(`完整提示词预览（发给模型的 system 原文 · ${fullSystem.length} 字）`, fullSystem));

    return box;
  };

  const buildReport = () => {
    const wrap = h('div', { class: 'pk-report' });
    const s = program.stats;

    wrap.appendChild(
      block('脚本解析',
        h('div', { class: 'pk-chips' },
          chip(`${s.instructions} 条指令`),
          chip(`${s.dialogues} 句台词`),
          chip(`${program.labels.size} 个标签`),
          chip(`共 ${s.lines} 行`)
        ),
        h('div', { class: 'ak-kv' },
          h('span', null, '标题'), h('b', null, program.meta.title || '（未设置 @meta title）'),
          h('span', null, '起点'), h('b', null, program.meta.start || '（从头开始）')
        ),
        program.warnings.length
          ? h('div', { class: 'pk-warns' },
              program.warnings.map((w) =>
                h('div', { class: 'pk-warn' },
                  h('code', null, w.line ? `第 ${w.line} 行` : '全局'),
                  h('span', null, w.message),
                  w.text ? h('em', null, w.text) : null
                )
              ))
          : h('div', { class: 'pk-ok' }, iconEl('check'), '没有语法问题。')
      )
    );

    const assetRow = (label, names, resolve) => {
      if (!names || !names.length) return null;
      return h('div', { class: 'pk-assets' },
        h('div', { class: 'pk-assets__title' }, label),
        names.map((name) =>
          h('div', { class: ['pk-asset', resolve(name) ? 'is-ok' : 'is-missing'] },
            h('span', { class: 'pk-asset__ic' }, iconEl(resolve(name) ? 'check' : 'close')),
            h('code', null, name),
            h('span', { class: 'pk-asset__state' }, resolve(name) ? '已找到' : '缺失（会用占位继续演出）')
          )
        )
      );
    };

    wrap.appendChild(
      block('素材检查',
        assetRow('背景图', program.used.backgrounds, (n) => (n === 'none' || n === '__black__' ? true : !!stage.resolveBackground(n))) ||
          h('div', { class: 'pk-muted' }, '这份脚本没有用到背景图。'),
        assetRow('立绘', program.used.sprites, (n) => !!stage.resolveSprite(n)) ||
          h('div', { class: 'pk-muted' }, '这份脚本没有用到立绘。'),
        assetRow('背景音乐', program.used.bgm, (n) => !!stage.resolveAudio(n)),
        assetRow('音效', program.used.se, (n) => !!stage.resolveAudio(n))
      )
    );

    const library = (stage.spriteList || []).map(bare);
    wrap.appendChild(
      block(`立绘库（${library.length} 张 · 可直接写进 @show）`,
        h('div', { class: 'pk-lib' }, library.join('、') || '（素材库里还没有立绘）')
      )
    );

    wrap.appendChild(block('世界与设定抓取', buildWorldSection()));

    /* 导演接口：配置 + 上一轮请求的现场 */
    const cfg2 = director.config;
    if (!cfg2) {
      wrap.appendChild(block('导演接口', h('div', { class: 'pk-warn is-error' }, director.error || '读不到配置')));
    } else {
      const last = director.last;
      wrap.appendChild(
        block('导演接口',
          h('div', { class: 'ak-kv' },
            h('span', null, '供应商'), h('b', null, cfg2.provider || '（未设置）'),
            h('span', null, '模型'), h('b', null, cfg2.model || '（未设置）'),
            h('span', null, '模式'), h('b', null, cfg2.mock ? '模拟（不调用真实模型）' : '真实调用'),
            h('span', null, '密钥'), h('b', null, cfg2.apiKeySet ? `已配置（…${cfg2.apiKeyTail || ''}）` : '未配置'),
            h('span', null, '历史轮数'), h('b', null, String(cfg2.historyLimit)),
            h('span', null, '上下文上限'), h('b', null, String(cfg2.contextLimit || '不限'))
          ),
          !cfg2.apiKeySet && !cfg2.mock
            ? h('div', { class: 'pk-warn is-error' }, '还没有配置 API Key，导演没法续写。到「导演接口」里填上密钥，或先打开模拟模式试玩。')
            : null,
          last
            ? h('div', { class: 'pk-last' },
                h('div', { class: 'pk-chips' },
                  chip(`上一轮请求约 ${last.stats.tokens.toLocaleString()} tokens`),
                  chip(`带上 ${last.stats.rounds} 轮历史`),
                  last.stats.droppedRounds ? chip(`折叠 ${last.stats.droppedRounds} 轮`, 'warn') : null,
                  last.stats.overBudget ? chip('超出预算', 'warn') : null,
                  chip(`命中 ${last.matched} 条设定`),
                  last.elapsed ? chip(`${(last.elapsed / 1000).toFixed(1)} 秒`) : null
                ),
                last.usage
                  ? h('div', { class: 'pk-muted' },
                      `用量：输入 ${last.usage.prompt_tokens} / 输出 ${last.usage.completion_tokens}` +
                        (last.usage.completion_tokens_details && last.usage.completion_tokens_details.reasoning_tokens
                          ? `（其中思考 ${last.usage.completion_tokens_details.reasoning_tokens}）`
                          : ''))
                  : null,
                last.warnings && last.warnings.length
                  ? h('div', { class: 'pk-warns' }, last.warnings.map((w) => h('div', { class: 'pk-warn' }, h('span', null, w))))
                  : null,
                detail(`上一轮的原始回复（${String(last.raw || '').length} 字）`, last.raw || '')
              )
            : h('div', { class: 'pk-muted' }, '还没有向导演发过请求。')
        )
      );
    }

    const rows = stage.getStatusRows();
    wrap.appendChild(
      block('状态栏',
        rows.length
          ? h('div', { class: 'pk-status-rows' }, rows.map((r) =>
              h('div', { class: 'pk-status-row' }, h('span', null, r.label), h('b', null, r.value || '—'))))
          : h('div', { class: 'pk-muted' }, '这个世界没有绑定状态栏，剧本里也没写 @status。')
      )
    );

    return wrap;
  };

  const openReport = () =>
    openPanel({ title: '解析', sub: '脚本、世界抓取、素材与导演请求的现场', content: buildReport(), wide: true });

  const openSpec = () => {
    const view = createSpecView();
    modal({ title: '格式速查', subtitle: '剧本指令 · 演出效果 · 命名规则', content: view.el, width: '920px' });
  };

  /* ---------------------------------------------------------- 导演（LLM） */

  /** 真·调用导演模型，返回 {script, narration} */
  async function generateNext({ ins, answer }) {
    if (closed) return null;
    const rounds = director.story.rounds;
    const historyText = rounds
      .slice(-4)
      .map((r) => `【玩家】${r.player || ''}\n【剧情】${r.narration || ''}`)
      .join('\n');

    const pack = buildDirectorContext({
      world,
      lorebook,
      cards: allowedCards(),
      program,
      transcript: runtime.transcript,
      vars: runtime.vars,
      playerAction: answer,
      extraText: historyText,
    });

    /*
     * 此刻挂在玩家屏幕上的状态栏。两处都用它：
     * 一是模板变量 status（模型靠它知道时间地点余额）；
     * 二是**背景抓取的关键词文本** —— 状态栏里的「当前位置」往往是最准的场景描述。
     */
    const sText = statusText();

    /* 插件可以往系统提示词后面接一段（比如「演出 CG」的触发规则） */
    const pluginNote = await promptNotes({ world, save, worldName, roundNo: rounds.length + 1 }).catch(() => '');
    const prompts = pluginNote
      ? { ...director.prompts, system: `${director.prompts.system || ''}\n\n${pluginNote}` }
      : director.prompts;

    const built = buildDirectorMessages({
      prompts,
      templateVars: {
        title: program.meta.title || save.title || '',
        world: world ? world.name : worldName,
        summary: director.story.summary,
        /* 开头的正文原先只被送进抓词条的 scan text，模型自己看不到。
           这里把最近演出的正文原样塞进上下文（含手写开场的旁白与台词）。 */
        recent: (() => {
          const t = transcriptToText(runtime.transcript, 0);
          return t.length > 12000 ? t.slice(-12000) : t;
        })(),
        stage: stage.describeStage(),
        status: sText,
        statusBar: formatStatusBarSpec(world),
        lore: pack.loreBody,
        cast: pack.castBody,
        sprites: availableNames('sprites').join('、'),
        backgrounds: withLabels(backgroundOptions(`${pack.contextText}\n${sText}`).picked),
      },
      history: rounds.map((r) => ({ player: r.player, narration: r.narration, script: r.script, raw: r.raw })),
      historyLimit: Number(director.config.historyLimit) >= 0 ? Number(director.config.historyLimit) : 6,
      playerInput: answer,
      contextLimit: Number(director.config.contextLimit) || 0,
      outputReserve: Number(director.config.maxTokens) || 0,
    });
    const { messages, stats } = built;
    const matched = pack.scan.stats.matched;

    const trimmedNote = stats.trimmed ? ` · 已裁到最近 ${stats.rounds} 轮` : '';
    const mockNote = director.config && director.config.mock ? '（模拟）' : '';
    stage.busy(
      `${mockNote}导演正在写这一段……`,
      `设定 ${matched} 条 · 请求约 ${stats.tokens.toLocaleString()} tokens${trimmedNote}`
    );

    let res;
    const callModel = () =>
      api.chat({
        messages,
        mockHints: {
          speakers: pack.castMatches.length ? pack.castMatches.map((m) => m.entry.title) : ['旁白'],
          sprites: availableNames('sprites').slice(0, 3),
          round: rounds.length + 1,
        },
      });

    /* 完全空的回复 —— 模型偶尔会返回一条 finish=stop 但一个字都没有的内容。
       这里自动补一次；只对「完全空」重试，有内容但没写出脚本的仍交给玩家决定。 */
    const isBlank = (r) => !r || !String(r.raw == null ? '' : r.raw).trim();
    const t0 = Date.now();
    try {
      res = await callModel();
      if (isBlank(res)) {
        stage.busy(`${mockNote}模型回了一条空的，正在自动重试……`, '这种情况偶尔会出现，不用管它');
        res = await callModel();
        if (isBlank(res)) stage.notice('模型连续两次都回空内容 —— 可能是接口那边的问题，过一会儿再试。', 'error');
        else stage.notice('刚才那条回复是空的，已经自动重试成功。', 'info');
      }
    } catch (err) {
      if (closed) return null;
      stage.busyDone();
      const action = await stage.interlude({
        title: '这一段没能生成',
        message: err.message,
        detail: `世界：${world ? world.name : '（未绑定）'}\n本轮抓取：${matched} 条设定\n请求体量：约 ${stats.tokens.toLocaleString()} tokens（上限 ${(stats.contextLimit || 0).toLocaleString()}）`,
        actions: [
          { id: 'retry', label: '重试', kind: 'primary' },
          { id: 'skip', label: '先跳过（用手写剧情继续）' },
        ],
      });
      if (closed) return null;
      if (action === 'retry') return generateNext({ ins, answer });
      return null;
    }
    if (closed) return null;

    const parsed = parseDirectorReply(res.raw);
    stage.busyDone();

    if (!parsed.script) {
      const cut = res.finishReason === 'length' || parsed.truncated;
      const action = await stage.interlude({
        title: cut ? '模型的回复被截断了' : '模型没有写出可演出的剧本',
        message: cut
          ? '输出还没写完就撞到了「单次输出上限」。到「导演接口 → 上下文与长度」里把它调大，或者把思考模式关掉——思考过程也占用这个上限。'
          : parsed.warnings.join('；') || '回复里找不到 <剧本文本> 段落。',
        detail:
          `finishReason: ${res.finishReason || '（空）'}${res.usage ? `\nusage: prompt ${res.usage.prompt_tokens} / completion ${res.usage.completion_tokens}（思考 ${(res.usage.completion_tokens_details && res.usage.completion_tokens_details.reasoning_tokens) || 0}）` : ''}\n\n` +
          String(res.raw || '').slice(0, 4000),
        actions: [
          { id: 'retry', label: '重试', kind: 'primary' },
          { id: 'copy', label: '复制原始回复' },
          { id: 'skip', label: '先跳过（用手写剧情继续）' },
        ],
      });
      if (closed) return null;
      if (action === 'copy') {
        try {
          await navigator.clipboard.writeText(String(res.raw || ''));
          toast('原始回复已复制到剪贴板。', 'ok');
        } catch {
          toast('复制失败，请手动从卡片里选中。', 'warn');
        }
        return generateNext({ ins, answer });
      }
      if (action === 'retry') return generateNext({ ins, answer });
      return null;
    }

    if (res.finishReason === 'length') {
      stage.notice('注意：模型这次是被输出上限截断的，剧情可能在半途断了。到「导演接口」调大单次输出上限会更稳。', 'warn');
    }

    const round = {
      player: answer,
      narration: parsed.narration || '',
      script: parsed.script,
      status: parsed.status || '',
      raw: res.raw,
      model: res.model || '',
      mock: !!res.mock,
      usage: res.usage || null,
      at: Date.now(),
    };

    /* 插件钩子：演出前让插件改剧本。
       典型用法是「演出 CG」——把剧本里 `@cg <一句描述>` 换成真实图片路径。
       放在写盘之前，改过的版本会一起写进存档，重放时也是同一张图。 */
    try {
      const nextScript = await runHook('beforePerform', {
        script: round.script,
        narration: round.narration,
        status: round.status,
        stage,
        save,
        world,
        roundNo: rounds.length + 1,
        /* 插件可以给这场戏里的原创角色现注册一张立绘 */
        registerSprite: (name, url) => stage.registerSprite(name, url),
      });
      if (typeof nextScript === 'string' && nextScript.trim()) round.script = nextScript;
    } catch (err) {
      toast('插件处理剧本出了点问题：' + (err && err.message ? err.message : err), 'warn', 6000);
    }

    director.story.rounds.push(round);
    director.replayIndex = director.story.rounds.length;
    director.story.summary = nextSummary(director.story.summary, parsed.narration);
    applyStatusText(round.status);

    director.last = {
      stats,
      matched,
      raw: res.raw,
      usage: res.usage || null,
      elapsed: Date.now() - t0,
      warnings: parsed.warnings || [],
    };

    if (director.chatId) {
      api
        .updateChat(save.id, director.chatId, {
          rounds: director.story.rounds,
          summary: director.story.summary,
          vars: runtime.vars,
        })
        .catch((err) => toast('剧情没写进磁盘：' + err.message, 'warn', 4000));
    } else {
      toast('这条时间线没有落盘（没读到存档 id），进度只保留在本次演出里。', 'warn', 5000);
    }

    return { script: round.script, narration: round.narration };
  }

  /* --------------------------------------------------------------- 舞台 */
  stage = new VNStage(root, {
    assets: assetsData,
    title: chapterTitle,
    hooks: {
      onExit: close,
      onRestart: () => reopen(director.chatId),
      onBacklog: openBacklog,
      onSummary: openStory,
      onSaves: openSaves,
      onReport: openReport,
      onSpec: openSpec,
      /* 插件可以往每次的输入框下面挂东西（比如「这一轮生成演出 CG」的勾选） */
      onInputUI: (el, ctx2) => {
        for (const { api: pApi, fn } of pluginRoundOptions()) {
          try {
            fn(el, pApi, ctx2);
          } catch (err) {
            console.warn('[plugin] 输入区选项出错：', err);
          }
        }
      },
    },
  });

  /* 模拟模式必须一眼看得见 —— 它不调用真实模型，回复是本地生成的固定示例 */
  if (director.ready && director.config.mock) {
    stage.setModeBadge('模拟模式 · 没有调用真实模型', 'warn');
    setTimeout(() => {
      toast('当前是「模拟模式」：导演的回复是本地生成的示例，不会真的调用模型。到「导演接口」里关掉它。', 'warn', 6500);
    }, 900);
  } else if (director.ready && !director.config.apiKeySet) {
    stage.setModeBadge('未配置接口密钥', 'warn');
  }

  /* 世界读取失败也要说清楚，否则玩家只会看到「模型怎么什么都不知道」 */
  if (worldError) {
    setTimeout(() => stage.notice(`世界「${worldName}」读取失败：${worldError}`, 'error'), 400);
  }
  if (!worldName) {
    setTimeout(() => stage.notice('这份剧本没有声明世界（@meta world），导演不会拿到任何设定。', 'warn'), 400);
  }

  /* 这个存档已经有进度 → 快进把它演完，直接停在你要输入的地方 */
  if (director.story.rounds.length) stage.setFastForward(true);

  runtime = new VNRuntime(program, stage, {
    onEvent: (evt) => {
      if (evt.type === RT_EVENT.STEP) {
        stage.setProgress(evt.payload.pc, program.instructions.length);
      } else if (evt.type === RT_EVENT.GENERATED && !evt.payload.replayed) {
        const mock = director.config && director.config.mock;
        toast(mock ? `（模拟）导演续写了第 ${director.story.rounds.length} 段` : `导演续写了第 ${director.story.rounds.length} 段`, mock ? 'warn' : 'ok', 2600);
      }
    },
    /** 重放已生成的剧情时，直接用当初玩家写过的话，不再弹输入框；
     *  重放到头了就把快进关掉，把控制权交回玩家 */
    onInput: () => {
      if (director.replayIndex < director.story.rounds.length) {
        const r = director.story.rounds[director.replayIndex];
        if (typeof r.player === 'string' && r.player.length) return r.player;
      }
      if (stage.fastForward) stage.setFastForward(false);
      return undefined;
    },
    /** 玩家输入之后：重放旧段落，或者请导演写新的 */
    onGenerate: async ({ ins, answer }) => {
      if (director.replayIndex < director.story.rounds.length) {
        const r = director.story.rounds[director.replayIndex];
        director.replayIndex++;
        /* 重放旧剧情时，右上角的状态栏也跟着回退到那一刻 */
        applyStatusText(r.status, { quiet: true });
        return { script: r.script, narration: r.narration, replayed: true };
      }
      if (stage.fastForward) stage.setFastForward(false);
      if (!director.ready) {
        stage.notice('导演接口没读到配置，这一轮无法续写。', 'error');
        return null;
      }
      return generateNext({ ins, answer });
    },
  });

  /* --------------------------------------------------------------- 键盘 */
  function onKey(e) {
    if (e.key === 'Escape') {
      if (document.querySelector('.ak-modal-root')) return;
      if (panel) {
        closePanel();
        return;
      }
      close();
    } else if (e.key.toLowerCase() === 'b') {
      openBacklog();
    } else if (e.key.toLowerCase() === 'p') {
      openReport();
    }
  }
  document.addEventListener('keydown', onKey);

  /* --------------------------------------------------------------- 开演 */
  const start = () => {
    if (!program.instructions.length) {
      stage.notice('这份脚本是空的，没有可以演出的内容。', 'error');
      return;
    }
    /* 先按已有剧情把状态栏填上，免得快进途中右上角空着 */
    stage.setStatusTitle(statusTitle());
    restoreStatusFromRounds();
    /* 剧本自带的语法警告：开演前一次性告诉玩家 */
    if (program.warnings.length) {
      program.warnings.slice(0, 6).forEach((w) => {
        stage.notice(`${w.line ? `第 ${w.line} 行：` : ''}${w.message}`, 'warn');
      });
    }
    runtime.run().catch((err) => {
      console.error(err);
      if (!closed) toast('演出过程中出错：' + err.message, 'error', 5000);
    });
  };

  /* 舞台搭好了，把遮罩撤掉 */
  veil.classList.add('is-out');
  setTimeout(() => veil.remove(), 320);
  start();

  return { root, stage, runtime, close, restart: () => reopen(director.chatId), program };
}

export default openPlayer;
