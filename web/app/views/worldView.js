/**
 * 首言 · 世界界面
 * ------------------------------------------------------------
 * 一个「世界」是一整套预设，包含三部分：
 *   1. 世界资源 —— 允许被这个世界的故事调用的背景 / 立绘 / 音频
 *   2. 世界角色 —— 允许被调用的角色卡
 *   3. 世界书   —— 一本按触发词抓取的设定集（给导演模型看的那本）
 *
 * 剧情与世界的关系写在剧本自己身上：`@meta world: <世界名>`。
 */

import { h, clear, toast, modal, confirmDialog } from '../dom.js';
import { settingsSections as pluginSettingsSections } from '../plugins.js';
import { iconEl } from '../icons.js';
import { api } from '../api.js';
import { normalizeWorld } from '../engine/world.js';
import { normalizeStatusBar, formatStatusBarSpec, sampleStatusFields } from '../engine/status.js';
import { scanLorebook, formatLoreForPrompt, normalizeEntry, DEFAULT_LORE_SETTINGS } from '../engine/lore.js';

const TABS = [
  { id: 'resources', label: '世界资源', icon: 'background', hint: '这个世界允许调用的背景与立绘。允许的才会被发给 AI 接口。' },
  { id: 'cast', label: '世界角色', icon: 'card', hint: '这个世界允许调用的角色卡。' },
  { id: 'status', label: '状态栏', icon: 'list', hint: '世界里「随时查得到」的那几栏数据——姓名、时间、位置、身体、金钱……模型每一轮都必须完整输出一遍。' },
  { id: 'lore', label: '世界书', icon: 'script', hint: '一本按触发词抓取的设定集——导演模型只会在剧情提到时才翻到对应的那几页。' },
  { id: 'settings', label: '抓取设置', icon: 'gear', hint: '扫描范围、递归层数与注入预算。' },
];

