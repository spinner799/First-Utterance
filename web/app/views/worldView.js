/**
 * 首言 · 「世界」界面
 * ------------------------------------------------------------
 * 一个世界 = worlds/<名字>/ 下的两份文件：
 *   world.json     名称、简介、世界书设置、可用素材与角色、状态栏栏目
 *   lorebook.json  按触发词抓取的设定集
 *
 * 界面分左右两栏：左边是世界列表，右边是当前世界的六个分页
 * （概览 / 世界书 / 素材 / 角色 / 状态栏 / 抓取设置）。
 * 所有改动先落在内存里，点「保存」才写盘 —— 世界书动辄几 MB，别每敲一个字就写一次。
 */

import { h, clear, fmtSize, fmtRelative, toast, modal, confirmDialog, promptDialog } from '../core/dom.js';
import { iconEl } from '../core/icons.js';
import { btn, iconBtn, tag, panel, pageHead, empty, notice, field, searchInput, subtabs, modeSwitch, sliderRow, checkRow, stats } from '../core/kit.js';
import { api } from '../core/api.js';
import { normalizeWorld, summarizeWorld, normName } from '../engine/world.js';
import { DEFAULT_LORE_SETTINGS, normalizeLorebook, normalizeEntry, scanLorebook, estimateTokens } from '../engine/lore.js';
import { normalizeStatusBar, sampleStatusFields, formatStatusBarSpec } from '../engine/status.js';

const TABS = [
  { id: 'overview', label: '概览', icon: 'world' },
  { id: 'lore', label: '世界书', icon: 'book' },
  { id: 'assets', label: '素材', icon: 'background' },
  { id: 'cast', label: '角色', icon: 'card' },
  { id: 'status', label: '状态栏', icon: 'list' },
  { id: 'settings', label: '抓取设置', icon: 'gear' },
];

const PAGE = 80;

