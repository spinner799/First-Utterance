/**
 * 首言 · 「角色与素材」界面
 * ------------------------------------------------------------
 * 四个分类：立绘 / 角色卡 / 背景 / 音频。
 *   · 图片与音频：拖进来或点「上传」，点一下卡片看大图
 *   · 角色卡：.json，可视化编辑（名字 / id / 配色 / 简介 / 标签），也能直接改 JSON
 * 素材名就是剧本里 @show / @bg 写的那一串，引擎不做任何名字映射。
 */

import { h, clear, fmtSize, toast, modal, confirmDialog, escapeHtml } from '../core/dom.js';
import { iconEl } from '../core/icons.js';
import { btn, iconBtn, tag, pageHead, empty, notice, field, searchInput, subtabs } from '../core/kit.js';
import { api } from '../core/api.js';

const TABS = [
  { id: 'sprites', label: '立绘', icon: 'sprite', accept: 'image/*', hint: '剧本里写 @show 立绘名 at 位置 —— 文件名就是立绘名，建议写成「角色_状态」。' },
  { id: 'characters', label: '角色卡', icon: 'card', accept: '.json,application/json', hint: '角色卡决定名字牌的显示名与配色；台词里写的是角色卡的名字。' },
  { id: 'backgrounds', label: '背景', icon: 'background', accept: 'image/*', hint: '剧本里写 @bg 背景名 —— 文件名就是背景名。' },
  { id: 'audio', label: '音频', icon: 'audio', accept: 'audio/*', hint: '音频是预留功能：@bgm / @se 能被解析与播放，但目前不影响剧情。' },
];

const PAGE = 120;

