/**
 * 首言 · 播放器
 * ------------------------------------------------------------
 * 把一份剧情脚本真正演出来：全屏舞台 + 解析器 + 运行时。
 * 玩家在 @input 写下行动后，交给「导演」续写下一段，再接着演。
 * 辅助面板：回看 / 剧情梗概 / 解析报告 / 格式速查。
 */

import { h, clear, toast, modal, confirmDialog, fmtRelative } from '../dom.js';
import { iconEl } from '../icons.js';
import { api } from '../api.js';
import { parseScript } from '../engine/parser.js';
import { VNRuntime, RT_EVENT } from '../engine/runtime.js';
import { VNStage } from '../engine/stage.js';
import { normalizeWorld, auditScriptAgainstWorld, allowsCharacter } from '../engine/world.js';
import { buildDirectorContext, transcriptToText } from '../engine/lore.js';
import { runHook, promptNotes, roundOptions as pluginRoundOptions } from '../plugins.js';
import { pickAssetsByKeywords, labelAsset } from '../engine/assets.js';
import { formatStatusBarSpec, parseStatusBlock, normalizeStatusBar, mergeInitialStatus } from '../engine/status.js';
import { parseDirectorReply, buildDirectorMessages, shortenNarration } from '../engine/director.js';
import { mergePrompts, renderTemplate } from '../engine/prompts.js';
import { openSpec } from './specView.js';

