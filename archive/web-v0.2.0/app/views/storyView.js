/**
 * 首言 · 故事界面
 * ------------------------------------------------------------
 * 管理剧情存档（.vns 纯文本脚本）：
 *   列表 / 新建 / 导入 / 编辑（带实时语法校验）/ 删除 / 进入演出
 */

import { h, clear, toast, modal, confirmDialog, fmtSize, fmtRelative } from '../dom.js';
import { iconEl } from '../icons.js';
import { api } from '../api.js';
import { parseScript, summarizeProgram } from '../engine/parser.js';
import { setWorldInScript, worldNameOfProgram } from '../engine/world.js';
import { normalizeStatusBar, readInitialStatus, writeInitialStatus, mergeInitialStatus } from '../engine/status.js';
import { TEMPLATES } from '../engine/templates.js';

export function createStoryView(ctx) {
  const el = h('div', { class: 'view-inner' });
  const state = { saves: [], worlds: [], expanded: new Set(), loading: false, root: '', saveDir: '' };

  /* --------------------------------------------------------------- 头部 */
  el.appendChild(
    h('header', { class: 'page-head' },
      h('div', null,
        h('h2', { class: 'page-title' }, '故事'),
        h('p', { class: 'page-sub' }, '每一份存档就是一份纯文本剧情脚本。点开就能演出，也能直接交给模型继续写。')
      ),
      h('div', { class: 'head-actions' },
        h('button', { class: 'btn btn-primary', onclick: () => newStory() }, iconEl('plus'), '新建故事'),
        h('button', { class: 'btn', onclick: () => importFile() }, iconEl('upload'), '导入'),
        h('button', { class: 'btn', onclick: () => load(true) }, iconEl('refresh'), '刷新')
      )
    )
  );

  const pathBar = h('div', { class: 'path-bar' });
  el.appendChild(pathBar);

  const listHost = h('div', { class: 'row-list' });
  el.appendChild(listHost);

  const fileInput = h('input', { type: 'file', accept: '.vns,.txt', style: { display: 'none' } });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseScript(text);
      const name = parsed.meta.title || file.name.replace(/\.[^.]+$/, '');
      await api.writeSave(name, text, { create: true, overwrite: false });
      toast(`已导入「${name}」。`, 'ok');
      await load(true);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  el.appendChild(fileInput);

  /* --------------------------------------------------------------- 列表 */
  function renderList() {
    clear(listHost);
    if (state.loading) {
      listHost.appendChild(h('div', { class: 'empty' }, '正在读取存档……'));
      return;
    }
    if (!state.saves.length) {
      listHost.appendChild(
        h('div', { class: 'empty is-big' },
          h('div', { class: 'empty-ic' }, iconEl('script')),
          h('b', null, '还没有任何故事存档'),
          h('span', null, '点「新建故事」写第一段，或者把一份 .vns 脚本拖进来。'),
          h('button', { class: 'btn btn-primary', onclick: () => newStory() }, iconEl('plus'), '新建故事')
        )
      );
      return;
    }
    for (const save of state.saves) {
      listHost.appendChild(renderRow(save));
    }
  }

  function renderRow(save) {
    const canPlay = save.commands + save.dialogues > 0;
    const expanded = state.expanded.has(save.id);
    const detail = h('div', { class: ['story-saves', expanded ? 'is-open' : ''] });

    const expandBtn = h('button', {
      class: ['story-expand', expanded ? 'is-open' : ''],
      title: '展开存档',
      onclick: (e) => {
        e.stopPropagation();
        toggleExpand(save);
      },
    }, iconEl('down'));

    const row = h('div', { class: ['row', 'is-clickable', canPlay ? '' : 'is-muted'] },
      h('span', { class: 'row-ic' }, iconEl('script')),
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' },
          save.title,
          worldBadge(save),
          save.author ? h('span', { class: 'row-author' }, `／ ${save.author}`) : null
        ),
        h('div', { class: 'row-sub' }, save.preview || save.description || '（空脚本）'),
        h('div', { class: 'row-meta' },
          h('span', null, save.file),
          h('span', { class: 'dot-sep' }),
          h('span', null, `${save.dialogues} 句台词`),
          h('span', { class: 'dot-sep' }),
          h('span', null, `${save.commands} 条指令`),
          save.inputs ? h('span', { class: 'tag tag-accent' }, `${save.inputs} 个行动节点`) : null,
          h('span', { class: 'dot-sep' }),
          h('span', null, fmtSize(save.size)),
          h('span', { class: 'dot-sep' }),
          h('span', null, fmtRelative(save.mtime))
        )
      ),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn btn-sm btn-primary', onclick: (e) => { e.stopPropagation(); play(save); } }, iconEl('play'), '演出'),
        expandBtn,
        h('button', { class: 'btn btn-sm', onclick: (e) => { e.stopPropagation(); edit(save); } }, iconEl('edit'), '编辑'),
        h('button', { class: 'icon-btn is-danger', title: '删除', onclick: (e) => { e.stopPropagation(); remove(save); } }, iconEl('trash'))
      )
    );
    row.addEventListener('click', () => (canPlay ? play(save) : edit(save)));

    const wrap = h('div', { class: 'story-item', dataset: { saveId: save.id } }, row, detail);
    if (expanded) loadSavesInto(detail, save);
    return wrap;
  }

  /* --------------------------------------------------- 一个剧情下的多个存档 */

  async function toggleExpand(save) {
    const wrap = [...listHost.querySelectorAll('.story-item')].find((w) => w.dataset.saveId === save.id);
    const panel = wrap ? wrap.querySelector('.story-saves') : null;
    if (state.expanded.has(save.id)) {
      state.expanded.delete(save.id);
      panel?.classList.remove('is-open');
      wrap?.querySelector('.story-expand')?.classList.remove('is-open');
      return;
    }
    state.expanded.add(save.id);
    panel?.classList.add('is-open');
    wrap?.querySelector('.story-expand')?.classList.add('is-open');
    if (panel) await loadSavesInto(panel, save);
  }

  async function loadSavesInto(host, save) {
    if (!host) return;
    clear(host);
    host.appendChild(h('div', { class: 'story-saves-loading' }, '正在读取存档……'));
    let data = { chats: [], activeId: null };
    try {
      data = await api.listChats(save.id);
    } catch (err) {
      clear(host);
      host.appendChild(h('div', { class: 'empty is-error' }, err.message));
      return;
    }
    renderSaves(host, save, data);
  }

  function renderSaves(host, save, data) {
    clear(host);
    const chats = [...(data.chats || [])].sort((a, b) => b.at - a.at);

    host.appendChild(
      h('div', { class: 'story-saves-head' },
        h('span', null, chats.length ? `共 ${chats.length} 个存档` : '还没有存档'),
        h('span', { class: 'muted-text' }, '每个存档是独立的一条时间线，各自停在自己那一段')
      )
    );

    for (const chat of chats) {
      const isActive = chat.id === data.activeId;
      host.appendChild(
        h('div', { class: ['story-save', isActive ? 'is-active' : ''] },
          h('span', { class: 'story-save-ic' }, iconEl(isActive ? 'play' : 'script')),
          h('div', { class: 'story-save-main' },
            h('div', { class: 'story-save-title' },
              chat.name,
              isActive ? h('span', { class: 'tag tag-accent' }, '上次玩到这里') : null
            ),
            h('div', { class: 'story-save-sub' },
              h('span', null, `第 ${chat.roundCount} 段`),
              h('span', { class: 'dot-sep' }),
              h('span', null, fmtRelative(chat.at))
            ),
            chat.summaryTail ? h('div', { class: 'story-save-text' }, chat.summaryTail) : null
          ),
          h('div', { class: 'story-save-actions' },
            h('button', {
              class: 'btn btn-sm btn-primary',
              onclick: (e) => { e.stopPropagation(); play(save, chat.id); },
            }, iconEl('play'), isActive ? '继续' : '读取'),
            h('button', {
              class: 'icon-btn is-danger',
              title: '删除这个存档',
              onclick: (e) => { e.stopPropagation(); removeChat(save, chat); },
            }, iconEl('trash'))
          )
        )
      );
    }

    host.appendChild(
      h('button', {
        class: 'story-new-save',
        onclick: (e) => { e.stopPropagation(); createChatAndPlay(save); },
      }, iconEl('plus'), '新建存档（从这个故事的开头重新开始）')
    );
  }

  async function createChatAndPlay(save) {
    try {
      const res = await api.newChat(
        save.id,
        `存档 · ${new Date().toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
      );
      toast('新存档已建立，开演。', 'ok');
      play(save, res.chat.id);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function removeChat(save, chat) {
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
      const wrap = [...listHost.querySelectorAll('.story-item')].find((w) => w.dataset.saveId === save.id);
      if (wrap) await loadSavesInto(wrap.querySelector('.story-saves'), save);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  /* --------------------------------------------------------------- 世界绑定 */

  function worldBadge(save) {
    const name = String(save.world || '').trim();
    if (!name) {
      return h('button', {
        class: 'world-badge is-missing',
        title: '这个剧情还没有绑定世界——点这里选一个',
        onclick: (e) => {
          e.stopPropagation();
          bindWorld(save);
        },
      }, iconEl('world'), '未绑定世界');
    }
    const exists = state.worlds.some((w) => w.id === name || w.name === name);
    return h('button', {
      class: ['world-badge', exists ? '' : 'is-missing'],
      title: exists ? `世界：${name}（点击更换）` : `剧本声明的世界「${name}」还不存在`,
      onclick: (e) => {
        e.stopPropagation();
        bindWorld(save);
      },
    }, iconEl('world'), name);
  }

  async function bindWorld(save) {
    if (!state.worlds.length) {
      toast('还没有世界。先去「世界」页面建一个。', 'warn', 4200);
      if (ctx.router) ctx.router.goId('world');
      return;
    }
    const select = h('select', { class: 'input' },
      state.worlds.map((w) => h('option', { value: w.name }, w.name)));
    if (save.world) select.value = save.world;

    modal({
      title: `给「${save.title}」绑定世界`,
      subtitle: '会改写剧本里的 @meta world: 那一行；没有这一行就自动插入',
      width: '560px',
      content: h('div', { class: 'form' },
        h('label', null, h('span', null, '选择世界'), select),
        h('div', { class: 'notice-card' },
          h('span', { class: 'notice-ic' }, iconEl('help')),
          h('div', null,
            h('b', null, '世界决定这个故事能用什么'),
            h('p', null, '它规定了可以调用的素材与角色（因而决定哪些会发给 AI 接口），以及导演模型会读到哪本设定集。')
          )
        )
      ),
      actions: [
        { label: '取消' },
        {
          label: '绑定',
          kind: 'primary',
          onClick: async (close) => {
            try {
              const res = await api.readSave(save.id);
              const next = setWorldInScript(res.content, select.value);
              await api.writeSave(save.id, next);
              close();
              toast(`已绑定到「${select.value}」。`, 'ok');
              await load(true);
            } catch (err) {
              toast(err.message, 'error');
            }
          },
        },
      ],
    });
  }

  /* --------------------------------------------------------------- 操作 */
  async function play(save, chatId = null) {
    try {
      const res = await api.readSave(save.id);
      ctx.openPlayer(save ? { save: { ...save, content: res.content }, chatId } : null);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function edit(saveOrNull) {
    try {
      const save = saveOrNull;
      const res = save ? await api.readSave(save.id) : null;
      openEditor({ id: save?.id || null, content: res?.content || '', title: save?.title || '', ctx });
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function newStory() {
    if (!state.worlds.length) {
      toast('每个剧情都必须绑定一个世界——先去「世界」页面建一个。', 'warn', 4600);
      if (ctx.router) ctx.router.goId('world');
      return;
    }
    const titleInput = h('input', { class: 'input', placeholder: '例如：002 · 雨夜' });
    const worldSelect = h('select', { class: 'input' },
      state.worlds.map((w) => h('option', { value: w.name }, w.name)));
    let picked = 'prologue';
    const cards = h('div', { class: 'template-grid' });
    const renderCards = () => {
      clear(cards);
      for (const tpl of TEMPLATES) {
        cards.appendChild(
          h('button', {
            class: ['template-card', picked === tpl.id ? 'is-active' : ''],
            onclick: () => {
              picked = tpl.id;
              renderCards();
            },
          },
            h('b', null, tpl.label),
            h('span', null, tpl.desc)
          )
        );
      }
    };
    renderCards();

    modal({
      title: '新建故事',
      subtitle: '会立刻在 saves/ 目录下生成一份 .vns 文本脚本',
      width: '620px',
      content: h('div', { class: 'form' },
        h('label', null, h('span', null, '故事标题'), titleInput),
        h('label', null, h('span', null, '绑定世界（必须选一个）'), worldSelect),
        h('div', { class: 'form-block' },
          h('div', { class: 'form-block-head' }, h('span', null, '起始模板')),
          cards
        )
      ),
      actions: [
        { label: '取消' },
        {
          label: '创建并编辑',
          kind: 'primary',
          onClick: async (close) => {
            const title = titleInput.value.trim();
            if (!title) {
              toast('请先填一个标题。', 'warn');
              titleInput.focus();
              return;
            }
            const tpl = TEMPLATES.find((t) => t.id === picked) || TEMPLATES[0];
            const content = tpl.build(title, worldSelect.value);
            try {
              const res = await api.writeSave(title, content, { create: true, overwrite: false });
              close();
              toast('已创建。', 'ok');
              await load(true);
              openEditor({ id: res.id, content, title, ctx });
            } catch (err) {
              toast(err.message, 'error');
            }
          },
        },
      ],
    });
  }

  async function remove(save) {
    const yes = await confirmDialog({
      title: '删除故事存档',
      message: `确定删除「${save.title}」（${save.file}）吗？文件会从磁盘移除，无法撤销。`,
      okLabel: '删除',
      danger: true,
    });
    if (!yes) return;
    try {
      await api.deleteSave(save.id);
      toast('已删除。', 'ok');
      await load(true);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function load(force = false) {
    if (state.loading && !force) return;
    state.loading = true;
    renderList();
    try {
      const [saves, status, worlds] = await Promise.all([
        api.listSaves(),
        api.status().catch(() => null),
        api.listWorlds().catch(() => []),
      ]);
      state.saves = saves;
      state.worlds = worlds;
      ctx.worlds = worlds;
      state.loading = false;
      if (status) {
        state.root = status.root;
        state.saveDir = status.dirs?.saves || '';
        clear(pathBar);
        pathBar.appendChild(
          h('span', { class: 'path-bar-ic' }, iconEl('folder')),
          h('span', { class: 'path-bar-label' }, '存档目录'),
          h('code', { class: 'path-bar-path' }, state.saveDir || `${status.root}\\saves`),
          h('button', {
            class: 'icon-btn',
            title: '复制路径',
            onclick: () => {
              navigator.clipboard?.writeText(state.saveDir || status.root);
              toast('路径已复制。', 'ok');
            },
          }, iconEl('script'))
        );
      }
      renderList();
    } catch (err) {
      state.loading = false;
      clear(listHost);
      listHost.appendChild(h('div', { class: 'empty is-error' }, err.message));
    }
  }

  setTabInit();
  function setTabInit() {
    state.loading = true;
    renderList();
  }

  return {
    el,
    activate() {
      load(true);
    },
    refresh: () => load(true),
  };
}

/* ------------------------------------------------------------ 脚本编辑器 */

export function openEditor({ id = null, content = '', title = '', ctx = null } = {}) {
  const ta = h('textarea', { class: 'editor-textarea', spellcheck: 'false', wrap: 'off' });
  ta.value = content;

  const statsBar = h('div', { class: 'editor-stats' });
  const warnBox = h('div', { class: 'editor-warnings' });
  let timer = null;

  const refresh = () => {
    const program = parseScript(ta.value);
    const s = program.stats;
    clear(statsBar);
    statsBar.appendChild(h('span', { class: 'chip' }, `${s.instructions} 条指令`));
    statsBar.appendChild(h('span', { class: 'chip' }, `${s.dialogues} 句台词`));
    statsBar.appendChild(h('span', { class: 'chip' }, `${program.labels.size} 个标签`));
    statsBar.appendChild(
      program.warnings.length
        ? h('span', { class: 'chip chip-warn' }, `${program.warnings.length} 条警告`)
        : h('span', { class: 'chip chip-ok' }, '没有发现问题')
    );

    clear(warnBox);
    for (const w of program.warnings.slice(0, 40)) {
      warnBox.appendChild(
        h('button', {
          class: 'editor-warning',
          onclick: () => selectLine(ta, w.line),
        },
          h('code', null, w.line ? `第 ${w.line} 行` : '全局'),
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

  const nameInput = h('input', { class: 'input input-sm', value: id || title || '', placeholder: '存档文件名（不含扩展名）' });

  /* ------------------------------------------------- 侧栏：语法检查 / 状态栏 */
  const sideHost = h('div', { class: 'editor-side-body' });
  const sideTabs = h('div', { class: 'editor-side-tabs' });
  let sideTab = 'warn';

  const renderSide = () => {
    clear(sideTabs);
    for (const t of [
      { id: 'warn', label: '语法检查' },
      { id: 'status', label: '初始状态栏' },
    ]) {
      sideTabs.appendChild(
        h('button', {
          class: ['editor-side-tab', sideTab === t.id ? 'is-active' : ''],
          onclick: () => {
            sideTab = t.id;
            renderSide();
          },
        }, t.label)
      );
    }
    clear(sideHost);
    if (sideTab === 'warn') renderWarnSide();
    else renderStatusSide();
  };

  const renderWarnSide = () => {
    sideHost.appendChild(warnBox);
  };

  const body = h('div', { class: 'editor' },
    h('div', { class: 'editor-bar' },
      h('span', { class: 'editor-bar-label' }, '存档名'),
      nameInput,
      statsBar
    ),
    h('div', { class: 'editor-split' },
      ta,
      h('aside', { class: 'editor-side' },
        sideTabs,
        sideHost
      )
    )
  );

  /* ------------------------------------------- 初始状态栏（侧栏第二页） */

  let statusRows = [];      // [{label, value}]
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

  const statusHint = (text) =>
    h('div', { class: 'editor-status-note' }, text);

  async function renderStatusSide() {
    const world = scriptWorld();
    if (!world) {
      sideHost.appendChild(
        statusHint('这个脚本还没有绑定世界。在开头写一行 @meta world: <世界名>，这个世界配置的状态栏栏目才会出现在这里。')
      );
      return;
    }

    sideHost.appendChild(
      h('div', { class: 'editor-status-world' },
        h('span', null, '世界'),
        h('b', null, world)
      )
    );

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
      sideHost.appendChild(
        statusHint(`「${world}」还没有配置状态栏栏目。到「世界 → ${world} → 状态栏」里加几栏，这里就会出现对应的输入框。`)
      );
      return;
    }

    statusRows = mergeInitialStatus(sb.fields.map((f) => f.label), readInitialStatus(ta.value).fields);

    sideHost.appendChild(
      h('p', { class: 'editor-status-intro' },
        '填在这里的值会写成剧本开头的 @status 行。开演第一秒状态栏就是这些内容，不用等模型第一次回复。')
    );

    for (const row of statusRows) {
      const input = h('input', {
        class: 'input input-sm',
        value: row.value,
        placeholder: sb.fields.find((f) => f.label === row.label)?.prompt || '',
        oninput: (e) => {
          row.value = e.target.value;
          commitStatus();
        },
      });
      sideHost.appendChild(
        h('label', { class: 'editor-status-row' },
          h('span', { class: 'editor-status-key' }, row.label),
          input
        )
      );
    }

    sideHost.appendChild(
      h('div', { class: 'editor-status-actions' },
        h('button', {
          class: 'btn btn-sm',
          onclick: () => {
            for (const row of statusRows) row.value = '';
            commitStatus();
            renderSide();
          },
        }, '全部清空'),
        h('button', {
          class: 'btn btn-sm',
          onclick: () => {
            commitStatus();
            toast('初始状态栏已写进剧本的开头。', 'ok');
          },
        }, '只看不改也是好的')
      )
    );
  }

  renderSide();

  const save = async (close, { asNew = false } = {}) => {
    let name;
    if (asNew) {
      const answer = window.prompt('另存为（输入新的存档名）', nameInput.value || '未命名');
      if (answer == null) return null; // 玩家取消了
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
      toast(asNew ? '已另存为新存档。' : '已保存。', 'ok');
      return res.id;
    } catch (err) {
      toast(err.message, 'error');
      return null;
    }
  };

  const m = modal({
    title: title ? `编辑 · ${title}` : '编辑剧情脚本',
    subtitle: '右侧会实时做语法检查；警告不会阻止播放，但值得看一眼。Ctrl + S 保存',
    width: '1080px',
    content: body,
    actions: [
      { label: '关闭' },
      {
        label: '另存为',
        onClick: async () => {
          await save(null, { asNew: true });
        },
      },
      {
        label: '播放',
        onClick: async (close) => {
          const newId = await save(close);
          if (!newId) return;
          const program = parseScript(ta.value);
          if (!program.instructions.length) {
            toast('脚本是空的，没法播放。', 'warn');
            return;
          }
          close();
          if (ctx && typeof ctx.openPlayer === 'function') {
            ctx.openPlayer({ save: { id: newId, title: program.meta.title || newId, content: ta.value } });
          } else {
            toast('已保存。关闭编辑器后可以从列表里播放。', 'ok');
          }
        },
      },
      { label: '保存', kind: 'primary', onClick: async (close) => { await save(close); } },
    ],
  });

  m.el.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save(null);
    }
  });

  setTimeout(() => ta.focus(), 120);
  return m;
}

/** 把光标移到指定行并选中 */
function selectLine(ta, lineNo) {
  if (!lineNo) return;
  const lines = ta.value.split('\n');
  let offset = 0;
  for (let i = 0; i < Math.min(lineNo - 1, lines.length); i++) offset += lines[i].length + 1;
  const end = offset + (lines[lineNo - 1]?.length || 0);
  ta.focus();
  ta.setSelectionRange(offset, end);
  // 粗略滚动到该行
  const lineHeight = ta.scrollHeight / Math.max(1, lines.length);
  ta.scrollTop = Math.max(0, (lineNo - 4) * lineHeight);
}

export default createStoryView;