export function createWorldView(ctx) {
  const el = h('div', { class: 'view-inner' });
  const state = {
    worlds: [],
    currentId: null,
    world: null,
    lorebook: { entries: [] },
    assets: { backgrounds: [], sprites: [], characters: [], audio: [] },
    tab: 'resources',
    loading: false,
    saving: false,
    saveTimer: null,
    scratch: { text: '', result: null },
    /* 世界书列表的分页与搜索 */
    lorePage: 1,
    loreQuery: '',
    /* 素材勾选器各记一份搜索词，切来切去不会丢 */
    pickQuery: { backgrounds: '', sprites: '', audio: '' },
  };

  /* ------------------------------------------------------------------ 头部 */
  el.appendChild(
    h('header', { class: 'page-head' },
      h('div', null,
        h('h2', { class: 'page-title' }, '世界'),
        h('p', { class: 'page-sub' }, '每个剧情必须绑定一个世界。世界决定这个故事能用哪些素材、哪些角色，以及导演模型会读到哪本设定集。')
      ),
      h('div', { class: 'head-actions' },
        h('button', { class: 'btn btn-primary', onclick: () => openNewWorld() }, iconEl('plus'), '新建世界'),
        h('button', { class: 'btn', onclick: () => load(true) }, iconEl('refresh'), '刷新')
      )
    )
  );

  const layout = h('div', { class: 'world-layout' });
  const listHost = h('aside', { class: 'world-list' });
  const detailHost = h('section', { class: 'world-detail' });
  layout.appendChild(listHost);
  layout.appendChild(detailHost);
  el.appendChild(layout);

  /* ================================================================== 列表 */

  function renderList() {
    clear(listHost);
    listHost.appendChild(h('div', { class: 'world-list-head' }, `共 ${state.worlds.length} 个世界`));

    if (state.loading && !state.worlds.length) {
      listHost.appendChild(h('div', { class: 'empty' }, '正在读取……'));
      return;
    }
    if (!state.worlds.length) {
      listHost.appendChild(h('div', { class: 'empty' }, '还没有世界。先建一个。'));
      return;
    }
    for (const w of state.worlds) {
      const active = w.id === state.currentId;
      listHost.appendChild(
        h('button', {
          class: ['world-item', active ? 'is-active' : ''],
          onclick: () => selectWorld(w.id),
        },
          h('span', { class: 'world-item-ic' }, iconEl('world')),
          h('div', { class: 'world-item-main' },
            h('div', { class: 'world-item-title' }, w.name),
            h('div', { class: 'world-item-sub' },
              `${w.enabledEntries}/${w.entries} 条词条`,
              h('span', { class: 'dot-sep' }),
              w.resources < 0 ? '素材全库' : `素材 ${w.resources}`,
              h('span', { class: 'dot-sep' }),
              w.cast < 0 ? '角色全库' : `角色 ${w.cast}`
            )
          ),
          h('span', { class: 'world-item-arrow' }, iconEl('chevron'))
        )
      );
    }
  }

  /* ================================================================== 详情 */

  function renderDetail() {
    clear(detailHost);
    if (!state.world) {
      detailHost.appendChild(
        h('div', { class: 'empty is-big' },
          h('div', { class: 'empty-ic' }, iconEl('world')),
          h('b', null, '选一个世界，或者新建一个'),
          h('span', null, '世界是这个系统的地基：它规定了故事能用什么、导演模型该读什么。')
        )
      );
      return;
    }

    const w = state.world;

    /* --- 标题栏 --- */
    detailHost.appendChild(
      h('header', { class: 'world-head' },
        h('div', { class: 'world-head-main' },
          h('h3', { class: 'world-name' }, w.name),
          h('p', { class: 'world-desc' }, w.description || '（还没有写简介）')
        ),
        h('div', { class: 'world-head-actions' },
          h('span', { class: ['save-chip', state.saving ? 'is-saving' : ''] }, state.saving ? '保存中…' : '已自动保存'),
          h('button', { class: 'icon-btn', title: '重命名', onclick: () => renameWorld() }, iconEl('edit')),
          h('button', { class: 'icon-btn is-danger', title: '删除世界', onclick: () => removeWorld() }, iconEl('trash'))
        )
      )
    );

    /* --- 子选项 --- */
    const idx = TABS.findIndex((t) => t.id === state.tab);
    const indicator = h('div', { class: 'subtab-indicator', style: { transform: `translateX(${Math.max(0, idx) * 100}%)`, width: `calc((100% - 12px) / ${TABS.length})` } });
    const tabs = h('div', { class: 'subtabs subtabs-wide' }, indicator);
    TABS.forEach((t, i) => {
      tabs.appendChild(
        h('button', {
          class: ['subtab', i === idx ? 'is-active' : ''],
          onclick: () => {
            state.tab = t.id;
            renderDetail();
          },
        }, h('span', { class: 'subtab-ic' }, iconEl(t.icon)), t.label)
      );
    });
    detailHost.appendChild(tabs);
    detailHost.appendChild(h('p', { class: 'tab-hint' }, TABS.find((t) => t.id === state.tab)?.hint || ''));

    /* --- 内容 --- */
    const body = h('div', { class: 'world-body' });
    detailHost.appendChild(body);
    if (state.tab === 'resources') renderResources(body);
    else if (state.tab === 'cast') renderCast(body);
    else if (state.tab === 'status') renderStatus(body);
    else if (state.tab === 'lore') renderLore(body);
    else renderSettings(body);
  }

  /* ------------------------------------------------------------ 世界资源 */

  function renderResources(host) {
    const res = state.world.resources;
    host.appendChild(modeSwitch(res.mode, (mode) => {
      res.mode = mode;
      if (mode === 'list') {
        // 从「全库」切到「清单」时，先把当前全库都勾上，再让用户去取消
        if (!res.backgrounds.length) res.backgrounds = state.assets.backgrounds.map((f) => f.name);
        if (!res.sprites.length) res.sprites = state.assets.sprites.map((f) => f.name);
      }
      scheduleSave();
      renderDetail();
    }, '允许调用全部素材', '只允许清单内的素材'));

    if (res.mode === 'all') {
      host.appendChild(
        h('div', { class: 'notice-card' },
          h('span', { class: 'notice-ic' }, iconEl('help')),
          h('div', null,
            h('b', null, '当前：全库可用'),
            h('p', null, '这个故事可以把 assets/ 里的任何素材发给 AI 接口调用。想让某个世界收窄范围（比如只用一个题材的画风），改成「只允许清单内的素材」再勾选。')
          )
        )
      );
      return;
    }

    host.appendChild(assetPicker('背景图', 'backgrounds', state.assets.backgrounds, res));
    host.appendChild(assetPicker('立绘', 'sprites', state.assets.sprites, res));
  }

  /**
   * 素材勾选器。
   *
   * 素材库上千张，所以这里必须能搜、能批量收窄 —— 否则「只允许清单内的素材」
   * 就是个摆设：1026 张卡片铺一屏，人根本挑不动。
   *
   * 搜索框是**常驻元素**（输入时只重画网格，绝不重建输入框），中文输入法才不会被打断。
   * 点单个卡片也只重画网格，所以滚动位置不会跳。
   */
  function assetPicker(title, kind, files, res) {
    const RENDER_CAP = 180;
    const selectedOf = () => new Set(res[kind] || []);
    const grid = h('div', { class: 'pick-grid' });
    const count = h('span', { class: 'picker-count' });

    const search = h('input', {
      class: 'input picker-search',
      type: 'search',
      value: state.pickQuery[kind] || '',
      placeholder: `搜${title}的名字，例如「霓虹 夜晚」「卡西米尔」……（空格 = 全部命中）`,
    });

    const matches = () => {
      const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (!terms.length) return files;
      return files.filter((f) => {
        const hay = f.name.toLowerCase();
        return terms.every((t) => hay.includes(t));
      });
    };

    function paint() {
      const shown = matches();
      const sel = selectedOf();
      const isSearching = search.value.trim().length > 0;

      clear(count);
      count.appendChild(h('b', null, `已选 ${sel.size}`));
      count.appendChild(h('span', null, ` / 共 ${files.length}`));
      if (isSearching) count.appendChild(h('span', { class: 'is-hit' }, ` · 命中 ${shown.length}`));

      clear(grid);
      const slice = shown.slice(0, RENDER_CAP);
      for (const f of slice) {
        const on = sel.has(f.name);
        grid.appendChild(
          h('button', {
            class: ['pick-card', on ? 'is-on' : ''],
            onclick: () => {
              const set = new Set(res[kind] || []);
              if (set.has(f.name)) set.delete(f.name);
              else set.add(f.name);
              res[kind] = [...set];
              scheduleSave();
              paint(); // 只重画网格：滚动位置不跳，输入法也不受影响
            },
          },
            h('span', { class: 'pick-thumb' }, kind === 'audio' ? h('span', { class: 'pick-thumb-ph' }, '♪') : h('img', { src: f.url, alt: f.name, loading: 'lazy' })),
            h('span', { class: 'pick-name', title: f.name }, f.name.replace(/\.[^.]+$/, '')),
            h('span', { class: 'pick-check' }, iconEl(on ? 'check' : 'plus'))
          )
        );
      }
      if (shown.length > RENDER_CAP) {
        grid.appendChild(
          h('div', { class: 'pick-more' }, `只画了前 ${RENDER_CAP} 张，还有 ${shown.length - RENDER_CAP} 张 —— 用上面的搜索缩小范围`)
        );
      }
      if (!shown.length) grid.appendChild(h('div', { class: 'empty' }, `没有匹配「${search.value}」的${title}。`));
    }

    /* 中文输入法：组词期间不重画 */
    let composing = false;
    search.addEventListener('compositionstart', () => { composing = true; });
    search.addEventListener('compositionend', () => {
      composing = false;
      state.pickQuery[kind] = search.value;
      paint();
    });
    search.addEventListener('input', (e) => {
      state.pickQuery[kind] = search.value;
      if (composing || e.isComposing) return;
      paint();
    });

    /** 批量改选：只动命中的那些，别的不碰 */
    const bulk = (mode) => {
      const names = matches().map((f) => f.name);
      const set = selectedOf();
      if (mode === 'only') {
        res[kind] = [...new Set(names)];
      } else {
        for (const n of names) {
          if (mode === 'add') set.add(n);
          else set.delete(n);
        }
        res[kind] = [...set];
      }
      scheduleSave();
      paint();
    };

    const block = h('div', { class: 'picker-block' },
      h('div', { class: 'picker-head' },
        h('span', { class: 'picker-title' }, title),
        search,
        count
      ),
      h('div', { class: 'picker-actions picker-actions-wide' },
        h('button', { class: 'btn btn-sm', onclick: () => bulk('add') }, '选中这些'),
        h('button', { class: 'btn btn-sm', onclick: () => bulk('remove') }, '取消这些'),
        h('button', { class: 'btn btn-sm btn-primary', title: '把清单直接换成当前命中的这些，一步收窄', onclick: () => bulk('only') }, '只保留这些'),
        h('span', { class: 'picker-spacer' }),
        h('button', { class: 'btn btn-sm', onclick: () => { res[kind] = files.map((f) => f.name); scheduleSave(); paint(); } }, '全选'),
        h('button', { class: 'btn btn-sm', onclick: () => { res[kind] = []; scheduleSave(); paint(); } }, '全不选')
      )
    );

    if (!files.length) {
      block.appendChild(h('div', { class: 'empty' }, `素材库里还没有${title}，先去「角色与素材」导入。`));
      return block;
    }
    block.appendChild(grid);
    paint();
    return block;
  }

  /* ------------------------------------------------------------ 世界角色 */

  function renderCast(host) {
    const cast = state.world.characters;
    host.appendChild(modeSwitch(cast.mode, (mode) => {
      cast.mode = mode;
      if (mode === 'list' && !cast.cards.length) cast.cards = state.assets.characters.map((c) => c.name);
      scheduleSave();
      renderDetail();
    }, '允许调用全部角色', '只允许清单内的角色'));

    if (cast.mode === 'all') {
      host.appendChild(
        h('div', { class: 'notice-card' },
          h('span', { class: 'notice-ic' }, iconEl('help')),
          h('div', null,
            h('b', null, '当前：全库可用'),
            h('p', null, '所有角色卡都可以在这个世界的故事里出现。')
          )
        )
      );
      return;
    }

    const cards = state.assets.characters || [];
    if (!cards.length) {
      host.appendChild(h('div', { class: 'empty' }, '还没有角色卡，先去「角色与素材 → 角色卡」建几张。'));
      return;
    }
    const list = h('div', { class: 'row-list' });
    for (const card of cards) {
      const on = (cast.cards || []).includes(card.name);
      list.appendChild(
        h('div', { class: ['row', 'is-clickable', on ? 'is-picked' : ''] },
          h('span', { class: 'row-ic', style: { background: card.color || '#f2f3f7', color: '#fff' } },
            h('b', { class: 'row-initial' }, (card.displayName || card.id || '?').slice(0, 1))),
          h('div', { class: 'row-main' },
            h('div', { class: 'row-title' }, card.displayName || card.id, h('code', { class: 'inline-code' }, card.name)),
            h('div', { class: 'row-sub' }, card.description || '（没有填写简介）')
          ),
          h('span', { class: ['pick-toggle', on ? 'is-on' : ''] }, iconEl(on ? 'check' : 'plus'))
        )
      );
      list.lastChild.addEventListener('click', () => {
        const set = new Set(cast.cards || []);
        if (set.has(card.name)) set.delete(card.name);
        else set.add(card.name);
        cast.cards = [...set];
        scheduleSave();
        renderDetail();
      });
    }
    host.appendChild(list);
  }

  /* -------------------------------------------------------------- 状态栏 */

  /**
   * 状态栏 = 世界里「随时查得到」的那几栏。
   *
   * 这里编辑的是**栏目表**：每一栏一个名字 + 一句「模型该往这一栏写什么」。
   * 这张表会被塞进发给导演模型的上下文里，并要求它每一轮都完整输出一遍；
   * 玩家在游戏里看到的是右上角那个可折叠的面板。
   */
  function renderStatus(host) {
    const sb = normalizeStatusBar(state.world.statusBar);
    state.world.statusBar = sb;
    if (!Array.isArray(sb.fields)) sb.fields = [];

    host.appendChild(
      modeSwitch(sb.enabled ? 'list' : 'all', (mode) => {
        sb.enabled = mode === 'list';
        if (sb.enabled && !sb.fields.length) sb.fields = sampleStatusFields();
        scheduleSave();
        renderDetail();
      }, '不启用（模型只写剧情）', '启用状态栏')
    );

    if (!sb.enabled) {
      host.appendChild(
        h('div', { class: 'notice-card' },
          h('span', { class: 'notice-ic' }, iconEl('help')),
          h('div', null,
            h('b', null, '状态栏是可选的'),
            h('p', null,
              '开了之后，导演模型除了写小说与剧本，还必须每一轮输出一整块 <状态栏>：' +
              '姓名、时间、所在地、身体状况、金钱……你在下面定义有哪些栏、每栏写什么。' +
              '本地程序会把这一块拆出来，显示在游戏画面右上角的折叠面板上，并存进存档。'),
            h('p', null, '典型用法：时间（让它自己往前推）、当前位置（具体到房间）、身体状态、随身金钱。')
          )
        )
      );
      return;
    }

    /* --- 面板标题 --- */
    host.appendChild(
      h('div', { class: 'settings-card' },
        h('h4', null, '面板标题'),
        h('div', { class: 'form-row' },
          h('input', {
            class: 'input input-sm',
            value: sb.title,
            placeholder: '状态',
            oninput: (e) => { sb.title = e.target.value; scheduleSave(); },
          }),
          h('span', { class: 'setting-hint' }, '显示在右上角面板顶上的那几个字')
        )
      )
    );

    /* --- 预览：模型实际会读到的那段文字 --- */
    const preview = h('pre', { class: 'status-preview' });
    const paintPreview = () => {
      const text = formatStatusBarSpec(state.world);
      preview.textContent = text || '（还没有栏目。下面加一栏试试。）';
    };

    /* --- 栏目表 --- */
    const card = h('div', { class: 'settings-card' },
      h('h4', null, `栏目（${sb.fields.length}）`)
    );

    const move = (i, d) => {
      const j = i + d;
      if (j < 0 || j >= sb.fields.length) return;
      const [x] = sb.fields.splice(i, 1);
      sb.fields.splice(j, 0, x);
      scheduleSave();
      renderDetail();
    };

    sb.fields.forEach((f, i) => {
      card.appendChild(
        h('div', { class: 'status-field-row' },
          h('span', { class: 'status-field-idx' }, String(i + 1)),
          h('input', {
            class: 'input input-sm status-field-label',
            value: f.label || '',
            placeholder: '栏目名，如：时间',
            oninput: (e) => { f.label = e.target.value; scheduleSave(); paintPreview(); },
          }),
          h('input', {
            class: 'input status-field-prompt',
            value: f.prompt || '',
            placeholder: '这一栏要模型写什么？如：某年某月某日 + 24 小时制 XX:XX，必须比上一轮晚',
            oninput: (e) => { f.prompt = e.target.value; scheduleSave(); paintPreview(); },
          }),
          h('button', { class: 'icon-btn', title: '上移', onclick: () => move(i, -1) }, '↑'),
          h('button', { class: 'icon-btn', title: '下移', onclick: () => move(i, 1) }, '↓'),
          h('button', {
            class: 'icon-btn is-danger',
            title: '删除这一栏',
            onclick: async () => {
              const ok = await confirmDialog({
                title: '删除栏目',
                message: `确定删掉「${f.label || '（未命名）'}」这一栏吗？`,
                okLabel: '删除',
                danger: true,
              });
              if (!ok) return;
              sb.fields.splice(i, 1);
              scheduleSave();
              renderDetail();
            },
          }, iconEl('trash'))
        )
      );
    });

    card.appendChild(
      h('div', { class: 'status-field-actions' },
        h('button', {
          class: 'btn btn-ghost',
          onclick: () => {
            sb.fields.push({ label: '', prompt: '' });
            scheduleSave();
            renderDetail();
          },
        }, iconEl('plus'), '添加栏目'),
        h('button', {
          class: 'btn btn-ghost',
          onclick: () => {
            sb.fields = sb.fields.concat(sampleStatusFields());
            scheduleSave();
            renderDetail();
          },
        }, '插入一套示例栏目')
      )
    );

    host.appendChild(card);

    /* --- 注入预览 --- */
    host.appendChild(
      h('div', { class: 'settings-card' },
        h('h4', null, '模型会读到的栏目表'),
        h('p', { class: 'setting-hint' }, '这段文字会出现在上下文里，模型必须按它逐栏输出、名字一字不差、顺序照排。'),
        preview
      )
    );

    host.appendChild(
      h('div', { class: 'notice-card' },
        h('span', { class: 'notice-ic' }, iconEl('help')),
        h('div', null,
          h('b', null, '两个小提醒'),
          h('p', null, '① 栏目名要短。「时间」「当前位置」「身体状态」比「当前所在的具体位置与层级」好认，模型也更不容易写歪。'),
          h('p', null, '② 输出契约（第三段 <状态栏> 的写法）在「导演接口 → 提示词」里，可以逐字改。这里的栏目表只是「有哪些栏」。')
        )
      )
    );

    paintPreview();
  }

  /* -------------------------------------------------------------- 世界书 */

  function renderLore(host) {
    const entries = state.lorebook.entries || [];
    const PAGE = 50; // 每页词条数

    host.appendChild(
      h('div', { class: 'lore-toolbar' },
        h('button', { class: 'btn btn-primary', onclick: () => openEntryEditor(null) }, iconEl('plus'), '新建词条'),
        h('button', { class: 'btn', onclick: () => toggleScratch() }, iconEl('spark'), state.scratch.result ? '收起抓取测试' : '抓取测试'),
        h('span', { class: 'muted-text' }, '导演模型不会读到整本书，只会读到被触发词抓出来的那几页。')
      )
    );

    if (state.scratch.result) host.appendChild(renderScratch());

    if (!entries.length) {
      host.appendChild(
        h('div', { class: 'empty is-big' },
          h('div', { class: 'empty-ic' }, iconEl('script')),
          h('b', null, '这本世界书还是空的'),
          h('span', null, '词条 = 一个概念的百科页：标题 + 若干个触发词 + 描述。当剧情里出现触发词时，这一页才会被翻出来给导演模型看。')
        )
      );
      return;
    }

    /* 词条会越来越多（泰拉大地已经上百条），所以分页 + 搜索。
       搜索框是常驻元素：输入时只重画列表，绝不重建输入框 —— 否则中文输入法会被打断。 */
    const searchBox = h('input', {
      class: 'input lore-search',
      type: 'search',
      value: state.loreQuery || '',
      placeholder: '搜词条：标题 / 触发词 / 正文……（空格 = 全部命中）',
    });
    const countEl = h('span', { class: 'lore-count' });
    const listHost = h('div', { class: 'row-list' });
    const pager = h('div', { class: 'lore-pager' });

    const filtered = () => {
      const terms = searchBox.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (!terms.length) return entries;
      return entries.filter((e) => {
        const hay = [e.title, (e.keys || []).join(' '), e.content || '', e.comment || ''].join(' ').toLowerCase();
        return terms.every((t) => hay.includes(t));
      });
    };

    function paint() {
      const shown = filtered();
      const pages = Math.max(1, Math.ceil(shown.length / PAGE));
      let page = Math.min(Math.max(1, state.lorePage || 1), pages);
      state.lorePage = page;
      const from = (page - 1) * PAGE;
      const slice = shown.slice(from, from + PAGE);

      clear(countEl);
      countEl.appendChild(h('b', null, `${shown.length}`));
      countEl.appendChild(h('span', null, shown.length === entries.length ? ` 条词条` : ` / ${entries.length} 条`));
      if (pages > 1) countEl.appendChild(h('span', null, ` · 第 ${from + 1}–${from + slice.length} 条`));

      clear(listHost);
      for (const entry of slice) listHost.appendChild(loreRow(entry, paint));

      clear(pager);
      if (pages > 1) {
        const go = (n) => { state.lorePage = n; paint(); host.scrollIntoView({ block: 'start' }); };
        pager.appendChild(
          h('button', { class: 'btn btn-sm', disabled: page === 1, onclick: () => go(1) }, '首页')
        );
        pager.appendChild(
          h('button', { class: 'btn btn-sm', disabled: page === 1, onclick: () => go(page - 1) }, '上一页')
        );
        /* 页码：当前页前后各两页，两头补齐，中间用 … 断开 */
        const nums = new Set([1, pages, page, page - 1, page + 1, page - 2, page + 2]);
        const list = [...nums].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
        let prev = 0;
        for (const n of list) {
          if (prev && n - prev > 1) pager.appendChild(h('span', { class: 'lore-pager-gap' }, '…'));
          pager.appendChild(
            h('button', {
              class: ['btn btn-sm', n === page ? 'btn-primary' : ''],
              onclick: () => go(n),
            }, String(n))
          );
          prev = n;
        }
        pager.appendChild(
          h('button', { class: 'btn btn-sm', disabled: page === pages, onclick: () => go(page + 1) }, '下一页')
        );
        pager.appendChild(
          h('button', { class: 'btn btn-sm', disabled: page === pages, onclick: () => go(pages) }, '末页')
        );
      }
    }

    let composing = false;
    searchBox.addEventListener('compositionstart', () => { composing = true; });
    searchBox.addEventListener('compositionend', () => {
      composing = false;
      state.loreQuery = searchBox.value;
      state.lorePage = 1;
      paint();
    });
    searchBox.addEventListener('input', (e) => {
      state.loreQuery = searchBox.value;
      state.lorePage = 1; // 换了搜索词就回第一页
      if (composing || e.isComposing) return;
      paint();
    });

    host.appendChild(
      h('div', { class: 'lore-head' }, searchBox, countEl)
    );
    host.appendChild(listHost);
    host.appendChild(pager);
    paint();
  }

  /** 一条词条。onChanged 决定改完怎么刷新 —— 传 paint 就只重画列表，不整页重绘（滚动位置不跳） */
  function loreRow(entry, onChanged) {
    const isConstant = !!entry.constant;
    const refresh = typeof onChanged === 'function' ? onChanged : () => renderDetail();
    return h('div', { class: ['row', 'lore-row', entry.enabled === false ? 'is-muted' : ''] },
      h('span', { class: 'row-ic' }, iconEl(isConstant ? 'eye' : 'script')),
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' },
          entry.title,
          isConstant ? h('span', { class: 'tag tag-accent' }, '常驻') : null,
          entry.recursive === false ? h('span', { class: 'tag' }, '不递归') : null,
          entry.enabled === false ? h('span', { class: 'tag tag-warn' }, '已停用') : null,
          h('span', { class: 'lore-order' }, `优先级 ${entry.order}`)
        ),
        h('div', { class: 'row-tags' },
          (entry.keys || []).length
            ? entry.keys.map((k) => h('span', { class: 'tag tag-accent' }, k))
            : h('span', { class: 'tag' }, '无触发词（常驻条目不该有触发词）')
        ),
        h('div', { class: 'row-sub' }, (entry.content || '').slice(0, 90) || '（还没有写描述）')
      ),
      h('div', { class: 'row-actions' },
        h('button', {
          class: 'icon-btn',
          title: entry.enabled === false ? '启用' : '停用',
          onclick: () => {
            entry.enabled = entry.enabled === false;
            scheduleSave();
            refresh();
          },
        }, iconEl(entry.enabled === false ? 'eyeoff' : 'eye')),
        h('button', { class: 'icon-btn', title: '编辑', onclick: () => openEntryEditor(entry) }, iconEl('edit')),
        h('button', { class: 'icon-btn is-danger', title: '删除', onclick: () => removeEntry(entry) }, iconEl('trash'))
      )
    );
  }

  /* ---------------------------------------------------------- 抓取测试 */

  function toggleScratch() {
    if (state.scratch.result) {
      state.scratch.result = null;
    } else {
      runScratch();
    }
    renderDetail();
  }

  function runScratch() {
    const text = state.scratch.text || '';
    const settings = Object.assign({}, DEFAULT_LORE_SETTINGS, state.world?.settings || {});
    state.scratch.result = text.trim()
      ? scanLorebook(state.lorebook, text, settings)
      : scanLorebook(state.lorebook, '', settings);
  }

  function renderScratch() {
    const r = state.scratch.result;
    const box = h('div', { class: 'scratch' },
      h('div', { class: 'scratch-head' },
        h('span', { class: 'scratch-ic' }, iconEl('terminal')),
        h('div', null,
          h('b', null, '抓取测试'),
          h('span', null, '在这儿贴一段剧情，看导演模型会被喂到哪几页设定。')
        )
      )
    );

    const ta = h('textarea', {
      class: 'input scratch-input',
      rows: '3',
      placeholder: '例如：岚：我是感染者。',
    });
    ta.value = state.scratch.text || '';
    ta.addEventListener('input', () => {
      state.scratch.text = ta.value;
    });

    box.appendChild(
      h('div', { class: 'scratch-row' },
        ta,
        h('button', {
          class: 'btn btn-primary',
          onclick: () => {
            state.scratch.text = ta.value;
            runScratch();
            renderDetail();
          },
        }, iconEl('spark'), '抓取')
      )
    );

    if (r) {
      const st = r.stats;
      box.appendChild(
        h('div', { class: 'scratch-stats' },
          h('span', { class: 'chip' }, `命中 ${st.matched} / ${st.entriesTotal} 条`),
          h('span', { class: 'chip' }, `约 ${st.tokens} tokens`),
          h('span', { class: 'chip' }, `${st.chars} 字`),
          h('span', { class: 'chip' }, `扫描 ${st.scannedChars} 字`),
          r.dropped.length ? h('span', { class: 'chip chip-warn' }, `${r.dropped.length} 条被预算截断`) : null
        )
      );

      if (!r.matches.length) {
        box.appendChild(h('div', { class: 'empty' }, '没有词条被触发。检查一下触发词是否写得太窄，或者把重要设定设成「常驻」。'));
      } else {
        const traceList = h('div', { class: 'scratch-hits' });
        for (const m of r.matches) {
          traceList.appendChild(
            h('div', { class: ['scratch-hit', `is-level-${Math.min(m.level, 3)}`] },
              h('div', { class: 'scratch-hit-head' },
                h('b', null, m.entry.title),
                h('span', { class: 'tag' }, m.level === 0 ? '常驻' : `第 ${m.level} 层`),
                m.key ? h('code', { class: 'inline-code' }, m.key) : null
              ),
              h('div', { class: 'scratch-hit-via' }, m.via),
              h('div', { class: 'scratch-hit-text' }, m.entry.content)
            )
          );
        }
        box.appendChild(traceList);

        box.appendChild(
          h('details', { class: 'scratch-detail' },
            h('summary', null, '看看实际会塞进提示词的那段文本'),
            h('pre', { class: 'scratch-preview' }, formatLoreForPrompt(r, state.world?.name || ''))
          )
        );

        if (r.trace.length) {
          box.appendChild(
            h('details', { class: 'scratch-detail' },
              h('summary', null, `递归轨迹（${r.trace.length} 步）`),
              h('div', { class: 'scratch-trace' },
                r.trace.map((t) =>
                  h('div', { class: 'trace-step' },
                    h('b', null, t.label),
                    h('span', { class: 'muted-text' }, ` ${t.note}`),
                    h('div', { class: 'trace-hits' }, t.hits.length ? `→ ${t.hits.join('、')}` : '→ 没有新命中')
                  )
                )
              )
            )
          );
        }
      }
    }
    return box;
  }

  /* -------------------------------------------------------------- 设置 */

  function renderSettings(host) {
    const s = Object.assign({}, DEFAULT_LORE_SETTINGS, state.world.settings || {});

    /**
     * 一行「滑块 + 数字框」。
     *
     * 三个档位只是**预设**：点一下把参数拨到位，之后随便你怎么拖。
     * 滑块给手感，数字框给精确值 —— 两者同步，改哪个都算数。
     *
     * 预算那一栏跨了 200 ~ 400000（两千倍），线性刻度的话 32000 只占 8%，
     * 低段根本拖不准，所以它用**对数刻度**：拖到一半大约是 9k 而不是 200k。
     */
    const sliderRow = (label, key, hint, { min, max, step = 1, log = false, fmt = (v) => v.toLocaleString() }) => {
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

      const range = h('input', { class: 'input-range', type: 'range', min: '0', max: log ? '1000' : String(max), step: log ? '1' : String(step), value: String(toSlider(s[key])) });
      const box = h('input', { class: 'input input-sm range-box', type: 'number', min: String(min), max: String(max), step: String(step), value: String(s[key]) });

      const commit = (v) => {
        let next = Math.min(max, Math.max(min, Number(v)));
        if (!Number.isFinite(next)) next = s[key];
        if (log) next = fromSlider(toSlider(next));
        state.world.settings[key] = next;
        box.value = String(next);
        range.value = String(toSlider(next));
        syncPreset();
        scheduleSave();
      };
      range.addEventListener('input', () => commit(fromSlider(Number(range.value))));
      box.addEventListener('change', () => commit(Number(box.value)));

      return h('label', { class: 'setting-row is-wide' },
        h('span', { class: 'setting-label' }, label),
        h('span', { class: 'range-cell' }, range, box),
        h('span', { class: 'setting-hint' }, hint)
      );
    };

    /* --- 联想力度预设：一键切换「省着用 / 标准 / 宁可冗余」 --- */
    const PRESETS = [
      {
        id: 'lean',
        label: '克制',
        hint: '上下文紧的时候用：只翻一层，预算压到 8000 字',
        patch: { scanDepth: 8, recursionEnabled: true, recursionDepth: 1, budget: 8000, deepAssociation: false },
      },
      {
        id: 'normal',
        label: '标准',
        hint: '默认：翻两层，32000 字。够用，不浪费',
        patch: { scanDepth: 16, recursionEnabled: true, recursionDepth: 2, budget: 32000, deepAssociation: false },
      },
      {
        id: 'rich',
        label: '慷慨',
        hint: '预算充裕时用：翻三层、96000 字，并且打开深度联想',
        patch: { scanDepth: 30, recursionEnabled: true, recursionDepth: 3, budget: 96000, deepAssociation: true },
      },
    ];
    const activePreset = () =>
      PRESETS.find((p) => Object.entries(p.patch).every(([k, v]) => (state.world.settings[k] ?? DEFAULT_LORE_SETTINGS[k]) === v));

    /** 当前这套参数和哪个预设最接近（用来提示「自定义」） */
    const closestPreset = () =>
      PRESETS.map((p) => {
        const dist = Object.entries(p.patch).reduce((n, [k, v]) => {
          const cur = state.world.settings[k] ?? DEFAULT_LORE_SETTINGS[k];
          if (typeof v === 'boolean') return n + (cur === v ? 0 : 1);
          return n + Math.abs(Math.log((Number(cur) || 1) / v));
        }, 0);
        return { p, dist };
      }).sort((a, b) => a.dist - b.dist)[0];

    const presetBtns = PRESETS.map((p) =>
      h('button', {
        class: 'preset-btn',
        title: p.hint,
        onclick: () => {
          Object.assign(state.world.settings, p.patch);
          scheduleSave();
          renderDetail();
        },
      },
        h('b', null, p.label),
        h('span', null, p.hint)
      )
    );
    const presetState = h('div', { class: 'preset-state' });

    /**
     * 把「当前属于哪一档」刷到界面上。
     * 拖滑块时**不能**整个重绘（会把正在拖的元素换掉），所以这里只改类和文字。
     */
    function syncPreset() {
      const act = activePreset();
      presetBtns.forEach((b, i) => b.classList.toggle('is-active', !!act && act.id === PRESETS[i].id));
      clear(presetState);
      if (act) {
        presetState.appendChild(h('span', null, `当前 = ${act.label} 档`));
      } else {
        const near = closestPreset();
        presetState.appendChild(
          h('span', null, '当前 = 自定义', near ? h('em', null, `（最接近「${near.p.label}」档）`) : null)
        );
      }
    }

    host.appendChild(
      h('div', { class: 'settings-card' },
        h('h4', null, '联想力度'),
        h('p', { class: 'setting-hint' },
          '三个档位只是**起点**：点一下把下面的参数拨到位，然后随便你怎么拖。滑块给手感，旁边的数字框给精确值——拖完自动存进这个世界。'),
        h('div', { class: 'preset-row' }, presetBtns),
        presetState
      )
    );

    host.appendChild(
      h('div', { class: 'settings-card' },
        h('h4', null, '扫描与注入'),
        sliderRow('扫描深度', 'scanDepth', '只扫描最近 N 条演出记录（0 = 全部）。越长，旧设定越容易被重新翻出来', { min: 0, max: 500 }),
        sliderRow('递归层数', 'recursionDepth', '词条的描述里出现别的触发词时，最多再往下翻几层', { min: 1, max: 12 }),
        sliderRow('注入预算', 'budget', '一次最多注入多少字（超出的词条会被丢掉）。上限不是目标，正常一轮用不到一半。滑块是对数刻度：一半 ≈ 9 千', { min: 200, max: 2000000, log: true }),
        h('label', { class: 'setting-row' },
          h('span', { class: 'setting-label' }, '深度联想'),
          h('input', {
            type: 'checkbox',
            checked: !!s.deepAssociation,
            onchange: (e) => {
              state.world.settings.deepAssociation = e.target.checked;
              syncPreset();
              scheduleSave();
            },
          }),
          h('span', { class: 'setting-hint' },
            '忽略词条自己的「不参与递归」。种族 / 国家 / 角色卡默认是不往下牵的（它们动辄几千字，会连锁拉进半个世界）；打开之后它们也会互相牵出 —— 预算够时这是好事：让模型知道整个临光家，少一些幻觉')
        ),
        h('label', { class: 'setting-row' },
          h('span', { class: 'setting-label' }, '允许递归'),
          h('input', {
            type: 'checkbox',
            checked: s.recursionEnabled !== false,
            onchange: (e) => {
              state.world.settings.recursionEnabled = e.target.checked;
              scheduleSave();
            },
          }),
          h('span', { class: 'setting-hint' }, '关掉之后只按剧情里的触发词抓取，不再顺着描述往下翻')
        ),
        h('label', { class: 'setting-row' },
          h('span', { class: 'setting-label' }, '区分大小写'),
          h('input', {
            type: 'checkbox',
            checked: !!s.caseSensitive,
            onchange: (e) => {
              state.world.settings.caseSensitive = e.target.checked;
              scheduleSave();
            },
          }),
          h('span', { class: 'setting-hint' }, '一般保持关闭。中文没有词边界，引擎一律用子串匹配')
        )
      )
    );

    /* --- 实测：这套设置到底会吃多少 --- */
    host.appendChild(measureCard());

    /* --- 插件：装进来的插件可以在这里画一块自己的设置区 --- */
    {
      const sections = pluginSettingsSections();
      if (sections.length) {
        const card = h('div', { class: 'settings-card' }, h('h4', null, '插件'));
        for (const { api, fn } of sections) {
          const box = h('div', { class: 'plugin-section' });
          try { fn(box, api, state.world); } catch (err) { box.textContent = '插件设置画不出来：' + err.message; }
          card.appendChild(box);
        }
        host.appendChild(card);
      }
    }

    syncPreset();

    host.appendChild(
      h('div', { class: 'notice-card' },
        h('span', { class: 'notice-ic' }, iconEl('help')),
        h('div', null,
          h('b', null, '这些设置会跟着世界一起存进 worlds/'),
          h('p', null, '递归是这本设定集的精髓：剧情里出现「感染者」→ 翻到「感染者」这一页 → 描述里提到「源石」和「乌萨斯」→ 再翻那两页。层数越高设定越完整，token 也越贵。'),
          h('p', null, '「发给 API 的内容上限」在「导演接口 → 模型接口」里，那是全局的；这里是**这个世界**的抓取预算。')
        )
      )
    );
  }

  /**
   * 实测卡：把这个世界的全部触发词一起丢进抓取器，看最坏情况会注入多少。
   * 「最坏」不是「典型」—— 典型一轮往往只用到它的三分之一。
   */
  function measureCard() {
    const out = h('div', { class: 'measure-out' }, '点右边算一下。');
    return h('div', { class: 'settings-card' },
      h('h4', null, '实测'),
      h('p', { class: 'setting-hint' },
        '把这本书里**所有触发词**同时丢进抓取器，看这套设置最坏会注入多少字。真实一轮通常远低于它。'),
      h('div', { class: 'preset-row' },
        h('button', {
          class: 'btn',
          onclick: () => {
            const lb = state.lorebook || { entries: [] };
            const settings = Object.assign({}, DEFAULT_LORE_SETTINGS, state.world.settings || {});
            const keys = [...new Set((lb.entries || []).flatMap((e) => e.keys || []))];
            const r = scanLorebook(lb, keys.join(' '), settings);
            clear(out);
            out.appendChild(
              h('div', { class: 'measure-line' },
                h('b', null, `${r.stats.chars.toLocaleString()} 字`),
                h('span', null, `≈ ${r.stats.tokens.toLocaleString()} tokens · 命中 ${r.matches.length}/${lb.entries.length} 条`),
                r.dropped.length ? h('span', { class: 'is-warn' }, `被预算丢掉 ${r.dropped.length} 条`) : null
              )
            );
            out.appendChild(
              h('div', { class: 'setting-hint' },
                `预算 ${r.stats.budget.toLocaleString()} 字 · 递归 ${settings.recursionEnabled === false ? '关' : `${settings.recursionDepth} 层`}` +
                  ` · 深度联想 ${settings.deepAssociation ? '开' : '关'}`
              )
            );
          },
        }, iconEl('script'), '算一下最坏情况')
      ),
      out
    );
  }

  /* ------------------------------------------------------------ 词条编辑 */

  function openEntryEditor(existing) {
    const isNew = !existing;
    const data = existing || { title: '', keys: [], content: '', constant: false, order: 100, recursive: true, enabled: true };
    const fields = {
      title: h('input', { class: 'input', value: data.title || '', placeholder: '感染者' }),
      keys: h('input', { class: 'input', value: (data.keys || []).join('、'), placeholder: '感染者、感染、矿石病（用、或,分隔）' }),
      content: h('textarea', {
        class: 'input',
        rows: '8',
        placeholder: '这一页要告诉导演模型什么？写清楚「是什么、意味着什么、会带来什么后果」。',
      }, data.content || ''),
      order: h('input', { class: 'input input-sm', type: 'number', value: String(data.order ?? 100) }),
      constant: h('input', { type: 'checkbox', checked: !!data.constant }),
      recursive: h('input', { type: 'checkbox', checked: data.recursive !== false }),
      enabled: h('input', { type: 'checkbox', checked: data.enabled !== false }),
    };

    modal({
      title: isNew ? '新建词条' : `编辑词条 · ${data.title}`,
      subtitle: '标题给人看，触发词给抓取器用，描述给导演模型读',
      width: '760px',
      content: h('div', { class: 'form' },
        h('div', { class: 'form-row' },
          h('label', null, h('span', null, '标题'), fields.title),
          h('label', { class: 'form-order' }, h('span', null, '优先级'), fields.order)
        ),
        h('label', null, h('span', null, '触发词（可有多个）'), fields.keys),
        h('label', null, h('span', null, '描述'), fields.content),
        h('div', { class: 'form-block' },
          h('div', { class: 'form-block-head' }, h('span', null, '行为开关')),
          h('label', { class: 'check-row' }, fields.constant, h('span', null, '常驻 —— 无条件注入（重要的世界基调用这个；常驻条目请把触发词留空）')),
          h('label', { class: 'check-row' }, fields.recursive, h('span', null, '参与递归 —— 它的描述里出现别的触发词时，允许继续牵出那些词条')),
          h('label', { class: 'check-row' }, fields.enabled, h('span', null, '启用'))
        ),
        h('div', { class: 'form-hint' }, '优先级数字越小越先注入。常驻条目永远排在最前面。')
      ),
      actions: [
        { label: '取消' },
        {
          label: '保存',
          kind: 'primary',
          onClick: (close) => {
            const title = fields.title.value.trim();
            if (!title) {
              toast('词条得有标题。', 'warn');
              return;
            }
            const payload = {
              title,
              keys: fields.keys.value.split(/[、,，\s]+/).map((s) => s.trim()).filter(Boolean),
              content: fields.content.value.trim(),
              order: Number(fields.order.value) || 100,
              constant: fields.constant.checked,
              recursive: fields.recursive.checked,
              enabled: fields.enabled.checked,
            };
            if (isNew) {
              payload.id = `e_${Date.now().toString(36)}`;
              state.lorebook.entries.push(payload);
            } else {
              Object.assign(existing, payload);
            }
            scheduleSave();
            close();
            renderDetail();
          },
        },
      ],
    });
  }

  async function removeEntry(entry) {
    const yes = await confirmDialog({
      title: '删除词条',
      message: `确定删除「${entry.title}」吗？`,
      okLabel: '删除',
      danger: true,
    });
    if (!yes) return;
    state.lorebook.entries = state.lorebook.entries.filter((e) => e !== entry);
    scheduleSave();
    renderDetail();
  }

  /* -------------------------------------------------------------- 世界操作 */

  function openNewWorld() {
    const nameInput = h('input', { class: 'input', placeholder: '例如：泰拉 · 明日方舟' });
    const descInput = h('input', { class: 'input', placeholder: '一句话说明这是个什么样的世界' });
    modal({
      title: '新建世界',
      subtitle: '会生成 worlds/<世界名>/world.json 与 lorebook.json',
      width: '560px',
      content: h('div', { class: 'form' },
        h('label', null, h('span', null, '世界名（剧本里用 @meta world: 这个名字绑定）'), nameInput),
        h('label', null, h('span', null, '简介（可留空）'), descInput),
        h('div', { class: 'notice-card' },
          h('span', { class: 'notice-ic' }, iconEl('help')),
          h('div', null,
            h('b', null, '新建的世界默认「素材与角色全库可用」'),
            h('p', null, '需要收窄范围的话，建好之后到「世界资源 / 世界角色」里改。')
          )
        )
      ),
      actions: [
        { label: '取消' },
        {
          label: '创建',
          kind: 'primary',
          onClick: async (close) => {
            const name = nameInput.value.trim();
            if (!name) {
              toast('世界名不能为空。', 'warn');
              return;
            }
            try {
              const res = await api.createWorld(name);
              close();
              toast('世界已创建。', 'ok');
              await load(true);
              selectWorld(res.id);
            } catch (err) {
              toast(err.message, 'error');
            }
          },
        },
      ],
    });
  }

  async function renameWorld() {
    const nameInput = h('input', { class: 'input', value: state.world.name });
    modal({
      title: '重命名世界',
      subtitle: '注意：改名后，剧本里的 @meta world: 也要跟着改',
      width: '520px',
      content: h('label', null, h('span', null, '新的世界名'), nameInput),
      actions: [
        { label: '取消' },
        {
          label: '改名',
          kind: 'primary',
          onClick: async (close) => {
            const name = nameInput.value.trim();
            if (!name) return;
            try {
              const res = await api.renameWorld(state.world.id, name);
              close();
              toast('已改名。', 'ok');
              await load(true);
              selectWorld(res.id);
            } catch (err) {
              toast(err.message, 'error');
            }
          },
        },
      ],
    });
  }

  async function removeWorld() {
    const yes = await confirmDialog({
      title: '删除世界',
      message: `确定删除「${state.world.name}」吗？它的词条与清单会一起消失（素材文件本身不受影响）。绑定了这个世界的剧本将失去世界。`,
      okLabel: '删除',
      danger: true,
    });
    if (!yes) return;
    try {
      await api.deleteWorld(state.world.id);
      toast('已删除。', 'ok');
      state.currentId = null;
      state.world = null;
      await load(true);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  /* ---------------------------------------------------------------- 保存 */

  function scheduleSave() {
    if (state.saveTimer) clearTimeout(state.saveTimer);
    state.saving = true;
    state.saveTimer = setTimeout(async () => {
      try {
        await api.saveWorld(state.world.id, state.world, state.lorebook);
        state.saving = false;
        syncSaveChip();
        if (typeof ctx.onWorldsChanged === 'function') ctx.onWorldsChanged();
      } catch (err) {
        state.saving = false;
        syncSaveChip();
        toast('保存失败：' + err.message, 'error');
      }
    }, 420);
  }

  function syncSaveChip() {
    const chip = detailHost.querySelector('.save-chip');
    if (chip) {
      chip.textContent = state.saving ? '保存中…' : '已自动保存';
      chip.classList.toggle('is-saving', state.saving);
    }
  }

  /* ---------------------------------------------------------------- 加载 */

  async function selectWorld(id) {
    state.currentId = id;
    renderList();
    try {
      const res = await api.readWorld(id);
      state.world = normalizeWorld(res.world, res.id);
      state.lorebook = { entries: (res.lorebook?.entries || []).map((e) => normalizeEntry(e)) };
      state.scratch.result = null;
      renderDetail();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function load(force = false) {
    if (state.loading && !force) return;
    state.loading = true;
    renderList();
    try {
      const [worlds, assets] = await Promise.all([api.listWorlds(), api.listAssets('all')]);
      state.worlds = worlds;
      state.assets = { audio: [], ...assets };
      if (typeof ctx.onAssetsChanged === 'function') ctx.onAssetsChanged(state.assets);
      state.loading = false;
      renderList();
      if (!state.currentId && worlds.length) await selectWorld(worlds[0].id);
    } catch (err) {
      state.loading = false;
      clear(listHost);
      listHost.appendChild(h('div', { class: 'empty is-error' }, err.message));
    }
  }

  renderList();

  return {
    el,
    activate() {
      load(true).then(() => {
        if (state.currentId) selectWorld(state.currentId);
      });
    },
    refresh: () => load(true),
  };
}

/* ------------------------------------------------------------------ 小工具 */

function modeSwitch(mode, onChange, allLabel, listLabel) {
  const isList = mode === 'list';
  return h('div', { class: 'mode-switch' },
    h('div', { class: 'mode-switch-track' },
      h('button', { class: ['mode-btn', !isList ? 'is-active' : ''], onclick: () => !isList || onChange('all') }, allLabel),
      h('button', { class: ['mode-btn', isList ? 'is-active' : ''], onclick: () => isList || onChange('list') }, listLabel)
    )
  );
}

export default createWorldView;