export function createAssetsView(ctx = {}) {
  const state = {
    tab: 'sprites',
    assets: { sprites: [], characters: [], backgrounds: [], audio: [] },
    loading: true,
    error: '',
    q: '',
    limit: PAGE,
  };

  const tabsEl = h('div', { class: 'ak-tabs' });
  const hintEl = h('p', { class: 'ak-tab__hint' });
  const gridEl = h('div', { class: 'ak-grid' });
  const countEl = h('div', { class: 'ak-stats' });
  const moreEl = h('div', { class: 'ak-more' });

  const search = searchInput({
    placeholder: '按文件名筛选…',
    onInput: (v) => {
      state.q = v.trim().toLowerCase();
      state.limit = PAGE;
      renderGrid();
    },
  });

  const uploadInput = h('input', { type: 'file', multiple: true, style: 'display:none' });
  uploadInput.addEventListener('change', async () => {
    const files = [...(uploadInput.files || [])];
    uploadInput.value = '';
    if (files.length) await upload(files);
  });

  const uploadBtn = btn({ label: '上传', icon: 'upload', kind: 'primary', onClick: () => uploadInput.click() });
  const newCardBtn = btn({ label: '新建角色卡', icon: 'plus', kind: 'accent', onClick: () => openCardEditor(null) });

  const dropzone = h('section', { class: 'ak-drop' },
    h('div', { class: 'ak-toolbar' },
      countEl,
      h('div', { class: 'ak-spacer' }),
      h('div', { class: 'ak-search-box' }, iconEl('search'), search),
      newCardBtn,
      uploadBtn
    ),
    hintEl,
    gridEl,
    moreEl
  );

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-drag');
  });
  dropzone.addEventListener('dragleave', (e) => {
    if (!dropzone.contains(e.relatedTarget)) dropzone.classList.remove('is-drag');
  });
  dropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-drag');
    const files = [...(e.dataTransfer?.files || [])];
    if (files.length) await upload(files);
  });

  const el = h('div', { class: 'ak-page' },
    pageHead({
      idx: '03',
      title: '角色与素材',
      en: 'ASSETS',
      sub: '立绘、背景、角色卡都放在 assets/ 下。素材名即剧本里写的名字，改文件名等于改剧本里的写法。',
    }),
    tabsEl,
    dropzone,
    uploadInput
  );

  /* ---------------------------------------------------------------- 数据 */

  async function refresh() {
    state.loading = true;
    state.error = '';
    renderGrid();
    try {
      const all = await api.listAssets('all');
      state.assets = {
        sprites: all.sprites || [],
        characters: all.characters || [],
        backgrounds: all.backgrounds || [],
        audio: all.audio || [],
      };
    } catch (err) {
      state.error = err.message || String(err);
    } finally {
      state.loading = false;
      renderTabs();
      renderGrid();
    }
  }

  function currentList() {
    const list = state.assets[state.tab] || [];
    if (!state.q) return list;
    return list.filter((f) => String(f.name || '').toLowerCase().includes(state.q));
  }

  /* ---------------------------------------------------------------- 渲染 */

  function renderTabs() {
    clear(tabsEl);
    tabsEl.appendChild(
      subtabs(
        TABS.map((t) => ({ ...t, label: `${t.label} ${(state.assets[t.id] || []).length}` })),
        state.tab,
        (id) => {
          state.tab = id;
          state.q = '';
          state.limit = PAGE;
          search.value = '';
          renderTabs();
          renderGrid();
        }
      )
    );
    const tab = TABS.find((t) => t.id === state.tab);
    hintEl.textContent = tab.hint;
    uploadInput.setAttribute('accept', tab.accept);
    newCardBtn.style.display = state.tab === 'characters' ? '' : 'none';
  }

  function renderGrid() {
    clear(gridEl);
    clear(moreEl);
    clear(countEl);

    const tab = TABS.find((t) => t.id === state.tab);
    const list = currentList();
    countEl.appendChild(h('div', { class: 'ak-stat' }, h('b', null, String(list.length)), h('span', null, tab.label)));

    if (state.loading) {
      gridEl.appendChild(empty({ icon: 'refresh', text: '正在读取素材库…' }));
      return;
    }
    if (state.error) {
      gridEl.appendChild(empty({ icon: 'warning', title: '读取失败', text: state.error, error: true }));
      return;
    }
    if (!list.length) {
      gridEl.appendChild(
        state.q
          ? empty({ icon: 'search', title: '没有匹配的素材', text: `文件名里没有「${state.q}」。` })
          : empty({
              icon: tab.icon,
              title: `还没有${tab.label}`,
              text: '把文件拖进这个区域，或者点右上角的「上传」。',
              action: btn({ label: '上传', icon: 'upload', kind: 'primary', onClick: () => uploadInput.click() }),
            })
      );
      return;
    }

    const shown = list.slice(0, state.limit);
    if (state.tab === 'characters') for (const card of shown) gridEl.appendChild(cardTile(card));
    else for (const file of shown) gridEl.appendChild(fileTile(file, tab));

    if (list.length > shown.length) {
      moreEl.appendChild(
        btn({
          label: `再显示 ${Math.min(PAGE, list.length - shown.length)} 个（还剩 ${list.length - shown.length} 个）`,
          kind: 'line',
          onClick: () => {
            state.limit += PAGE;
            renderGrid();
          },
        })
      );
    }
  }

  function fileTile(file, tab) {
    const isImage = /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(file.name);
    const isAudio = /\.(mp3|ogg|wav|m4a|flac)$/i.test(file.name);
    const thumb = isImage
      ? h('div', { class: 'ak-card__thumb' }, h('img', { src: file.url, alt: file.name, loading: 'lazy', draggable: 'false' }))
      : h('div', { class: 'ak-card__thumb is-file' }, iconEl(isAudio ? 'audio' : 'archive'), h('span', null, (file.name.split('.').pop() || '').toUpperCase()));

    return h('article', { class: 'ak-card', title: file.name, onclick: () => preview(file, tab, isImage, isAudio) },
      thumb,
      h('div', { class: 'ak-card__body' },
        h('div', { class: 'ak-card__name' }, file.name),
        h('div', { class: 'ak-card__meta' }, h('span', { class: 'ak-num' }, fmtSize(file.size)))
      ),
      h('div', { class: 'ak-card__actions' },
        iconBtn({ icon: 'copy', title: '复制素材名', small: true, stop: true, onClick: () => copyName(file.name) }),
        iconBtn({ icon: 'trash', title: '删除', small: true, danger: true, stop: true, onClick: () => removeFile(tab.id, file) })
      )
    );
  }

  function cardTile(card) {
    const data = card.data || {};
    const name = card.displayName || card.id || card.name;
    // 角色卡没写配色时用主强调色；橙色在舟味 v2 里只做小圆点
    const color = card.color || 'var(--ak-blue)';
    const broken = !!card.error;

    return h('article', { class: ['ak-card', 'is-char', broken ? 'is-broken' : ''], onclick: () => openCardEditor(card) },
      h('div', { class: 'ak-card__thumb is-char', style: { '--char-color': color } },
        h('span', { class: 'ak-card__initial' }, [...String(name || '?').trim()][0] || '?')
      ),
      h('div', { class: 'ak-card__body' },
        h('div', { class: 'ak-card__name' }, name),
        h('div', { class: 'ak-card__meta' },
          h('span', { class: 'ak-num' }, card.id || card.name),
          card.emotions && card.emotions.length ? [h('span', { class: 'ak-dot' }), h('span', { class: 'ak-num' }, `${card.emotions.length} 状态`)] : null
        ),
        card.description ? h('div', { class: 'ak-card__desc' }, card.description) : null,
        card.tags && card.tags.length ? h('div', { class: 'ak-card__tags' }, card.tags.slice(0, 4).map((t) => tag(t))) : null,
        broken ? h('div', { class: 'ak-card__desc is-bad' }, card.error) : null
      ),
      h('div', { class: 'ak-card__actions' },
        iconBtn({ icon: 'edit', title: '编辑角色卡', small: true, stop: true, onClick: () => openCardEditor(card) }),
        iconBtn({ icon: 'trash', title: '删除', small: true, danger: true, stop: true, onClick: () => removeFile('characters', card) })
      )
    );
  }

  /* ---------------------------------------------------------------- 操作 */

  function copyName(name) {
    const done = () => toast(`已复制「${name}」`, 'ok');
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(name).then(done, () => fallback());
    else fallback();

    function fallback() {
      const ta = h('textarea', { value: name, style: 'position:fixed;opacity:0' });
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        done();
      } catch {
        toast('复制失败，请手动选中文件名', 'warn');
      }
      ta.remove();
    }
  }

  function preview(file, tab, isImage, isAudio) {
    modal({
      title: file.name,
      subtitle: `${tab.label} · ${fmtSize(file.size)}`,
      width: '880px',
      content: h('div', { class: 'ak-preview' },
        isImage
          ? h('img', { class: 'ak-preview__img', src: file.url, alt: file.name })
          : isAudio
          ? h('audio', { class: 'ak-preview__audio', src: file.url, controls: true })
          : empty({ icon: 'archive', text: '这个格式没法直接预览。' }),
        h('div', { class: 'ak-preview__foot' },
          h('code', { class: 'ak-code' }, file.name),
          h('div', { class: 'ak-spacer' }),
          btn({ label: '复制素材名', icon: 'copy', kind: 'line', size: 'sm', onClick: () => copyName(file.name) }),
          btn({
            label: '删除',
            icon: 'trash',
            kind: 'danger',
            size: 'sm',
            onClick: (e) => {
              e.stopPropagation();
              removeFile(tab.id, file);
            },
          })
        )
      ),
    });
  }

  async function upload(files) {
    const type = state.tab;
    let ok = 0;
    const failed = [];
    const renamed = [];
    for (const file of files) {
      try {
        const res = await api.uploadAsset(type, file);
        ok++;
        if (res && res.name && res.name !== file.name) renamed.push(`「${file.name}」重名，已改名为「${res.name}」`);
      } catch (err) {
        failed.push(`${file.name}：${err.message}`);
      }
    }
    if (ok) toast(`已上传 ${ok} 个文件`, 'ok');
    if (renamed.length) toast(renamed.join('\n'), 'warn', 5200);
    if (failed.length) toast(failed.join('\n'), 'error', 5200);
    await refresh();
  }

  async function removeFile(type, file) {
    const ok = await confirmDialog({
      title: '删除素材',
      message: `确定要删除「${file.name}」吗？\n已经写进剧本里的引用会失效，这一步无法撤销。`,
      okLabel: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteAsset(type, file.name);
      toast('已删除', 'ok');
      await refresh();
    } catch (err) {
      toast(err.message, 'error', 4200);
    }
  }

  /** 角色卡编辑器：左边表单，右边可以切到原始 JSON */
  function openCardEditor(card) {
    const isNew = !card;
    const data = { ...(card?.data || {}) };

    const idInput = h('input', { class: 'ak-input', value: isNew ? '' : card.id || card.name.replace(/\.json$/i, ''), placeholder: '英文或拼音，例如 lan' });
    const nameInput = h('input', { class: 'ak-input', value: data.name || '', placeholder: '台词里写的名字，例如 岚' });
    const colorInput = h('input', { class: 'ak-input', type: 'color', value: /^#[0-9a-f]{6}$/i.test(data.color || '') ? data.color : '#ff6a13' });
    const descInput = h('textarea', { class: 'ak-textarea', rows: '3', placeholder: '一句话介绍这个角色（只给作者自己看）' }, data.description || '');
    const tagsInput = h('input', { class: 'ak-input', value: Array.isArray(data.tags) ? data.tags.join('，') : '', placeholder: '用逗号分隔' });
    const raw = h('textarea', { class: 'ak-textarea ak-textarea--mono', rows: '14', spellcheck: 'false' }, JSON.stringify(data, null, 2));

    const formPane = h('div', { class: 'ak-form' },
      h('div', { class: 'ak-form__row' }, field('角色 id', idInput, '决定文件名（<id>.json）与重名判定'), field('显示名', nameInput, '名字牌上显示的名字')),
      h('div', { class: 'ak-form__row' }, field('名字牌配色', colorInput), field('标签', tagsInput)),
      field('简介', descInput)
    );
    const rawPane = h('div', { class: 'ak-form' },
      notice({ kind: 'warn', icon: 'warning', text: '这里改的是整张卡的原始 JSON。表单里的字段（id / 显示名 / 配色 / 简介 / 标签）会覆盖同名键，其余键原样保留。' }),
      raw
    );

    let mode = 'form';
    const panes = h('div', null, formPane);
    const switcher = h('div', { class: 'ak-tabs' });

    const TAB_ITEMS = [
      { id: 'form', label: '表单', icon: 'edit' },
      { id: 'raw', label: '原始 JSON', icon: 'script' },
    ];
    const onSwitch = (id) => {
      if (id === mode) return;
      if (mode === 'form' && id === 'raw') {
        /* 切到 JSON：把表单当前值合并进去，免得两边对不上 */
        syncDataFromForm();
        raw.value = JSON.stringify(data, null, 2);
      } else if (mode === 'raw' && id === 'form') {
        try {
          const parsed = JSON.parse(raw.value || '{}');
          Object.assign(data, parsed);
          fillForm(parsed);
        } catch (err) {
          toast(`JSON 解析失败：${err.message}`, 'error', 4200);
          return;
        }
      }
      mode = id;
      clear(panes).appendChild(mode === 'form' ? formPane : rawPane);
      clear(switcher).appendChild(subtabs(TAB_ITEMS, mode, onSwitch));
    };
    switcher.appendChild(subtabs(TAB_ITEMS, mode, onSwitch));

    function fillForm(d) {
      idInput.value = d.id || idInput.value;
      nameInput.value = d.name || '';
      if (/^#[0-9a-f]{6}$/i.test(d.color || '')) colorInput.value = d.color;
      descInput.value = d.description || '';
      tagsInput.value = Array.isArray(d.tags) ? d.tags.join('，') : '';
    }

    function syncDataFromForm() {
      if (mode === 'raw') {
        try {
          Object.assign(data, JSON.parse(raw.value || '{}'));
        } catch {
          /* 保存时会再校验一次 */
        }
      }
      data.id = idInput.value.trim();
      data.name = nameInput.value.trim();
      data.color = colorInput.value;
      data.description = descInput.value.trim();
      data.tags = tagsInput.value
        .split(/[,，、\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      return data;
    }

    modal({
      title: isNew ? '新建角色卡' : `编辑角色卡 · ${card.displayName || card.id}`,
      subtitle: isNew ? '会写入 assets/characters/<id>.json' : card.name,
      width: '680px',
      content: h('div', { class: 'ak-form' }, switcher, panes),
      actions: [
        { label: '取消', kind: 'line' },
        {
          label: '保存',
          kind: 'primary',
          onClick: async (close) => {
            const next = syncDataFromForm();
            if (!next.id) {
              toast('先填角色 id', 'warn');
              idInput.focus();
              return;
            }
            if (!next.name) next.name = next.id;
            try {
              await api.writeCard(next, `${next.id}.json`, { overwrite: true });
              close();
              toast('角色卡已保存', 'ok');
              await refresh();
            } catch (err) {
              toast(err.message, 'error', 4200);
            }
          },
        },
      ],
    });
  }

  /* ---------------------------------------------------------------- 接口 */

  /* 界面一建出来就把数据拉回来（三个界面是同时建好的，不能等 activate） */
  refresh();

  return {
    el,
    activate() {
      if (!state.assets.sprites.length && !state.loading) refresh();
    },
    refresh,
    renderTabs,
  };
}

export default createAssetsView;
