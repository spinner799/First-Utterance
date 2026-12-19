/**
 * 首言 · 角色与素材界面
 * ------------------------------------------------------------
 * 三个子选项：立绘 / 角色卡 / 背景图。
 * 素材以真实文件形式落在项目目录里，方便之后让导演模型直接读：
 *   assets/sprites/      立绘
 *   assets/characters/   角色卡（JSON）
 *   assets/backgrounds/  背景图
 */

import { h, clear, toast, modal, confirmDialog, fmtSize, fmtRelative } from '../dom.js';
import { iconEl } from '../icons.js';
import { api } from '../api.js';

const TABS = [
  { id: 'sprites', label: '立绘', icon: 'sprite', dir: 'assets/sprites/', accept: '.png,.jpg,.jpeg,.webp,.gif,.svg,.avif', hint: '命名约定：角色_状态，例如 岚_微笑.png —— 引擎不做角色绑定，模型就靠文件名认识它' },
  { id: 'characters', label: '角色卡', icon: 'card', dir: 'assets/characters/', accept: '.json,.md,.txt,.png,.jpg', hint: '角色卡只负责名字牌（显示名 + 配色）与给导演模型的备注，不影响立绘' },
  { id: 'backgrounds', label: '背景图', icon: 'background', dir: 'assets/backgrounds/', accept: '.png,.jpg,.jpeg,.webp,.gif,.svg,.avif', hint: '脚本里用 @bg 文件名（可省略扩展名）引用' },
];

/** 搜索：把一张角色卡里「能被搜到」的文字全拼起来 */
function cardHaystack(card) {
  const d = card.data || {};
  return [
    card.displayName,
    d.name,
    card.id,
    d.id,
    ...(Array.isArray(d.keys) ? d.keys : []),
    ...(card.tags || []),
    d.description,
    d.notes,
  ]
    .filter(Boolean)
    .join('\u0000')
    .toLowerCase();
}

/**
 * 过滤素材。角色卡按「名字 / id / 触发词 / 标签 / 正文」搜；
 * 立绘与背景按文件名搜（那边的名字本身就是描述，比如「龙门·霓虹高架桥·雨夜」）。
 */