/** 进入演出：save = {id, title, content, ...}；chatId = 要读的那个存档（不传则用当前激活的） */
export async function openPlayer({ save, assets = null, worlds = [], chatId = null }) {
  const root = h('div', { class: 'player-root' });
  const frame = h('div', { class: 'vn-frame' });
  root.appendChild(frame);
  document.body.appendChild(root);
  document.body.classList.add('is-playing');
  requestAnimationFrame(() => root.classList.add('is-in'));

  let assetsData = assets;
  if (!assetsData) {
    try {
      assetsData = await api.listAssets('all');
    } catch {
      assetsData = { sprites: [], backgrounds: [], characters: [], audio: [] };
    }
  }

  /*
   * 这份存档**自己生成的立绘**，要当成可用素材。
   *
   * 原创 NPC 的图存在 saves/<存档标题>.sprites/ 里，不在素材库中 ——
   * 于是重新进入存档、或者重放到当时那一轮时，@show 会找不到人，
   * 报「找不到立绘」并在舞台上留占位符。
   * 对玩家来说这两类图没有区别：既然在这一份剧情里画过，就该一直可用。
   *
   * 插件没装、或者这份存档没生成过任何东西时，这里什么也不做。
   */
  try {
    const saveTitle = (save && (save.title || save.id || save.name)) || '';
    if (saveTitle) {
      const r = await fetch(`/api/plugin/npc-sprite/list?save=${encodeURIComponent(saveTitle)}`);
      if (r.ok) {
        const j = await r.json();
        const extra = (j.items || [])
          .filter((it) => it && it.name && it.url)
          .map((it) => ({ name: it.name, url: it.url, generated: true }));
        if (extra.length) {
          assetsData = {
            ...assetsData,
            sprites: [...(assetsData.sprites || []), ...extra],
          };
        }
      }
    }
  } catch {
    /* 没装插件、或者接口不通：当作没有生成过东西，正常继续 */
  }

  const program = parseScript(save.content || '');
  const chapterTitle = program.meta.title || save.title || save.id || '';

  /* ---------------------------------------------------------- 世界预设 */
  const worldName = String(program.meta.world || save.world || '').trim();
  let world = null;
  let lorebook = { entries: [] };
  let worldError = '';
  if (worldName) {
    try {
      const res = await api.readWorld(worldName);
      world = normalizeWorld(res.world, res.id);
      lorebook = res.lorebook || { entries: [] };
    } catch (err) {
      worldError = err.message;
    }
  }

  const close = () => {
    if (typeof stage.destroy === 'function') stage.destroy();
    document.body.classList.remove('is-playing');
    root.classList.remove('is-in');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => root.remove(), 260);
  };

  const restart = (nextChatId = director.chatId) => {
    close();
    setTimeout(() => openPlayer({ save, assets: assetsData, chatId: nextChatId }), 180);
  };

  /* ------------------------------------------------------------ 辅助面板 */
  let backlogPanel = null;
  let reportPanel = null;

  const openBacklog = () => {
    if (backlogPanel) return;
    const list = h('div', { class: 'backlog-list' });
    const entries = runtime.transcript;
    if (!entries.length) list.appendChild(h('div', { class: 'empty' }, '还没有演出记录。'));
    for (const item of entries) {
      const card = item.speaker ? stage.cardFor(item.speaker) : null;
      list.appendChild(
        h('div', { class: ['backlog-item', item.type === 'narration' ? 'is-narration' : ''] },
          item.type === 'input'
            ? h('div', { class: 'backlog-input' }, h('b', null, '你的行动'), h('span', null, item.text || '（空）'))
            : item.type === 'choice'
              ? h('div', { class: 'backlog-input' }, h('b', null, '你的选择'), h('span', null, item.text))
              : null,
          item.speaker ? h('div', { class: 'backlog-name', style: { color: card?.color || '' } }, card?.displayName || item.speaker) : null,
          h('div', { class: 'backlog-text' }, item.text || '')
        )
      );
    }
    backlogPanel = sidePanel('回看', '演到这里为止的全部台词与你的输入', list, () => {
      backlogPanel = null;
    });
    setTimeout(() => {
      list.scrollTop = list.scrollHeight;
    }, 60);
  };

  /** 剧情梗概：每一轮导演写下的「自然文本」都收在这里 */
  let storyPanel = null;
  const openStory = () => {
    if (storyPanel) return;
    const box = h('div', { class: 'story-panel' });
    const rounds = director.story.rounds;

    box.appendChild(
      h('div', { class: 'story-status' },
        h('span', { class: ['chip', director.ready ? 'chip-ok' : 'chip-warn'] },
          director.ready ? (director.config.mock ? '导演接口 · 模拟模式' : `导演接口 · ${director.config.model}`) : '导演接口未配置'),
        h('span', { class: 'chip' }, `${rounds.length} 段已生成`),
        director.story.summary ? h('span', { class: 'chip' }, `梗概 ${director.story.summary.length} 字`) : null
      )
    );

    if (!rounds.length) {
      box.appendChild(
        h('div', { class: 'empty' },
          '还没有由导演生成的剧情。在下一个「等待你的行动」节点写下你的行动，导演就会接着写。')
      );
    } else {
      for (const r of rounds) {
        box.appendChild(
          h('div', { class: 'story-round' },
            h('div', { class: 'story-round-head' },
              h('b', null, `第 ${rounds.indexOf(r) + 1} 段`),
              r.mock ? h('span', { class: 'tag tag-warn' }, '模拟') : null,
              r.model ? h('span', { class: 'tag' }, r.model) : null
            ),
            h('div', { class: 'story-player' }, h('b', null, '你的行动'), h('span', null, r.player || '（空）')),
            h('div', { class: 'story-narration' }, r.narration || '（这一段没有梗概）'),
            h('details', { class: 'scratch-detail' },
              h('summary', null, '这一段的演出剧本'),
              h('pre', { class: 'scratch-preview' }, r.script || '')
            )
          )
        );
      }
    }

    box.appendChild(
      h('div', { class: 'story-actions' },
        h('button', {
          class: 'btn btn-sm',
          onclick: async () => {
            const { confirmDialog } = await import('../dom.js');
            const yes = await confirmDialog({
              title: '清空剧情记录',
              message: '会删掉所有由导演生成的段落与梗概，手写的剧本不受影响。下次进入时将从手写剧本的开头重新开始。',
              okLabel: '清空',
              danger: true,
            });
            if (!yes) return;
            try {
              await api.clearStory(save.id);
              director.story = { summary: '', rounds: [] };
              director.replayIndex = 0;
              toast('已清空。重播一次即可从手写剧本重新开始。', 'ok');
              storyPanel?.remove();
              storyPanel = null;
            } catch (err) {
              toast(err.message, 'error');
            }
          },
        }, iconEl('trash'), '清空剧情记录')
      )
    );

    storyPanel = sidePanel('剧情梗概', '导演写下的每一段自然文本，以及你在每个节点写下的行动', box, () => {
      storyPanel = null;
    });
  };

  /**
   * 存档管理：一个剧情可以有很多个存档，就像一张角色卡可以开很多个对话。
   * 每个存档是自己独立的一条时间线，玩的时候自动保存。
   */
  let savePanel = null;
  const openSaves = async () => {
    if (savePanel) return;
    const box = h('div', { class: 'save-panel' });
    const listHost = h('div', { class: 'save-list' });

    box.appendChild(
      h('div', { class: 'notice-card' },
        h('span', { class: 'notice-ic' }, iconEl('help')),
        h('div', null,
          h('b', null, '每个存档是独立的一条时间线'),
          h('p', null, '玩的时候会自动保存进当前存档。想同时走两条路，就「从这里另存为新存档」分一个岔出去。')
        )
      )
    );
    box.appendChild(listHost);

    const askName = (title, value) =>
      new Promise((resolve) => {
        const input = h('input', { class: 'input', value });
        let settled = false;
        const done = (v) => {
          if (settled) return;
          settled = true;
          resolve(v);
        };
        modal({
          title,
          width: '480px',
          content: h('label', null, h('span', null, '存档名'), input),
          actions: [
            { label: '取消', onClick: (close) => { done(null); close(); } },
            { label: '确定', kind: 'primary', onClick: (close) => { done(input.value.trim()); close(); } },
          ],
          onClose: () => done(null),
        });
      });

    const stamp = () => new Date().toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

    /** 把当前内存里的进度立刻写回某个存档（新建/分叉之后要立刻落盘） */
    const flush = async (chatId) => {
      try {
        await api.updateChat(save.id, chatId, { rounds: director.story.rounds, summary: director.story.summary });
      } catch (err) {
        toast('写入存档失败：' + err.message, 'error');
      }
    };

    const branch = async () => {
      const name = await askName('从这里另存为新存档', `分支 · ${stamp()}`);
      if (name === null) return;
      try {
        let newId;
        if (director.chatId) {
          const res = await api.branchChat(save.id, director.chatId, name);
          newId = res.chat.id;
        } else {
          // 还没有存档（比如刚开始玩），先建一个再把当前进度写进去
          const res = await api.newChat(save.id, name);
          newId = res.chat.id;
          await flush(newId);
        }
        toast('已经分出一条新的时间线。', 'ok');
        restart(newId);
      } catch (err) {
        toast('另存失败：' + err.message, 'error');
      }
    };

    const createNew = async () => {
      const yes = await confirmDialog({
        title: '新建存档',
        message: '会开一条全新的时间线：从这个故事的手写开场重新开始。已有的存档不受影响。',
        okLabel: '新建',
      });
      if (!yes) return;
      const name = await askName('给新存档起个名字', `存档 · ${stamp()}`);
      if (name === null) return;
      try {
        const res = await api.newChat(save.id, name);
        toast('新存档已建立。', 'ok');
        restart(res.chat.id);
      } catch (err) {
        toast('新建失败：' + err.message, 'error');
      }
    };

    const switchTo = async (chat) => {
      const yes = await confirmDialog({
        title: `切到「${chat.name}」`,
        message: `这个存档停在第 ${chat.roundCount} 段。切过去之后会从那个时间点继续。\n当前存档已经自动保存，随时可以切回来。`,
        okLabel: '切过去',
      });
      if (!yes) return;
      try {
        await api.activateChat(save.id, chat.id);
        restart(chat.id);
      } catch (err) {
        toast('切换失败：' + err.message, 'error');
      }
    };

    const rename = async (chat) => {
      const name = await askName('重命名存档', chat.name);
      if (!name) return;
      try {
        await api.renameChat(save.id, chat.id, name);
        await refresh();
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    const removeChat = async (chat) => {
      const yes = await confirmDialog({
        title: '删除存档',
        message: `确定删掉「${chat.name}」（第 ${chat.roundCount} 段）吗？这一条时间线会永远消失。`,
        okLabel: '删除',
        danger: true,
      });
      if (!yes) return;
      try {
        await api.deleteChat(save.id, chat.id);
        toast('已删除。', 'ok');
        await refresh();
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    const otherRow = (chat) =>
      h('div', { class: 'save-slot' },
        h('div', { class: 'save-slot-head' },
          h('b', null, chat.name),
          h('span', { class: 'tag' }, `第 ${chat.roundCount} 段`),
          h('span', { class: 'save-time' }, fmtRelative(chat.at))
        ),
        h('div', { class: 'save-slot-text' }, chat.summaryTail || '（这一段还没有梗概）'),
        h('div', { class: 'save-actions' },
          h('button', { class: 'btn btn-sm btn-primary', onclick: () => switchTo(chat) }, iconEl('play'), '切到这个存档'),
          h('button', { class: 'btn btn-sm', onclick: () => rename(chat) }, iconEl('edit'), '改名'),
          h('button', { class: 'icon-btn is-danger', title: '删除', onclick: () => removeChat(chat) }, iconEl('trash'))
        )
      );

    const refresh = async () => {
      clear(listHost);
      let data = { chats: [] };
      try {
        data = await api.listChats(save.id);
      } catch (err) {
        listHost.appendChild(h('div', { class: 'empty is-error' }, err.message));
        return;
      }
      const chats = data.chats || [];
      const current = chats.find((c) => c.id === director.chatId) || null;

      listHost.appendChild(
        h('div', { class: 'save-current' },
          h('div', { class: 'save-current-head' },
            h('b', null, current ? current.name : '当前这条线还没建存档'),
            h('span', { class: 'tag tag-accent' }, `第 ${director.story.rounds.length} 段`),
            current ? h('span', { class: 'save-time' }, fmtRelative(current.at)) : null
          ),
          h('div', { class: 'save-current-sub' },
            director.story.summary
              ? `梗概已累积 ${director.story.summary.length} 字 · 会自动保存`
              : director.story.rounds.length
                ? '（还没有梗概）· 会自动保存'
                : '还停在手写开场里 · 导演写下第一段后就会自动建档'
          ),
          h('div', { class: 'save-actions' },
            h('button', { class: 'btn btn-sm btn-primary', onclick: branch }, iconEl('save'), '从这里另存为新存档'),
            h('button', { class: 'btn btn-sm', onclick: createNew }, iconEl('plus'), '新建存档（从开头）')
          )
        )
      );

      const others = chats.filter((c) => c.id !== director.chatId);
      if (others.length) {
        listHost.appendChild(h('div', { class: 'save-divider' }, `其他存档（${others.length}）`));
        others.sort((a, b) => b.at - a.at);
        for (const chat of others) listHost.appendChild(otherRow(chat));
      }
    };

    savePanel = sidePanel('存档', '一个剧情可以有很多条时间线；玩的时候自动保存', box, () => {
      savePanel = null;
    });
    await refresh();
  };

  const openReport = () => {    if (reportPanel) return;
    reportPanel = sidePanel('解析报告', '引擎是如何理解这份脚本的；红色项需要修，黄色项建议看一眼', buildReport(), () => {
      reportPanel = null;
    });
  };

  const sidePanel = (title, sub, content, onClose) => {
    const panel = h('aside', { class: 'player-panel' },
      h('header', { class: 'player-panel-head' },
        h('div', null, h('h4', null, title), h('span', null, sub)),
        h('button', { class: 'icon-btn', onclick: () => { panel.classList.remove('is-open'); setTimeout(() => panel.remove(), 220); onClose(); } }, iconEl('close'))
      ),
      h('div', { class: 'player-panel-body' }, content)
    );
    root.appendChild(panel);
    requestAnimationFrame(() => panel.classList.add('is-open'));
    return panel;
  };

  /* ------------------------------------------------------------- 报告内容 */
  function buildWorldSection() {
    const box = h('div', { class: 'report-world' });

    if (!worldName) {
      box.appendChild(
        h('div', { class: 'report-warn is-error' },
          h('span', null, '这份剧本没有声明世界。在剧本里写一行 @meta world: <世界名>，导演模型才知道该翻哪本设定集。')
        )
      );
      return box;
    }
    if (worldError) {
      box.appendChild(
        h('div', { class: 'report-warn is-error' },
          h('span', null, `剧本声明的世界「${worldName}」读取失败：${worldError}`)
        )
      );
      return box;
    }

    box.appendChild(
      h('div', { class: 'report-kv' },
        h('span', null, '世界'),
        h('b', null, world.name),
        h('span', null, '词条'),
        h('b', null, `${(lorebook.entries || []).filter((e) => e.enabled !== false).length} 条生效 / 共 ${(lorebook.entries || []).length} 条`),
        h('span', null, '递归'),
        h('b', null, world.settings.recursionEnabled === false ? '关闭' : `最多 ${world.settings.recursionDepth} 层`),
        h('span', null, '预算'),
        h('b', null, `${world.settings.budget} 字`)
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
        h('div', { class: 'report-warn' },
          h('span', null, `这份剧本用到了 ${lines.length} 类不在本世界清单里的素材（演出不受影响，但 AI 接口不会拿到它们）：`),
          ...lines.map((l) => h('em', null, l))
        )
      );
    } else {
      box.appendChild(h('div', { class: 'report-ok' }, iconEl('check'), '剧本用到的素材与角色都在本世界的清单里。'));
    }

    /* 现场的设定抓取：如果现在把上下文交给导演模型，会注入哪几页 */
    const snapshot = runtime.snapshot();
    const ctxPack = buildDirectorContext({
      world,
      lorebook,
      program,
      transcript: snapshot.transcript,
      vars: snapshot.vars,
      playerAction: Object.values(snapshot.vars || {}).slice(-1)[0] || '',
    });

    const st = ctxPack.scan.stats;
    box.appendChild(
      h('div', { class: 'report-chips' },
        h('span', { class: 'chip' }, `此刻命中 ${st.matched} 条设定`),
        h('span', { class: 'chip' }, `约 ${st.tokens} tokens`),
        h('span', { class: 'chip' }, `扫描最近 ${ctxPack.settings.scanDepth} 条记录`)
      )
    );

    if (ctxPack.scan.matches.length) {
      box.appendChild(
        h('div', { class: 'report-assets' },
          ctxPack.scan.matches.map((m) =>
            h('div', { class: 'report-asset is-ok' },
              h('span', { class: 'report-asset-ic' }, iconEl(m.level === 0 ? 'eye' : m.entry.kind === 'character' ? 'card' : 'script')),
              h('code', null, m.entry.title),
              h('span', { class: 'report-asset-state' },
                (m.entry.kind === 'character' ? '角色 · ' : '') + (m.level === 0 ? '常驻' : `第 ${m.level} 层 · ${m.key}`))
            )
          )
        )
      );
      box.appendChild(
        h('details', { class: 'scratch-detail' },
          h('summary', null, '看看现在会塞进提示词的那段设定文本'),
          h('pre', { class: 'scratch-preview' }, [ctxPack.loreText, ctxPack.castText].filter(Boolean).join('\n\n'))
        )
      );
    } else {
      box.appendChild(h('div', { class: 'muted-text' }, '此刻没有任何词条或角色被触发——剧情里还没出现设定书里的触发词。'));
    }

    /* 完整提示词预览：五块固定提示词 + 模板渲染结果，就是发给模型的 system 原文 */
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
      director.prompts.cheatsheet,
      director.prompts.stage,
      rendered,
    ]
      .filter(Boolean)
      .join('\n\n');
    box.appendChild(
      h('details', { class: 'scratch-detail' },
        h('summary', null, `完整提示词预览（发给模型的 system 原文 · ${fullSystem.length} 字）`),
        h('pre', { class: 'scratch-preview' }, fullSystem)
      )
    );

    return box;
  }

  function buildReport() {
    const wrap = h('div', { class: 'report' });
    const s = program.stats;

    wrap.appendChild(
      h('section', { class: 'report-block' },
        h('h5', null, '脚本解析'),
        h('div', { class: 'report-chips' },
          h('span', { class: 'chip' }, `${s.instructions} 条指令`),
          h('span', { class: 'chip' }, `${s.dialogues} 句台词`),
          h('span', { class: 'chip' }, `${program.labels.size} 个标签`),
          h('span', { class: 'chip' }, `共 ${s.lines} 行`)
        ),
        h('div', { class: 'report-kv' },
          h('span', null, '标题'), h('b', null, program.meta.title || '（未设置 @meta title）'),
          h('span', null, '起点'), h('b', null, program.meta.start || '（从头开始）')
        ),
        program.warnings.length
          ? h('div', { class: 'report-warns' }, program.warnings.map((w) =>
              h('div', { class: 'report-warn' },
                h('code', null, w.line ? `第 ${w.line} 行` : '全局'),
                h('span', null, w.message),
                w.text ? h('em', null, w.text) : null
              )
            ))
          : h('div', { class: 'report-ok' }, iconEl('check'), '没有语法问题。')
      )
    );

    const assetRow = (label, names, resolve) => {
      if (!names.length) return null;
      return h('div', { class: 'report-assets' },
        h('div', { class: 'report-assets-title' }, label),
        names.map((name) =>
          h('div', { class: ['report-asset', resolve(name) ? 'is-ok' : 'is-missing'] },
            h('span', { class: 'report-asset-ic' }, iconEl(resolve(name) ? 'check' : 'close')),
            h('code', null, name),
            h('span', { class: 'report-asset-state' }, resolve(name) ? '已找到' : '缺失（会用占位继续演出）')
          )
        )
      );
    };

    wrap.appendChild(
      h('section', { class: 'report-block' },
        h('h5', null, '素材检查'),
        assetRow('背景图', program.used.backgrounds, (n) => (n === 'none' ? true : !!stage.resolveBackground(n))) ||
          h('div', { class: 'muted-text' }, '这份脚本没有用到背景图。'),
        assetRow('立绘', program.used.sprites, (n) => !!stage.resolveSprite(n)) ||
          h('div', { class: 'muted-text' }, '这份脚本没有用到立绘。'),
        assetRow('背景音乐', program.used.bgm, (n) => !!stage.resolveAudio(n)) || null,
        assetRow('音效', program.used.se, (n) => !!stage.resolveAudio(n)) || null
      )
    );

    // 立绘库：一份扁平的可调用清单，导演模型按文件名取用
    const library = (stage.spriteList || []).map((f) => f.replace(/\.[^.]+$/, ''));
    wrap.appendChild(
      h('section', { class: 'report-block' },
        h('h5', null, `立绘库（${library.length} 张 · 可直接写进 @show）`),
        library.length
          ? h('div', { class: 'report-lib' }, library.map((name) => h('code', { class: 'report-lib-item' }, name)))
          : h('div', { class: 'muted-text' }, '立绘库是空的。到「角色与素材 → 立绘」里导入图片即可，文件名写成 角色_状态。')
      )
    );

    wrap.appendChild(
      h('section', { class: 'report-block' },
        h('h5', null, '世界预设'),
        buildWorldSection()
      )
    );

    wrap.appendChild(
      h('section', { class: 'report-block' },
        h('h5', null, '运行时记录'),
        stage.notices.length
          ? h('div', { class: 'report-warns' }, stage.notices.map((n) =>
              h('div', { class: ['report-warn', `is-${n.level}`] },
                h('span', null, n.message)
              )
            ))
          : h('div', { class: 'muted-text' }, '没有新的运行时提示。'),
        h('div', { class: 'report-kv' },
          h('span', null, '变量'),
          h('b', null, Object.keys(runtime.vars).length ? JSON.stringify(runtime.vars, null, 0) : '（无）'),
          h('span', null, '已演出'),
          h('b', null, `${runtime.stepCount} 步`)
        )
      )
    );

    return wrap;
  }

  /* ---------------------------------------------------------- 导演（LLM） */
  const director = {
    enabled: false,
    ready: false,
    config: null,
    prompts: mergePrompts({}),
    chatId: null,
    story: { summary: '', rounds: [] },
    replayIndex: 0,
    error: '',
  };

  try {
    let chat = null;
    if (chatId) chat = await api.readChat(save.id, chatId).catch(() => null);
    if (!chat) {
      const list = await api.listChats(save.id).catch(() => ({ activeId: null, chats: [] }));
      if (list.activeId) chat = await api.readChat(save.id, list.activeId).catch(() => null);
    }
    const cfg = await api.getConfig();
    director.config = cfg;
    director.prompts = mergePrompts(cfg.prompts);
    director.chatId = chat ? chat.id : null;
    director.story = { summary: chat?.summary || '', rounds: Array.isArray(chat?.rounds) ? chat.rounds : [] };
    director.enabled = true;
    director.ready = true;
  } catch (err) {
    director.error = err.message;
  }

  /** 本世界允许使用的角色卡（世界清单之外的不会被注入） */
  function allowedCards() {
    const all = assetsData.characters || [];
    return all.filter((c) => allowsCharacter(world, c.name, all));
  }
  function availableNames(kind) {
    const res = world?.resources;
    if (res && res.mode === 'list') return (res[kind] || []).map((n) => n.replace(/\.[^.]+$/, ''));
    return (assetsData[kind] || []).map((f) => f.name.replace(/\.[^.]+$/, ''));
  }

  /**
   * 本次可用背景 —— 用当前场景文本去触发。
   *
   * **所有命中的都列出来**（按相关度排序），让模型从里面挑，而不是自己编。
   * 曾经只列前 30 张，结果模型在那三十个名字里找不着像样的，就照着命名规律
   * 自己拼了一个不存在的名字（真实踩过三次），玩家看到空白或一张完全不对的图。
   * 现在改成：命中的全给，配视觉标签，并反复交代不许自编。
   *
   * cap 200 是**保险丝不是目标** —— 正常一轮命中几十张；
   * floor 0 表示不剪尾巴，全交给模型判断（列表本来就按相关度排过序）。
   * 命中太少时会退回完整清单（抽象的室内戏、心理描写，关键词帮不上忙），
   * 免得模型无图可用。
   */
  function backgroundOptions(scanText) {
    const names = availableNames('backgrounds');
    let current = null;
    try {
      current = stage.snapshot ? stage.snapshot().background : null;
    } catch (err) {
      current = null;
    }
    return pickAssetsByKeywords(names, scanText, {
      cap: 200,
      floor: 0,
      minHits: 5,
      keep: current ? [current] : [],
    });
  }

  /**
   * 候选背景渲染成给模型看的样子：**名字 ｜ 视觉标签**。
   *
   * 名字说的是「这是哪儿的」，标签说的是「画面是什么样」。
   * 真实踩过：模型需要一条夜色下的山间窄道，库里明明有
   * 「谢拉格·雪山步道·雾雪」「谢拉格·雪山小径·雪后」，
   * 它却在那三十个名字里没看出哪张像，于是自己编了一个不存在的名字，
   * 玩家看到的是一块空白色块。有了标签，照着画面挑就行。
   */
  function withLabels(picked) {
    return (picked || []).map((n) => labelAsset(n)).join('、');
  }

  function nextSummary(prev, narration) {
    const text = [prev, narration].filter(Boolean).join('\n');
    return text.length > 1400 ? text.slice(text.length - 1400) : text;
  }

  /* ------------------------------------------------------------- 状态栏 */

  /** 本世界绑定的栏目名（顺序就是面板上的顺序） */
  function statusLabels() {
    const sb = normalizeStatusBar(world && world.statusBar);
    return sb.enabled ? sb.fields.map((f) => f.label) : [];
  }
  function statusTitle() {
    return normalizeStatusBar(world && world.statusBar).title || '状态';
  }

  /**
   * 把一段状态文本刷到右上角面板上。
   * 模型偶尔会漏写（尤其被输出上限截断时）—— 那时保留上一次的内容，不要清空。
   */
  function applyStatusText(text, opts = {}) {
    /* 世界绑了栏目就用世界的；世界没绑、但剧本自己写了 @status，就用面板上已有的那几栏 */
    let labels = statusLabels();
    if (!labels.length) labels = stage.getStatusRows().map((r) => String(r.label));
    if (!labels.length) return null;
    const parsed = parseStatusBlock(text || '', labels);
    if (!parsed.rows.some((r) => String(r.value || '').trim())) {
      if (!opts.quiet) {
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
    if (parsed.missing.length && !opts.quiet) {
      stage.notice(`状态栏少了几栏：${parsed.missing.join('、')}（已留空）`, 'warn');
    }
    return parsed.rows;
  }

  /**
   * 开演前把右上角面板摆好，三条路按优先级：
   *   ① 已经玩过的存档 → 用它最后一次输出的状态栏
   *   ② 剧本开头写了 @status → 用那份「初始状态栏」
   *   ③ 都没有 → 用世界的栏目表摆出空行（有栏目就先让玩家看见）
   */
  function restoreStatusFromRounds() {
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
      /* 老存档（状态栏功能之前生成的几轮）没有状态记录 —— 说清楚现在看到的是剧本的初始值 */
      if (director.story.rounds.length) {
        setTimeout(() => {
          toast('这个存档原有的几轮还没有状态栏记录，右上角先显示剧本设定的初始值；你写下下一段行动后就会刷新成当前状态。', 'warn', 7000);
        }, 1200);
      }
      return;
    }

    if (!labels.length) return;
    stage.setStatus(labels.map((l) => ({ label: l, value: '' })), { title: statusTitle() });
  }

  /** 真·调用导演模型，返回 {script, narration} */
  async function generateNext({ ins, answer }) {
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

    /* 此刻挂在玩家屏幕上的状态栏。两处都用它：
       一是模板变量 status（模型靠它知道时间地点余额）；
       二是**背景抓取的关键词文本** —— 状态栏里的「当前位置」往往写着
       「哥伦比亚 · 特里蒙 · 九区 · 停用园区」这种最准的场景描述，
       而模型自己的正文未必会写得这么规整。
       把它并进抓取文本，等于多给抓取器一份「现在到底在哪儿」的答案。 */
    const statusText = stage.getStatusRows().map((r) => `${r.label}：${r.value}`).join('\n');

    /* 插件可以往系统提示词后面接一段（比如「演出 CG」的触发规则）。
       插件关掉或没装时这里是空字符串，提示词一个字都不变。 */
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
        /* 开头的正文原先只被送进抓词条的 scan text，模型自己看不到它。
           这里把最近演出的正文原样塞进上下文（含手写开场的旁白与台词）。 */
        recent: (() => {
          const t = transcriptToText(runtime.transcript, 0);
          return t.length > 12000 ? t.slice(-12000) : t;
        })(),
        stage: stage.describeStage(),
        /* 此刻挂在玩家屏幕上的状态栏 —— 第一轮没有对话历史，模型全靠它才知道
           时间、地点、余额是什么，否则它会自己编一个（实测能跳一年多） */
        status: statusText,
        statusBar: formatStatusBarSpec(world),
        lore: pack.loreBody,
        cast: pack.castBody,
        sprites: availableNames('sprites').join('、'),
        /* 抓取文本 = 剧情正文 + 状态栏（位置/时间/身体状态都在里面） */
        backgrounds: withLabels(backgroundOptions(`${pack.contextText}\n${statusText}`).picked),
      },
      history: rounds.map((r) => ({ player: r.player, narration: r.narration, script: r.script, raw: r.raw })),
      historyLimit: Number(director.config.historyLimit) >= 0 ? Number(director.config.historyLimit) : 6,
      playerInput: answer,
      contextLimit: Number(director.config.contextLimit) || 0,
      outputReserve: Number(director.config.maxTokens) || 0,
    });
    const { messages, stats } = built;
    director.lastSystemText = built.systemText;

    const trimmedNote = stats.trimmed ? ` · 已裁到最近 ${stats.rounds} 轮` : '';
    const mockNote = director.config && director.config.mock ? '（模拟）' : '';
    stage.busy(
      `${mockNote}导演正在写这一段……`,
      `设定 ${pack.scan.stats.matched} 条 · 请求约 ${stats.tokens.toLocaleString()} tokens${trimmedNote}`
    );

    let res;
    const callModel = () => api.chat({
      messages,
      mockHints: {
        speakers: pack.castMatches.length ? pack.castMatches.map((m) => m.entry.title) : ['旁白'],
        sprites: availableNames('sprites').slice(0, 3),
        round: director.story.rounds.length + 1,
      },
    });
    /* 完全空的回复 —— 模型偶尔会返回一条 finish=stop 但一个字都没有的内容。
       实测十来轮就撞一次，代价是整整一轮白跑、还得玩家自己点重试。
       这里自动补一次。**只对「完全空」重试**：
       有内容但没写出脚本、或者被输出上限截断的，仍然把决定权交给玩家（下面那条分支）。 */
    const isBlank = (r) => !r || !String(r.raw == null ? '' : r.raw).trim();
    try {
      res = await callModel();
      if (isBlank(res)) {
        stage.busy(`${mockNote}模型回了一条空的，正在自动重试……`, '这种情况偶尔会出现，不用管它');
        res = await callModel();
        if (isBlank(res)) {
          stage.notice('模型连续两次都回空内容 —— 可能是接口那边的问题，过一会儿再试。', 'error');
        } else {
          stage.notice('刚才那条回复是空的，已经自动重试成功。', 'info');
        }
      }
    } catch (err) {
      stage.busyDone();
      const action = await stage.interlude({
        title: '这一段没能生成',
        message: err.message,
        detail: `世界：${world ? world.name : '（未绑定）'}\n本轮抓取：${pack.scan.stats.matched} 条设定\n请求体量：约 ${stats.tokens.toLocaleString()} tokens（上限 ${stats.contextLimit.toLocaleString()}）`,
        actions: [
          { id: 'retry', label: '重试', kind: 'primary' },
          { id: 'skip', label: '先跳过（用手写剧情继续）' },
        ],
      });
      if (action === 'retry') return generateNext({ ins, answer });
      return null;
    }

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
          `finishReason: ${res.finishReason || '（空）'}${res.usage ? `\nusage: prompt ${res.usage.prompt_tokens} / completion ${res.usage.completion_tokens}（思考 ${res.usage.completion_tokens_details?.reasoning_tokens || 0}）` : ''}\n\n` +
          String(res.raw || '').slice(0, 4000),
        actions: [
          { id: 'retry', label: '重试', kind: 'primary' },
          { id: 'copy', label: '复制原始回复' },
          { id: 'skip', label: '先跳过（用手写剧情继续）' },
        ],
      });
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
       放在 push 之前，改过的版本会一起写进存档，重放时也是同一张图。 */
    try {
      const nextScript = await runHook('beforePerform', {
        script: round.script,
        narration: round.narration,
        status: round.status,
        stage,
        save,
        world,
        roundNo: director.story.rounds.length + 1,
      });
      if (typeof nextScript === 'string' && nextScript.trim()) round.script = nextScript;
    } catch (err) {
      toast('插件处理剧本出了点问题：' + (err && err.message ? err.message : err), 'warn', 6000);
    }

    director.story.rounds.push(round);
    director.replayIndex = director.story.rounds.length;
    director.story.summary = nextSummary(director.story.summary, parsed.narration);
    applyStatusText(round.status);
    api
      .appendRound(save.id, round, director.story.summary, director.chatId)
      .then((res) => {
        // 第一次写入时服务器会顺手建一个存档，这里记下它的 id
        if (res && res.chatId) director.chatId = res.chatId;
      })
      .catch((err) => toast('剧情没写进磁盘：' + err.message, 'warn', 4000));

    return { script: round.script, narration: round.narration };
  }

  /* --------------------------------------------------------------- 舞台 */
  const stage = new VNStage(frame, {
    assets: assetsData,
    title: chapterTitle,
    hooks: {
      onExit: close,
      onRestart: restart,
      onBacklog: openBacklog,
      onSummary: openStory,
      onSaves: openSaves,
      onReport: openReport,
      onSpec: () => openSpec(),
      /* 插件可以往每次的输入框下面挂东西（比如「这一轮生成演出 CG」的勾选） */
      onInputUI: (el) => {
        for (const { api: pApi, fn } of pluginRoundOptions()) {
          try { fn(el, pApi); } catch (err) { console.warn("[plugin] 输入区选项出错：", err); }
        }
      },
    },
  });

  /* 模拟模式必须一眼看得见 —— 它不调用真实模型，回复是本地生成的固定示例 */
  if (director.ready && director.config.mock) {
    stage.setModeBadge('⚠ 模拟模式 · 没有调用真实模型', 'warn');
    setTimeout(() => {
      toast('当前是「模拟模式」：导演的回复是本地生成的示例，不会真的调用模型。到「导演接口」里关掉它。', 'warn', 6500);
    }, 900);
  }

  /* 这个存档已经有进度 → 快进把它演完，直接停在你要输入的地方 */
  if (director.story.rounds.length) {
    stage.setFastForward(true);
  }

  const runtime = new VNRuntime(program, stage, {
    onEvent: (evt) => {
      if (evt.type === RT_EVENT.STEP) stage.setProgress(evt.payload.pc, program.instructions.length);
      else if (evt.type === RT_EVENT.GENERATED && !evt.payload.replayed) {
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
      if (!director.ready) return null;
      return generateNext({ ins, answer });
    },
  });

  /* --------------------------------------------------------------- 键盘 */
  const onKey = (e) => {
    if (e.key === 'Escape') {
      if (reportPanel || backlogPanel) return; // 面板自己处理
      if (document.querySelector('.modal-root')) return;
      close();
    } else if (e.key.toLowerCase() === 'b') {
      openBacklog();
    } else if (e.key.toLowerCase() === 'p') {
      openReport();
    }
  };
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
    runtime
      .run()
      .catch((err) => {
        console.error(err);
        toast('演出过程中出错：' + err.message, 'error', 5000);
      });
  };

  start();

  return { root, stage, runtime, close, restart, program };
}

export default openPlayer;