export function createWorldView(ctx = {}) {
  const state = {
    worlds: [],
    currentId: '',
    world: null,
    lorebook: { entries: [] },
    assets: { sprites: [], backgrounds: [], audio: [], characters: [] },
    dirty: false,
    loading: true,
    error: '',
    tab: 'overview',
    q: '',
    limit: PAGE,
    test: { text: '', result: null },
  };

  const listEl = h('div', { class: 'ak-list ak-list--worlds' });
  const headEl = h('div', { class: 'ak-whead' });
  const tabsEl = h('div', { class: 'ak-tabs' });
  const bodyEl = h('div', { class: 'ak-wbody' });

  const el = h('div', { class: 'ak-page' },
    pageHead({
      idx: '02',
      title: '世界',
      en: 'WORLD',
      sub: '世界决定一个故事能调用哪些素材、哪些角色，以及按触发词自动注入哪些设定。剧本用 @meta world 绑定它。',
      actions: [btn({ label: '新建世界', icon: 'plus', kind: 'primary', onClick: createWorld })],
    }),
    h('div', { class: 'ak-split' },
      h('aside', { class: 'ak-split__side' }, listEl),
      h('section', { class: 'ak-split__main' }, headEl, tabsEl, bodyEl)
    )
  );

  /* ---------------------------------------------------------------- 数据 */

  async function refresh() {
    state.loading = true;
    state.error = '';
    renderList();
    try {
      const [worlds, assets] = await Promise.all([api.listWorlds(), api.listAssets('all')]);
      state.worlds = worlds || [];
      state.assets = {
        sprites: assets.sprites || [],
        backgrounds: assets.backgrounds || [],
        audio: assets.audio || [],
        characters: assets.characters || [],
      };
      if (state.currentId && state.worlds.some((w) => w.id === state.currentId)) {
        await load(state.currentId, { keepTab: true });
      } else if (state.worlds.length) {
        await load(state.worlds[0].id);
      } else {
        state.currentId = '';
        state.world = null;
        state.lorebook = { entries: [] };
        renderAll();
      }
    } catch (err) {
      state.error = err.message || String(err);
    } finally {
      state.loading = false;
      renderAll();
    }
  }

  async function load(id, { keepTab = false } = {}) {
    try {
      const data = await api.readWorld(id);
      state.currentId = id;
      state.world = normalizeWorld(data.world, id);
      state.lorebook = normalizeLorebook(data.lorebook);
      state.dirty = false;
      state.limit = PAGE;
      if (!keepTab) state.tab = 'overview';
    } catch (err) {
      toast(err.message, 'error', 4200);
    }
  }

  async function save() {
    if (!state.world) return;
    try {
      await api.saveWorld(state.currentId, state.world, state.lorebook);
      state.dirty = false;
      toast('世界已保存', 'ok');
      const worlds = await api.listWorlds();
      state.worlds = worlds || [];
      renderList();
      renderHead();
    } catch (err) {
      toast(err.message, 'error', 4200);
    }
  }

  const touch = () => {
    state.dirty = true;
    renderHead();
  };

  /* 有没保存的改动时，关页面 / 刷新前拦一下 */
  const onBeforeUnload = (e) => {
    if (!state.dirty) return;
    e.preventDefault();
    e.returnValue = '';
  };
  window.addEventListener('beforeunload', onBeforeUnload);

  /* ---------------------------------------------------------------- 左栏 */

  function renderList() {
    clear(listEl);
    if (state.loading && !state.worlds.length) {
      listEl.appendChild(empty({ icon: 'refresh', text: '正在读取…' }));
      return;
    }
    if (!state.worlds.length) {
      listEl.appendChild(empty({ icon: 'world', text: '还没有世界。' }));
      return;
    }
    for (const w of state.worlds) {
      const active = w.id === state.currentId;
      listEl.appendChild(
        h('button', {
          class: ['ak-witem', active ? 'is-active' : ''],
          type: 'button',
          onclick: async () => {
            if (active) return;
            if (state.dirty && !(await confirmDialog({ title: '未保存的改动', message: '当前世界有没保存的改动，切换后会丢失。\n要先保存吗？', okLabel: '放弃改动', danger: true }))) return;
            await load(w.id);
            renderAll();
          },
        },
          h('span', { class: 'ak-witem__ic' }, iconEl('world')),
          h('span', { class: 'ak-witem__main' },
            h('b', null, w.name || w.id),
            h('span', null, w.description || `${w.id}`)
          )
        )
      );
    }
  }

  /* ---------------------------------------------------------------- 头部 */

  function renderHead() {
    clear(headEl);
    if (!state.world) return;
    const w = state.world;
    headEl.append(
      h('div', { class: 'ak-whead__main' },
        h('div', { class: 'ak-whead__title' },
          h('h3', null, w.name),
          state.dirty ? tag('未保存', 'warn') : tag('已保存', 'ok'),
          h('code', { class: 'ak-code' }, `@meta world: ${w.id}`)
        ),
        h('div', { class: 'ak-whead__sub' }, w.description || '（还没有简介）')
      ),
      h('div', { class: 'ak-whead__actions' },
        btn({ label: '重命名', icon: 'brush', kind: 'line', size: 'sm', onClick: renameWorld }),
        btn({ label: '删除', icon: 'trash', kind: 'danger', size: 'sm', onClick: deleteWorld }),
        btn({ label: '保存', icon: 'save', kind: 'primary', onClick: save, disabled: !state.dirty })
      )
    );
  }

  function renderTabs() {
    clear(tabsEl);
    if (!state.world) return;
    const sum = summarizeWorld(state.world, state.lorebook);
    tabsEl.appendChild(
      subtabs(
        TABS.map((t) => (t.id === 'lore' ? { ...t, label: `世界书 ${sum.entries}` } : t)),
        state.tab,
        (id) => {
          state.tab = id;
          state.q = '';
          state.limit = PAGE;
          renderTabs();
          renderBody();
        }
      )
    );
  }

  function renderAll() {
    renderList();
    renderHead();
    renderTabs();
    renderBody();
  }

  function renderBody() {
    clear(bodyEl);
    if (state.error) {
      bodyEl.appendChild(empty({ icon: 'warning', title: '读取失败', text: state.error, error: true }));
      return;
    }
    if (!state.world) {
      bodyEl.appendChild(
        empty({
          icon: 'world',
          title: '还没有世界',
          text: '世界决定故事能用的素材、角色与设定集。先新建一个吧。',
          action: btn({ label: '新建世界', icon: 'plus', kind: 'primary', onClick: createWorld }),
        })
      );
      return;
    }
    ({ overview: tabOverview, lore: tabLore, assets: tabAssets, cast: tabCast, status: tabStatus, settings: tabSettings }[state.tab] || tabOverview)();
  }

  /* ------------------------------------------------------------ 概览 */

  function tabOverview() {
    const w = state.world;
    const sum = summarizeWorld(w, state.lorebook);
    const nameInput = h('input', { class: 'ak-input', value: w.name, oninput: (e) => { w.name = e.target.value; touch(); } });
    const descInput = h('textarea', { class: 'ak-textarea', rows: '3', placeholder: '一两句话说明这个世界是什么', oninput: (e) => { w.description = e.target.value; touch(); } }, w.description || '');

    bodyEl.append(
      panel({ title: '基本信息', sub: 'PROFILE', children: h('div', { class: 'ak-form' },
        h('div', { class: 'ak-form__row' }, field('世界名称', nameInput), field('世界 id（目录名）', h('input', { class: 'ak-input', value: w.id, disabled: true }))),
        field('简介', descInput)
      ) }),
      panel({ title: '这个世界现在是什么样子', sub: 'SUMMARY', children: h('div', { class: 'ak-form' },
        stats([
          [`${sum.enabledEntries}/${sum.entries}`, '条词条生效'],
          [sum.resources < 0 ? '全部' : String(sum.resources), '项素材'],
          [sum.cast < 0 ? '全部' : String(sum.cast), '位角色'],
          [w.statusBar?.enabled ? `${w.statusBar.fields.length}` : '关', '状态栏'],
        ]),
        notice({
          icon: 'help',
          title: '怎么在剧本里用这个世界',
          text: [`在剧本的元信息里写一行 @meta world: ${w.id}，播放器开演时就会自动加载它。`, '「素材」「角色」两页可以把这个故事能用的素材限定成清单 —— 只列给模型清单里的名字，它就不会挑到别的图。'],
        })
      ) })
    );
  }

  /* ------------------------------------------------------------ 世界书 */

  function entries() {
    const list = state.lorebook.entries || [];
    if (!state.q) return list;
    const q = state.q.toLowerCase();
    return list.filter((e) => [e.title, e.content, ...(e.keys || [])].some((x) => String(x || '').toLowerCase().includes(q)));
  }

  function tabLore() {
    const list = entries();
    const search = searchInput({
      placeholder: '搜索标题 / 触发词 / 正文…',
      onInput: (v) => {
        state.q = v.trim().toLowerCase();
        state.limit = PAGE;
        paintEntries();
      },
    });

    const rowsEl = h('div', { class: 'ak-list' });
    const moreEl = h('div', { class: 'ak-more' });
    const countEl = h('div', { class: 'ak-stats' });

    const paintEntries = () => {
      clear(rowsEl);
      clear(moreEl);
      clear(countEl);
      const all = entries();
      const total = state.lorebook.entries.length;
      countEl.appendChild(h('div', { class: 'ak-stat' }, h('b', null, String(all.length)), h('span', null, state.q ? `条匹配（共 ${total} 条）` : '条词条')));

      if (!all.length) {
        rowsEl.appendChild(
          state.q
            ? empty({ icon: 'search', text: `没有带「${state.q}」的词条。` })
            : empty({
                icon: 'book',
                title: '世界书还是空的',
                text: '词条按触发词抓取：剧情里出现了触发词，这一段设定才会被注入给模型。',
                action: btn({ label: '新增词条', icon: 'plus', kind: 'primary', onClick: () => editEntry(null) }),
              })
        );
        return;
      }
      const shown = all.slice(0, state.limit);
      for (const entry of shown) rowsEl.appendChild(entryRow(entry));
      if (all.length > shown.length) {
        moreEl.appendChild(
          btn({
            label: `再显示 ${Math.min(PAGE, all.length - shown.length)} 条（还剩 ${all.length - shown.length} 条）`,
            kind: 'line',
            onClick: () => {
              state.limit += PAGE;
              paintEntries();
            },
          })
        );
      }
    };

    bodyEl.append(
      panel({
        title: '世界书',
        sub: 'LOREBOOK',
        actions: h('div', { class: 'ak-rowflex' },
          btn({ label: '导入 JSON', icon: 'upload', kind: 'line', size: 'sm', onClick: importLore }),
          btn({ label: '导出 JSON', icon: 'download', kind: 'line', size: 'sm', onClick: exportLore }),
          btn({ label: '新增词条', icon: 'plus', kind: 'accent', size: 'sm', onClick: () => editEntry(null) })
        ),
        children: h('div', { class: 'ak-form' },
          h('div', { class: 'ak-toolbar' }, countEl, h('div', { class: 'ak-spacer' }), h('div', { class: 'ak-search-box' }, iconEl('search'), search)),
          rowsEl,
          moreEl
        ),
      })
    );
    paintEntries();
  }

  function entryRow(entry) {
    const toggle = h('input', {
      type: 'checkbox',
      checked: entry.enabled !== false ? true : null,
      onchange: (e) => {
        entry.enabled = e.target.checked;
        touch();
      },
    });
    return h('article', { class: ['ak-row', entry.enabled === false ? 'is-muted' : ''], onclick: () => editEntry(entry) },
      h('div', { class: 'ak-row__main' },
        h('div', { class: 'ak-row__title' },
          entry.title,
          entry.kind === 'character' ? tag('角色', 'cyan') : null,
          entry.constant ? tag('常驻', 'accent') : null,
          entry.recursive === false ? tag('不递归') : null,
          entry.order !== 100 ? tag(`顺序 ${entry.order}`) : null
        ),
        h('div', { class: 'ak-row__sub' }, entry.content || '（还没有内容）'),
        h('div', { class: 'ak-row__tags' },
          (entry.keys || []).slice(0, 12).map((k) => tag(k)),
          (entry.keys || []).length > 12 ? tag(`+${entry.keys.length - 12}`) : null
        )
      ),
      h('div', { class: 'ak-row__actions' },
        h('label', { class: 'ak-check', title: '启用 / 停用', onclick: (e) => e.stopPropagation() }, toggle, h('span', null, entry.enabled === false ? '停用' : '启用')),
        iconBtn({ icon: 'trash', title: '删除词条', danger: true, stop: true, onClick: () => removeEntry(entry) })
      )
    );
  }

  function editEntry(entry) {
    const isNew = !entry;
    const draft = isNew
      ? normalizeEntry({ title: '', keys: [], content: '' }, state.lorebook.entries.length)
      : { ...entry, keys: [...(entry.keys || [])] };

    const titleInput = h('input', { class: 'ak-input', value: draft.title, placeholder: '词条标题' });
    const keysInput = h('input', { class: 'ak-input', value: draft.keys.join('，'), placeholder: '用逗号分隔；也可以写 /正则/flags' });
    const contentInput = h('textarea', { class: 'ak-textarea', rows: '10', placeholder: '这段设定的正文。命中触发词时，它会被整段注入给模型。' }, draft.content);
    const orderInput = h('input', { class: 'ak-input', type: 'number', value: String(draft.order ?? 100) });
    const enabledBox = h('input', { type: 'checkbox', checked: draft.enabled !== false ? true : null });
    const constantBox = h('input', { type: 'checkbox', checked: draft.constant ? true : null });
    const recursiveBox = h('input', { type: 'checkbox', checked: draft.recursive !== false ? true : null });
    const commentInput = h('input', { class: 'ak-input', value: draft.comment || '', placeholder: '给自己看的备注，不会注入' });

    modal({
      title: isNew ? '新增词条' : `编辑词条 · ${entry.title}`,
      width: '720px',
      content: h('div', { class: 'ak-form' },
        h('div', { class: 'ak-form__row' }, field('标题', titleInput), field('注入顺序', orderInput, '数字小的先注入')),
        field('触发词', keysInput, '剧情文本里出现任意一个就命中。多个词用逗号分隔；支持 /正则/flags。'),
        field('正文', contentInput),
        h('div', { class: 'ak-form__row' },
          checkRow(enabledBox, '启用'),
          checkRow(constantBox, '常驻（无条件注入）'),
          checkRow(recursiveBox, '参与递归（它的正文能牵出别的词条）')
        ),
        field('备注', commentInput)
      ),
      actions: [
        { label: '取消', kind: 'line' },
        {
          label: '保存',
          kind: 'primary',
          onClick: (close) => {
            const keys = keysInput.value
              .split(/[,，\n]+/)
              .map((s) => s.trim())
              .filter(Boolean);
            if (!titleInput.value.trim() && !keys.length) {
              toast('至少写个标题或一个触发词', 'warn');
              return;
            }
            Object.assign(draft, {
              title: titleInput.value.trim() || keys[0] || '未命名词条',
              keys,
              content: contentInput.value,
              order: Number(orderInput.value) || 100,
              enabled: enabledBox.checked,
              constant: constantBox.checked,
              recursive: recursiveBox.checked,
              comment: commentInput.value.trim(),
            });
            if (isNew) state.lorebook.entries.push(draft);
            else Object.assign(entry, draft);
            touch();
            close();
            renderTabs();
            renderBody();
          },
        },
      ],
    });
  }

  async function removeEntry(entry) {
    const ok = await confirmDialog({ title: '删除词条', message: `确定删除「${entry.title}」吗？保存后才会真正写盘。`, okLabel: '删除', danger: true });
    if (!ok) return;
    state.lorebook.entries = state.lorebook.entries.filter((e) => e !== entry);
    touch();
    renderTabs();
    renderBody();
  }

  function exportLore() {
    const blob = new Blob([JSON.stringify(state.lorebook, null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `${state.currentId}-lorebook.json` });
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
  }

  function importLore() {
    const input = h('input', { type: 'file', accept: '.json,application/json', style: 'display:none' });
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      try {
        const raw = JSON.parse(await file.text());
        const next = normalizeLorebook(raw);
        const ok = await confirmDialog({
          title: '导入世界书',
          message: `读到了 ${next.entries.length} 条词条。\n导入会替换当前世界的全部词条（保存后才会写盘）。`,
          okLabel: '替换',
          danger: true,
        });
        if (ok) {
          state.lorebook = next;
          touch();
          renderTabs();
          renderBody();
          toast(`已载入 ${next.entries.length} 条词条`, 'ok');
        }
      } catch (err) {
        toast(`导入失败：${err.message}`, 'error', 4200);
      } finally {
        input.remove();
      }
    });
    document.body.appendChild(input);
    input.click();
  }

  /* ------------------------------------------------------------ 素材 */

  /** 通用素材选择器：搜索 + 网格 + 点选切换 */
  function picker({ items, selected, onToggle, thumb = true, nameOf = (x) => x.name, emptyText }) {
    let q = '';
    let limit = PAGE;
    const grid = h('div', { class: 'ak-grid ak-grid--pick' });
    const more = h('div', { class: 'ak-more' });
    const selectedSet = () => new Set((selected() || []).map(normName));
    const search = searchInput({
      placeholder: '按名字筛选…',
      onInput: (v) => {
        q = v.trim().toLowerCase();
        limit = PAGE;
        paint();
      },
    });

    const paint = () => {
      clear(grid);
      clear(more);
      const picked = selectedSet();
      const list = items().filter((f) => !q || nameOf(f).toLowerCase().includes(q));
      if (!list.length) {
        grid.appendChild(empty({ icon: 'search', text: q ? `没有带「${q}」的素材。` : emptyText || '素材库是空的。' }));
        return;
      }
      const shown = list.slice(0, limit);
      for (const f of shown) {
        const name = nameOf(f);
        const on = picked.has(normName(name));
        grid.appendChild(
          h('button', { class: ['ak-card', 'ak-card--pick', on ? 'is-picked' : ''], type: 'button', title: name, onclick: () => { onToggle(name); paint(); } },
            thumb
              ? h('div', { class: 'ak-card__thumb' }, h('img', { src: f.url, alt: name, loading: 'lazy', draggable: 'false' }))
              : h('div', { class: 'ak-card__thumb is-char', style: { '--char-color': f.color || '#ff6a13' } }, h('span', { class: 'ak-card__initial' }, [...String(f.displayName || f.id || name)][0] || '?')),
            h('div', { class: 'ak-card__body' }, h('div', { class: 'ak-card__name' }, f.displayName && thumb === false ? `${f.displayName} · ${name}` : name)),
            on ? h('span', { class: 'ak-card__check' }, iconEl('check')) : null
          )
        );
      }
      if (list.length > shown.length) {
        more.appendChild(btn({ label: `再显示 ${Math.min(PAGE, list.length - shown.length)} 个`, kind: 'line', onClick: () => { limit += PAGE; paint(); } }));
      }
    };

    const wrap = h('div', null,
      h('div', { class: 'ak-toolbar' }, h('div', { class: 'ak-search-box' }, iconEl('search'), search), h('div', { class: 'ak-spacer' })),
      grid,
      more
    );
    paint();
    return wrap;
  }

  function tabAssets() {
    const res = state.world.resources;
    const block = (kind, label, hint) => {
      const list = () => res[kind] || [];
      return h('div', { class: 'ak-form' },
        notice({ icon: 'help', text: hint }),
        picker({
          items: () => state.assets[kind] || [],
          selected: list,
          onToggle: (name) => {
            const arr = list();
            const i = arr.findIndex((x) => normName(x) === normName(name));
            if (i >= 0) arr.splice(i, 1);
            else arr.push(name);
            touch();
          },
          emptyText: `素材库里还没有${label}。`,
        })
      );
    };

    const body = h('div', null);
    const paint = () => {
      clear(body);
      if (res.mode !== 'list') {
        body.appendChild(notice({ icon: 'help', title: '当前是「全库可用」', text: '这个世界的故事可以调用素材库里的任何一张图。切成「指定清单」后，只有清单里的名字会被列给模型。' }));
        return;
      }
      body.append(
        h('div', { class: 'ak-subhead' }, h('b', null, '背景'), tag(`${res.backgrounds.length} 项`, 'accent')),
        block('backgrounds', '背景', '勾选这个世界的故事可以用的背景。'),
        h('div', { class: 'ak-subhead' }, h('b', null, '立绘'), tag(`${res.sprites.length} 项`, 'accent')),
        block('sprites', '立绘', '勾选这个世界的故事可以用的立绘。'),
        h('div', { class: 'ak-subhead' }, h('b', null, '音频'), tag(`${res.audio.length} 项`, 'accent')),
        block('audio', '音频', '音频目前是预留功能。')
      );
    };

    bodyEl.append(
      panel({
        title: '可用素材',
        sub: 'RESOURCES',
        actions: modeSwitch(res.mode, (mode) => {
          res.mode = mode;
          touch();
          paint();
        }, '全库可用', '指定清单'),
        children: body,
      })
    );
    paint();
  }

  /* ------------------------------------------------------------ 角色 */

  function tabCast() {
    const cast = state.world.characters;
    const body = h('div', null);
    const paint = () => {
      clear(body);
      if (cast.mode !== 'list') {
        body.appendChild(notice({ icon: 'help', title: '当前是「全库可用」', text: '这个世界的故事可以让任何角色卡登场。切成「指定清单」后，只有清单里的角色会被列给模型。' }));
        return;
      }
      body.appendChild(
        picker({
          items: () => state.assets.characters.filter((c) => c.ext === '.json' && !c.error),
          selected: () => cast.cards || [],
          onToggle: (name) => {
            const arr = cast.cards;
            const i = arr.findIndex((x) => normName(x) === normName(name));
            if (i >= 0) arr.splice(i, 1);
            else arr.push(name);
            touch();
          },
          thumb: false,
          nameOf: (c) => c.name,
          emptyText: '素材库里还没有角色卡。',
        })
      );
    };

    bodyEl.append(
      panel({
        title: '可用角色',
        sub: 'CAST',
        actions: modeSwitch(cast.mode, (mode) => {
          cast.mode = mode;
          touch();
          paint();
        }, '全库可用', '指定清单'),
        children: body,
      })
    );
    paint();
  }

  /* ------------------------------------------------------------ 状态栏 */

  function tabStatus() {
    const sb = normalizeStatusBar(state.world.statusBar);
    state.world.statusBar = sb;

    const enabledBox = h('input', { type: 'checkbox', checked: sb.enabled ? true : null, onchange: (e) => { sb.enabled = e.target.checked; touch(); renderBody(); } });
    const titleInput = h('input', { class: 'ak-input', value: sb.title || '状态', oninput: (e) => { sb.title = e.target.value; touch(); paintSpec(); } });
    const rowsEl = h('div', { class: 'ak-list' });
    const specEl = h('pre', { class: 'ak-pre' });

    const paintSpec = () => {
      specEl.textContent = formatStatusBarSpec(state.world) || '（状态栏关闭，或还没有栏目）';
    };

    const paintRows = () => {
      clear(rowsEl);
      sb.fields.forEach((f, i) => {
        const label = h('input', { class: 'ak-input ak-input--sm', value: f.label, placeholder: '栏目名', oninput: (e) => { f.label = e.target.value; touch(); paintSpec(); } });
        const prompt = h('input', { class: 'ak-input ak-input--sm', value: f.prompt || '', placeholder: '这一栏要写什么（给模型的说明）', oninput: (e) => { f.prompt = e.target.value; touch(); paintSpec(); } });
        rowsEl.appendChild(
          h('div', { class: 'ak-row ak-row--field' },
            h('span', { class: 'ak-row__idx' }, String(i + 1).padStart(2, '0')),
            h('div', { class: 'ak-row__main ak-row__grid' }, label, prompt),
            h('div', { class: 'ak-row__actions' },
              iconBtn({ icon: 'up', title: '上移', small: true, onClick: () => { if (i > 0) { [sb.fields[i - 1], sb.fields[i]] = [sb.fields[i], sb.fields[i - 1]]; touch(); paintRows(); } } }),
              iconBtn({ icon: 'down', title: '下移', small: true, onClick: () => { if (i < sb.fields.length - 1) { [sb.fields[i + 1], sb.fields[i]] = [sb.fields[i], sb.fields[i + 1]]; touch(); paintRows(); } } }),
              iconBtn({ icon: 'trash', title: '删除栏目', small: true, danger: true, onClick: () => { sb.fields.splice(i, 1); touch(); paintRows(); paintSpec(); } })
            )
          )
        );
      });
      if (!sb.fields.length) rowsEl.appendChild(empty({ icon: 'list', text: '还没有栏目。点「填入示例栏目」看个骨架，或者自己加。' }));
    };

    bodyEl.append(
      panel({
        title: '状态栏',
        sub: 'STATUS BAR',
        actions: h('div', { class: 'ak-rowflex' },
          btn({ label: '填入示例栏目', icon: 'spark', kind: 'line', size: 'sm', onClick: () => { sb.fields = sampleStatusFields(); sb.enabled = true; enabledBox.checked = true; touch(); paintRows(); paintSpec(); } }),
          btn({ label: '新增栏目', icon: 'plus', kind: 'accent', size: 'sm', onClick: () => { sb.fields.push({ label: '', prompt: '' }); touch(); paintRows(); } })
        ),
        children: h('div', { class: 'ak-form' },
          notice({
            icon: 'help',
            title: '状态栏是模型每轮必须更新的那几栏数据',
            text: ['开启后，模型每轮回复都要用 <状态栏> 标签把这几栏完整重写一遍，界面右上角会实时显示。', '栏目名尽量短（「时间」「当前位置」），「要写什么」里可以规定格式。'],
          }),
          h('div', { class: 'ak-form__row' },
            field('面板标题', titleInput),
            h('div', { class: 'ak-field' }, h('span', { class: 'ak-field__label' }, '开关'), checkRow(enabledBox, '启用状态栏'))
          ),
          rowsEl,
          h('div', { class: 'ak-field' }, h('span', { class: 'ak-field__label' }, '发给模型的样子'), specEl)
        ),
      })
    );
    paintRows();
    paintSpec();
  }

  /* ------------------------------------------------------------ 抓取设置 */

  function tabSettings() {
    const s = Object.assign({}, DEFAULT_LORE_SETTINGS, state.world.settings || {});
    state.world.settings = s;

    const sliders = [
      sliderRow({ label: '扫描深度', hint: '每轮拿最近多少条演出记录去匹配触发词；0 = 全部', min: 0, max: 60, step: 1, value: s.scanDepth, onCommit: (v) => { s.scanDepth = v; touch(); } }),
      sliderRow({ label: '递归层数', hint: '词条正文里出现的触发词，最多再牵出几层别的词条', min: 0, max: 6, step: 1, value: s.recursionDepth, onCommit: (v) => { s.recursionDepth = v; touch(); } }),
      sliderRow({ label: '注入预算（字符）', hint: '一次最多往提示词里塞多少字符的设定；超出时按顺序截断', min: 200, max: 20000, step: 100, value: s.budget, onCommit: (v) => { s.budget = v; touch(); } }),
    ];

    const recursionBox = h('input', { type: 'checkbox', checked: s.recursionEnabled ? true : null, onchange: (e) => { s.recursionEnabled = e.target.checked; touch(); } });
    const caseBox = h('input', { type: 'checkbox', checked: s.caseSensitive ? true : null, onchange: (e) => { s.caseSensitive = e.target.checked; touch(); } });

    const testInput = h('textarea', { class: 'ak-textarea', rows: '5', placeholder: '粘贴一段剧情文本，看看这个世界会抓出哪些词条' }, state.test.text);
    const resultEl = h('div', { class: 'ak-scan-result' });

    const runTest = () => {
      const text = testInput.value;
      state.test.text = text;
      const res = scanLorebook(state.lorebook, text, s);
      state.test.result = res;
      clear(resultEl);
      const matches = res.matches || [];
      const dropped = res.dropped || [];
      const st = res.stats || {};
      resultEl.append(
        h('div', { class: 'ak-stats' },
          h('div', { class: 'ak-stat' }, h('b', null, String(matches.length)), h('span', null, '条命中')),
          h('div', { class: 'ak-stat' }, h('b', null, String(dropped.length)), h('span', null, '条超出预算')),
          h('div', { class: 'ak-stat' }, h('b', null, String(st.tokens ?? estimateTokens(matches.map((m) => m.entry.content).join('')))), h('span', null, '约 token')),
          h('div', { class: 'ak-stat' }, h('b', null, String(state.lorebook.entries.length)), h('span', null, '条词条总数'))
        )
      );
      if (!matches.length) {
        resultEl.appendChild(empty({ icon: 'search', text: '这段文本没有触发任何词条。' }));
        return;
      }
      const list = h('div', { class: 'ak-list' });
      for (const m of matches) {
        list.appendChild(
          h('div', { class: 'ak-row' },
            h('div', { class: 'ak-row__main' },
              h('div', { class: 'ak-row__title' },
                m.entry.title,
                m.key ? tag(`命中「${m.key}」`, 'accent') : null,
                m.depth ? tag(`第 ${m.depth} 层`, 'cyan') : null,
                m.entry.kind === 'character' ? tag('角色', 'cyan') : null
              ),
              h('div', { class: 'ak-row__sub' }, m.entry.content)
            )
          )
        );
      }
      resultEl.appendChild(list);
    };

    bodyEl.append(
      panel({ title: '世界书抓取', sub: 'SCAN', children: h('div', { class: 'ak-form' },
        sliders.map((x) => x.el),
        h('div', { class: 'ak-form__row' }, checkRow(recursionBox, '允许递归（词条牵出词条）'), checkRow(caseBox, '区分大小写'))
      ) }),
      panel({ title: '抓取测试', sub: 'TEST', actions: btn({ label: '测试', icon: 'play', kind: 'primary', size: 'sm', onClick: runTest }), children: h('div', { class: 'ak-form' }, testInput, resultEl) })
    );
    if (state.test.text) runTest();
  }

  /* ---------------------------------------------------------------- 操作 */

  async function createWorld() {
    const name = await promptDialog({ title: '新建世界', subtitle: '会创建 worlds/<名字>/ 目录与两份初始文件', label: '世界名', placeholder: '例如：谢拉格' });
    if (!name) return;
    try {
      const created = await api.createWorld(name);
      toast('世界已创建', 'ok');
      state.worlds = await api.listWorlds();
      await load(created.id || name);
      renderAll();
    } catch (err) {
      toast(err.message, 'error', 4200);
    }
  }

  async function renameWorld() {
    const to = await promptDialog({ title: '重命名世界', subtitle: `当前：${state.currentId}（剧本里写的是这个名字，改名后要同步改剧本）`, label: '新的世界名', value: state.world?.name || state.currentId });
    if (!to || to === state.currentId) return;
    try {
      await api.renameWorld(state.currentId, to);
      toast('已重命名', 'ok');
      state.worlds = await api.listWorlds();
      await load(to);
      renderAll();
    } catch (err) {
      toast(err.message, 'error', 4200);
    }
  }

  async function deleteWorld() {
    const ok = await confirmDialog({
      title: '删除世界',
      message: `确定要删除世界「${state.world?.name || state.currentId}」吗？\n它的世界书与全部设定都会一起删掉，这一步无法撤销。`,
      okLabel: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteWorld(state.currentId);
      toast('已删除', 'ok');
      state.currentId = '';
      state.world = null;
      state.dirty = false;
      await refresh();
    } catch (err) {
      toast(err.message, 'error', 4200);
    }
  }

  /* ---------------------------------------------------------------- 接口 */

  /* 界面一建出来就把数据拉回来（三个界面是同时建好的，不能等 activate） */
  refresh();

  return {
    el,
    activate() {
      if (!state.worlds.length && !state.loading) refresh();
    },
    refresh,
    /* 合并版切主题时路由会问一句：有没保存的改动就拦下，别让它悄悄丢掉 */
    isDirty() {
      return !!state.dirty;
    },
    destroy() {
      window.removeEventListener('beforeunload', onBeforeUnload);
    },
  };
}

export default createWorldView;