function filterAssets(items, type, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return items;
  /* 空格分隔 = 全部都要命中（「龙门 雨夜」这种组合很常用） */
  const terms = q.split(/\s+/).filter(Boolean);
  return items.filter((it) => {
    const hay = type === 'characters' ? cardHaystack(it) : String(it.name || '').toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

const EMOTION_PRESET = ['normal', 'smile', 'sad', 'angry', 'surprise', 'shy', 'serious', 'think', 'worry'];

export function createAssetsView(ctx) {
  const el = h('div', { class: 'view-inner' });
  const state = {
    tab: 'sprites',
    data: { sprites: [], characters: [], backgrounds: [], audio: [] },
    loading: false,
    /* 每个子页各记一份搜索词，来回切页不会丢 */
    query: { sprites: '', characters: '', backgrounds: '', audio: '' },
  };

  /* --------------------------------------------------------------- 头部 */
  el.appendChild(
    h('header', { class: 'page-head' },
      h('div', null,
        h('h2', { class: 'page-title' }, '角色与素材'),
        h('p', { class: 'page-sub' }, '导入的素材会以真实文件存进项目目录，脚本与导演模型都能直接引用。')
      ),
      h('button', { class: 'btn', onclick: () => load(true) }, iconEl('refresh'), '刷新')
    )
  );

  /* --------------------------------------------------------------- 子选项 */
  const indWrap = h('div', { class: 'subtabs' });
  const indicator = h('div', { class: 'subtab-indicator' });
  const tabButtons = TABS.map((t, i) =>
    h('button', {
      class: ['subtab', i === 0 ? 'is-active' : ''],
      onclick: () => setTab(t.id),
    }, h('span', { class: 'subtab-ic' }, iconEl(t.icon)), t.label)
  );
  indWrap.appendChild(indicator);
  tabButtons.forEach((b) => indWrap.appendChild(b));
  el.appendChild(indWrap);

  /* --------------------------------------------------------------- 拖拽区 */
  const dropZone = h('div', { class: 'dropzone' });
  const fileInput = h('input', { type: 'file', multiple: true, style: { display: 'none' } });
  fileInput.addEventListener('change', () => {
    uploadFiles([...fileInput.files]);
    fileInput.value = '';
  });

  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('is-over');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('is-over'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('is-over');
    if (e.dataTransfer?.files?.length) uploadFiles([...e.dataTransfer.files]);
  });

  el.appendChild(dropZone);
  el.appendChild(fileInput);

  /* --------------------------------------------------------------- 内容区 */
  const content = h('div', { class: 'asset-content' });
  el.appendChild(content);

  const note = h('p', { class: 'page-note' });
  el.appendChild(note);

  /* --------------------------------------------------------------- 逻辑 */
  function currentTab() {
    return TABS.find((t) => t.id === state.tab) || TABS[0];
  }

  function setTab(id) {
    state.tab = id;
    const index = TABS.findIndex((t) => t.id === id);
    tabButtons.forEach((b, i) => b.classList.toggle('is-active', i === index));
    indicator.style.transform = `translateX(${index * 100}%)`;
    renderTab();
  }

  /**
   * 搜索框是**常驻**的：输入时只重绘下面的列表，绝不重建输入框本身。
   *
   * 这一点对中文很要紧 —— 把正在组词的 <input> 换掉，输入法就会被系统弹回英文，
   * 打一个字跳一次，根本没法用。重绘列表则完全不影响输入法状态。
   */
  const searchBox = h('input', { class: 'input asset-search', type: 'search' });
  const searchCount = h('span', { class: 'asset-search-count' });
  const listHost = h('div', { class: 'asset-list-host' });
  const toolbarExtra = h('span', { class: 'asset-toolbar-extra' });
  const toolbar = h('div', { class: 'asset-toolbar' }, searchBox, searchCount, toolbarExtra);

  let composing = false;
  searchBox.addEventListener('compositionstart', () => { composing = true; });
  searchBox.addEventListener('compositionend', () => {
    composing = false;
    state.query[state.tab] = searchBox.value;
    paintList();
  });
  searchBox.addEventListener('input', (e) => {
    state.query[state.tab] = searchBox.value;
    /* 组词过程中先不动列表，等 compositionend 再画，免得字还没选完就刷新 */
    if (composing || e.isComposing) return;
    paintList();
  });
  searchBox.addEventListener('search', () => {
    /* 点了输入框自带的 ✕ */
    state.query[state.tab] = searchBox.value;
    paintList();
  });

  /** 只重绘列表与计数，输入框、工具条原地不动 */
  function paintList() {
    const tab = currentTab();
    const items = state.data[tab.id] || [];
    const query = searchBox.value;
    const shown = filterAssets(items, tab.id, query);

    searchCount.textContent = query.trim() ? `显示 ${shown.length} / ${items.length}` : `共 ${items.length} 个`;

    clear(listHost);
    if (state.loading) {
      listHost.appendChild(h('div', { class: 'empty' }, '正在读取素材……'));
      return;
    }
    if (!items.length) {
      listHost.appendChild(
        h('div', { class: 'empty' }, tab.id === 'characters' ? '还没有角色卡。点「新建角色卡」建第一张。' : `还没有${tab.label}。先拖几张图进来试试。`)
      );
      return;
    }
    if (!shown.length) {
      listHost.appendChild(h('div', { class: 'empty' }, `没有匹配「${query}」的${tab.id === 'characters' ? '角色卡' : tab.label}。`));
      return;
    }
    if (tab.id === 'characters') renderCards(listHost, shown, query);
    else renderGrid(listHost, shown, tab.id);
  }

  function renderTab() {
    const tab = currentTab();
    const items = state.data[tab.id] || [];

    clear(dropZone);
    dropZone.appendChild(
      h('div', { class: 'dropzone-inner' },
        h('span', { class: 'dropzone-ic' }, iconEl('upload')),
        h('div', { class: 'dropzone-text' },
          h('b', null, `把${tab.label}拖进来，或点击选择文件`),
          h('span', null, tab.hint)
        )
      )
    );
    note.textContent = `存放位置：${tab.dir}（当前 ${items.length} 个文件）`;

    searchBox.value = state.query[tab.id] || '';
    searchBox.placeholder =
      tab.id === 'characters'
        ? '搜角色：名字 / id / 触发词 / 标签 / 正文……（空格分隔 = 全部命中）'
        : '搜文件名，例如「龙门 雨夜」……（空格分隔 = 全部命中）';

    clear(toolbarExtra);
    if (tab.id === 'characters') {
      toolbarExtra.appendChild(
        h('button', { class: 'btn btn-primary', onclick: () => openCardEditor(null) }, iconEl('plus'), '新建角色卡')
      );
    }

    clear(content);
    content.appendChild(toolbar);
    content.appendChild(listHost);
    paintList();
  }

  function renderGrid(host, items, type) {
    const grid = h('div', { class: 'asset-grid' });
    for (const item of items) {
      const thumb = h('div', { class: 'asset-thumb' });
      if (type === 'sprites' || type === 'backgrounds') {
        const img = h('img', { src: item.url, alt: item.name, loading: 'lazy' });
        img.addEventListener('error', () => {
          clear(thumb);
          thumb.appendChild(h('div', { class: 'asset-thumb-ph' }, '无法预览'));
        });
        thumb.appendChild(img);
      } else {
        thumb.appendChild(h('div', { class: 'asset-thumb-ph' }, '文件'));
      }
      grid.appendChild(
        h('div', { class: 'asset-card' },
          thumb,
          h('div', { class: 'asset-info' },
            h('div', { class: 'asset-name', title: item.name }, item.name),
            h('div', { class: 'asset-meta' }, `${fmtSize(item.size)} · ${fmtRelative(item.mtime)}`)
          ),
          h('div', { class: 'asset-actions' },
            h('button', { class: 'icon-btn', title: '复制文件名', onclick: () => copyName(item.name) }, iconEl('script')),
            h('button', { class: 'icon-btn is-danger', title: '删除', onclick: () => removeAsset(type, item.name) }, iconEl('trash'))
          )
        )
      );
    }
    host.appendChild(grid);
  }

  function renderCards(host, items, query = '') {
    if (!items.length) {
      host.appendChild(h('div', { class: 'empty' }, query ? `没有匹配「${query}」的角色卡。` : '还没有角色卡。点「新建角色卡」建第一张。'));
      return;
    }
    const list = h('div', { class: 'row-list' });
    for (const card of items) {
      const data = card.data || {};
      const sprites = data.sprites && typeof data.sprites === 'object' ? Object.entries(data.sprites) : [];
      list.appendChild(
        h('div', { class: 'row is-static' },
          h('span', { class: 'row-ic', style: { background: card.color || '#f2f3f7', color: '#fff' } },
            h('b', { class: 'row-initial' }, (card.displayName || card.id || '?').slice(0, 1))
          ),
          h('div', { class: 'row-main' },
            h('div', { class: 'row-title' },
              card.displayName || card.id || card.name,
              h('code', { class: 'inline-code' }, card.id || '')
            ),
            h('div', { class: 'row-sub' }, card.description || card.error || '（没有填写简介）'),
            h('div', { class: 'row-tags' },
              /* 触发词列出来 —— 搜索就是靠它们，也方便一眼看出这个角色什么时候会被注入 */
              (data.constant ? [h('span', { class: 'tag tag-accent' }, '常驻')] : []),
              (Array.isArray(data.keys) && data.keys.length
                ? data.keys.slice(0, 4).map((k) => h('span', { class: 'tag' }, `⌕ ${k}`))
                : []),
              (data.recursive === false ? [h('span', { class: 'tag tag-warn' }, '不参与递归')] : []),
              (card.tags || []).slice(0, 3).map((t) => h('span', { class: 'tag' }, t)),
              sprites.length ? h('span', { class: 'tag tag-accent' }, `立绘 ${sprites.length}`) : null
            )
          ),
          h('div', { class: 'row-actions' },
            h('button', { class: 'icon-btn', title: '编辑', onclick: () => openCardEditor(card) }, iconEl('edit')),
            h('button', { class: 'icon-btn is-danger', title: '删除', onclick: () => removeAsset('characters', card.name) }, iconEl('trash'))
          )
        )
      );
    }
    host.appendChild(list);
  }

  /* ------------------------------------------------------------ 角色卡编辑 */
  function openCardEditor(existing) {
    const data = existing?.data || {};
    const isNew = !existing;
    const fields = {
      id: h('input', { class: 'input', value: data.id || '', placeholder: 'lan（脚本里就用这个名字引用他）' }),
      name: h('input', { class: 'input', value: data.name || '', placeholder: '岚（显示在名字牌上的名字）' }),
      color: h('input', { class: 'input input-color', type: 'color', value: data.color || '#3f5bd9' }),
      description: h('textarea', { class: 'input', rows: '3', placeholder: '一句话介绍这个角色' }, data.description || ''),
      tags: h('input', { class: 'input', value: (data.tags || []).join('、'), placeholder: '主角、剑客、嘴硬（用、或,分隔）' }),
      notes: h('textarea', { class: 'input', rows: '3', placeholder: '给导演模型的补充说明：说话习惯、禁忌、秘密……' }, data.notes || ''),
      keys: h('input', { class: 'input', value: (data.keys || []).join('、'), placeholder: '留空则自动用「显示名 / id」；也可以写别名' }),
      order: h('input', { class: 'input input-sm', type: 'number', value: String(data.order ?? 200) }),
      constant: h('input', { type: 'checkbox', checked: !!data.constant }),
      recursive: h('input', { type: 'checkbox', checked: data.recursive !== false }),
    };
    const body = h('div', { class: 'form' },
      h('div', { class: 'form-row' },
        h('label', null, h('span', null, 'id'), fields.id),
        h('label', null, h('span', null, '显示名（名字牌上的字）'), fields.name),
        h('label', { class: 'form-color' }, h('span', null, '配色'), fields.color)
      ),
      h('label', null, h('span', null, '简介'), fields.description),
      h('label', null, h('span', null, '标签'), fields.tags),
      h('label', null, h('span', null, '给导演模型的备注'), fields.notes),
      h('div', { class: 'form-block' },
        h('div', { class: 'form-block-head' }, h('span', null, '什么时候把它发给导演模型')),
        h('label', { class: 'check-row' }, fields.constant,
          h('span', null, '常驻 —— 每一轮都注入。玩家自己扮演的角色应该打开它')),
        h('label', null, h('span', null, '触发词（剧情里出现这些词才注入；用、或,分隔）'), fields.keys),
        h('label', { class: 'form-order' }, h('span', null, '优先级（数字小的先注入）'), fields.order),
        h('label', { class: 'check-row' }, fields.recursive,
          h('span', null, '参与递归 —— 提到她时，她的设定里出现的别的名字也会一起翻出来（比如「临光」牵出整个临光家）。关掉它省预算，打开它防幻觉')),
        h('div', { class: 'form-hint' },
          '角色设定和世界书词条走同一套抓取。不写触发词也不开常驻的话，这个角色就不会被注入 —— 这样几十个角色的世界观也不会一次吃光上下文。'
        )
      ),
      h('div', { class: 'form-hint' },
        '角色卡不再绑定立绘：立绘库是一份独立清单，导演模型按文件名（角色_状态）自由调用。'
      )
    );

    const m = modal({
      title: isNew ? '新建角色卡' : `编辑角色卡 · ${existing.displayName || existing.id}`,
      subtitle: '保存后会写成 assets/characters/<id>.json',
      width: '760px',
      content: body,
      actions: [
        { label: '取消' },
        {
          label: '保存',
          kind: 'primary',
          onClick: async (close) => {
            const id = (fields.id.value || '').trim().replace(/[\\/:*?"<>|]/g, '_');
            if (!id) {
              toast('id 不能为空。', 'warn');
              return;
            }
            const payload = {
              id,
              name: (fields.name.value || '').trim() || id,
              color: fields.color.value || '#3f5bd9',
              description: fields.description.value.trim(),
              tags: fields.tags.value.split(/[、,，]/).map((s) => s.trim()).filter(Boolean),
              notes: fields.notes.value.trim(),
              keys: fields.keys.value.split(/[、,，]/).map((s) => s.trim()).filter(Boolean),
              order: Number(fields.order.value) || 200,
              constant: fields.constant.checked,
              recursive: fields.recursive.checked,
            };
            try {
              await api.writeCard(payload, `${id}.json`, { overwrite: !isNew });
              toast('角色卡已保存。', 'ok');
              close();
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
  async function uploadFiles(files) {
    if (!files.length) return;
    const tab = currentTab();
    let ok = 0;
    const errors = [];
    for (const file of files) {
      try {
        const res = await api.uploadAsset(tab.id, file);
        ok++;
        if (res.name !== file.name) errors.push(`${file.name} → 已重命名为 ${res.name}`);
      } catch (err) {
        errors.push(`${file.name}：${err.message}`);
      }
    }
    if (ok) toast(`已导入 ${ok} 个文件。`, 'ok');
    if (errors.length) toast(errors[0], 'warn', 4200);
    await load(true);
  }

  async function removeAsset(type, name) {
    const yes = await confirmDialog({
      title: '删除素材',
      message: `确定要删除「${name}」吗？文件会从磁盘上移除，无法撤销。`,
      okLabel: '删除',
      danger: true,
    });
    if (!yes) return;
    try {
      await api.deleteAsset(type, name);
      toast('已删除。', 'ok');
      await load(true);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function copyName(name) {
    const text = name.replace(/\.[^.]+$/, '');
    navigator.clipboard?.writeText(text).then(
      () => toast(`已复制「${text}」，可直接写进脚本。`, 'ok'),
      () => toast('复制失败，请手动选择文件名。', 'warn')
    );
  }

  async function load(force = false) {
    if (state.loading && !force) return;
    state.loading = true;
    if (force) renderTab();
    try {
      const assets = await api.listAssets('all');
      state.data = { audio: [], ...assets };
      state.loading = false;
      renderTab();
      if (typeof ctx.onAssetsChanged === 'function') ctx.onAssetsChanged(state.data);
    } catch (err) {
      state.loading = false;
      clear(content);
      content.appendChild(h('div', { class: 'empty is-error' }, err.message));
    }
  }

  setTab('sprites');
  state.loading = true;
  renderTab();

  return {
    el,
    activate() {
      load(true);
    },
    refresh: () => load(true),
    get assets() {
      return state.data;
    },
  };
}

export default createAssetsView;
