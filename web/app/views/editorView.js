/**
 * 首言 · 剧本编辑器
 * ------------------------------------------------------------
 * 一个弹窗里的「左文本、右检查」编辑器：
 *   · 左侧直接改 .vns 原文，右侧实时做语法检查（点警告跳到那一行）
 *   · 「初始状态栏」把世界绑定的栏目变成开头的 @status 行，开演第一秒就有状态
 *   · 「格式速查」就地查指令，不用关掉编辑器
 * Ctrl + S 保存；「播放」= 先存再演。
 */

import { h, clear, toast, modal, confirmDialog, promptDialog } from '../core/dom.js';
import { btn, chip } from '../core/kit.js';
import { api } from '../core/api.js';
import { parseScript } from '../engine/parser.js';
import { worldNameOfProgram } from '../engine/world.js';
import { normalizeStatusBar, readInitialStatus, writeInitialStatus, mergeInitialStatus } from '../engine/status.js';
import { createSpecView } from './specView.js';

/** 把光标移到指定行并选中 */
function selectLine(ta, lineNo) {
  if (!lineNo) return;
  const lines = ta.value.split('\n');
  let offset = 0;
  for (let i = 0; i < Math.min(lineNo - 1, lines.length); i++) offset += lines[i].length + 1;
  const end = offset + ((lines[lineNo - 1] || '').length || 0);
  ta.focus();
  ta.setSelectionRange(offset, end);
  const lineHeight = ta.scrollHeight / Math.max(1, lines.length);
  ta.scrollTop = Math.max(0, (lineNo - 4) * lineHeight);
}

/**
 * @param {object} o
 * @param {string|null} [o.id]      存档 id（文件名）；null = 新建
 * @param {string} [o.content]      初始内容
 * @param {string} [o.title]        标题（只用于弹窗标题）
 * @param {Function} [o.onSaved]    保存成功后回调（参数是存档 id）
 * @param {Function} [o.onPlay]     点「播放」并保存成功后回调（参数是存档 id）
 */
export function openEditor({ id = null, content = '', title = '', onSaved = null, onPlay = null } = {}) {
  const ta = h('textarea', { class: 'ak-textarea ak-textarea--mono ak-editor__ta', spellcheck: 'false', wrap: 'off' });
  ta.value = content;

  const statsBar = h('div', { class: 'ak-editor__stats' });
  const warnBox = h('div', { class: 'ak-editor__warns' });
  let timer = null;
  let program = null;

  const refresh = () => {
    program = parseScript(ta.value);
    const s = program.stats;
    clear(statsBar);
    statsBar.append(
      chip(`${s.instructions} 条指令`),
      chip(`${s.dialogues} 句台词`),
      chip(`${program.labels.size} 个标签`),
      program.warnings.length ? chip(`${program.warnings.length} 条警告`, 'warn') : chip('没有发现问题', 'ok')
    );

    clear(warnBox);
    if (!program.warnings.length) {
      warnBox.appendChild(h('div', { class: 'ak-editor__ok' }, '语法检查通过。警告不会阻止播放，但值得看一眼。'));
      return;
    }
    for (const w of program.warnings.slice(0, 60)) {
      warnBox.appendChild(
        h('button', {
          class: 'ak-editor__warn',
          type: 'button',
          onclick: () => selectLine(ta, w.line),
        },
          h('code', { class: 'ak-code' }, w.line ? `第 ${w.line} 行` : '全局'),
          h('span', null, w.message),
          w.text ? h('em', null, w.text) : null
        )
      );
    }
  };

  ta.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(refresh, 200);
  });
  refresh();

  const nameInput = h('input', { class: 'ak-input ak-input--sm', value: id || title || '', placeholder: '存档文件名（含 .vns）' });

  /* 上次落盘时的样子；和现在不一样就算「没保存」 */
  let savedText = content;
  let savedName = (nameInput.value || '').trim();
  const isDirty = () => ta.value !== savedText || (nameInput.value || '').trim() !== savedName;
  const onBeforeUnload = (e) => {
    if (!isDirty()) return;
    e.preventDefault();
    e.returnValue = '';
  };
  window.addEventListener('beforeunload', onBeforeUnload);
  const confirmDiscard = () =>
    isDirty()
      ? confirmDialog({
          title: '没保存的改动',
          message: '脚本有改动还没保存，关掉编辑器就丢了。',
          okLabel: '放弃改动',
          cancelLabel: '继续编辑',
          danger: true,
        })
      : true;

  /* --------------------------------------------------- 右侧：三个小页签 */
  const sideHost = h('div', { class: 'ak-editor__side-body' });
  const sideTabs = h('div', { class: 'ak-tabs' });
  let sideTab = 'warn';

  const renderSide = () => {
    clear(sideTabs);
    for (const t of [
      { id: 'warn', label: '语法检查' },
      { id: 'status', label: '初始状态栏' },
      { id: 'spec', label: '格式速查' },
    ]) {
      sideTabs.appendChild(
        h('button', {
          class: ['ak-tab', sideTab === t.id ? 'is-active' : ''],
          type: 'button',
          onclick: () => {
            sideTab = t.id;
            renderSide();
          },
        }, t.label)
      );
    }
    clear(sideHost);
    if (sideTab === 'warn') sideHost.appendChild(warnBox);
    else if (sideTab === 'spec') sideHost.appendChild(createSpecView().el);
    else renderStatusSide();
  };

  /* ------------------------------------------- 初始状态栏（右侧第二页） */

  let statusRows = [];
  let statusLoading = false;

  const scriptWorld = () => worldNameOfProgram(parseScript(ta.value));

  const commitStatus = () => {
    const next = writeInitialStatus(ta.value, statusRows);
    if (next !== ta.value) {
      const scroll = ta.scrollTop;
      ta.value = next;
      ta.scrollTop = scroll;
      refresh();
    }
  };

  const statusHint = (text) => h('div', { class: 'ak-editor__note' }, text);

  async function renderStatusSide() {
    const world = scriptWorld();
    if (!world) {
      sideHost.appendChild(statusHint('这个脚本还没有绑定世界。在开头写一行 @meta world: <世界名>，这个世界配置的状态栏栏目才会出现在这里。'));
      return;
    }

    sideHost.appendChild(h('div', { class: 'ak-kv' }, h('span', null, '世界'), h('b', null, world)));

    if (statusLoading) {
      sideHost.appendChild(statusHint('正在读取这个世界的状态栏栏目……'));
      return;
    }

    let sb = null;
    try {
      const res = await api.readWorld(world);
      if (scriptWorld() !== world) return; // 期间玩家改了世界名，作废
      sb = normalizeStatusBar(res && res.world && res.world.statusBar);
    } catch (err) {
      sideHost.appendChild(statusHint(`读取世界失败：${err.message}`));
      return;
    }

    if (!sb.enabled || !sb.fields.length) {
      sideHost.appendChild(statusHint(`「${world}」还没有配置状态栏栏目。到「世界 → ${world} → 状态栏」里加几栏，这里就会出现对应的输入框。`));
      return;
    }

    statusRows = mergeInitialStatus(sb.fields.map((f) => f.label), readInitialStatus(ta.value).fields);

    sideHost.appendChild(
      h('p', { class: 'ak-editor__note' }, '填在这里的值会写成剧本开头的 @status 行。开演第一秒状态栏就是这些内容，不用等模型第一次回复。')
    );

    for (const row of statusRows) {
      const input = h('input', {
        class: 'ak-input ak-input--sm',
        value: row.value,
        placeholder: (sb.fields.find((f) => f.label === row.label) || {}).prompt || '',
        oninput: (e) => {
          row.value = e.target.value;
          commitStatus();
        },
      });
      sideHost.appendChild(
        h('label', { class: 'ak-editor__status-row' },
          h('span', null, row.label),
          input
        )
      );
    }

    sideHost.appendChild(
      h('div', { class: 'ak-rowflex', style: { 'margin-top': '10px' } },
        btn({
          label: '全部清空',
          size: 'sm',
          kind: 'line',
          onClick: () => {
            for (const row of statusRows) row.value = '';
            commitStatus();
            renderSide();
          },
        }),
        btn({
          label: '写进剧本',
          size: 'sm',
          kind: 'line',
          onClick: () => {
            commitStatus();
            toast('初始状态栏已写进剧本的开头。', 'ok');
          },
        })
      )
    );
  }

  renderSide();

  /* --------------------------------------------------------------- 保存 */
  const save = async ({ asNew = false } = {}) => {
    let name;
    if (asNew) {
      const answer = await promptDialog({
        title: '另存为',
        label: '新的存档名',
        value: (nameInput.value || '未命名').replace(/\.vns$/i, ''),
        placeholder: '不含扩展名也可以',
        okLabel: '另存为',
      });
      if (answer == null) return null;
      name = answer.trim();
    } else {
      name = (nameInput.value || '').trim();
    }
    if (!name) {
      toast('存档名不能为空。', 'warn');
      return null;
    }
    try {
      const res = await api.writeSave(name, ta.value, { create: asNew, overwrite: !asNew });
      nameInput.value = res.id;
      savedText = ta.value;
      savedName = (res.id || '').trim();
      toast(asNew ? '已另存为新存档。' : '已保存。', 'ok');
      if (onSaved) onSaved(res.id);
      return res.id;
    } catch (err) {
      toast(err.message, 'error');
      return null;
    }
  };

  const body = h('div', { class: 'ak-editor' },
    h('div', { class: 'ak-editor__bar' },
      h('span', { class: 'ak-editor__bar-label' }, '存档名'),
      nameInput,
      h('div', { class: 'ak-spacer' }),
      statsBar
    ),
    h('div', { class: 'ak-editor__split' },
      ta,
      h('aside', { class: 'ak-editor__side' }, sideTabs, sideHost)
    )
  );

  const m = modal({
    title: title ? `编辑 · ${title}` : '编辑剧情脚本',
    subtitle: '右侧会实时做语法检查；警告不会阻止播放，但值得看一眼。Ctrl + S 保存',
    width: '1120px',
    content: body,
    beforeClose: confirmDiscard,
    onClose: () => window.removeEventListener('beforeunload', onBeforeUnload),
    actions: [
      { label: '关闭', kind: 'line' },
      { label: '另存为', kind: 'line', onClick: async () => { await save({ asNew: true }); } },
      {
        label: '播放',
        kind: 'line',
        onClick: async (close) => {
          const newId = await save();
          if (!newId) return;
          const p = parseScript(ta.value);
          if (!p.instructions.length) {
            toast('脚本是空的，没法播放。', 'warn');
            return;
          }
          close();
          if (onPlay) onPlay(newId);
          else toast('已保存。关闭编辑器后可以从列表里播放。', 'ok');
        },
      },
      { label: '保存', kind: 'primary', onClick: async () => { await save(); } },
    ],
  });

  m.el.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save();
    }
  });

  setTimeout(() => ta.focus(), 120);
  return m;
}

export default openEditor;
