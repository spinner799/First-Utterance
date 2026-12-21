/**
 * 首言 · 「故事」界面
 * ------------------------------------------------------------
 * 列出 saves/ 里的全部剧本（.vns），并负责新建 / 导入 / 重命名 / 删除。
 * 「开始游戏」把存档交给播放器，「编辑」交给剧本编辑器。
 */

import { h, clear, fmtSize, fmtRelative, toast, modal, confirmDialog, promptDialog } from '../core/dom.js';
import { iconEl } from '../core/icons.js';
import { btn, iconBtn, tag, panel, pageHead, empty, notice, field, searchInput, stats } from '../core/kit.js';
import { api } from '../core/api.js';
import { isTheme } from '../core/theme.js';
import { structureBar } from '../core/art5.js';
import { storyCadence6 } from '../core/art6.js';
import { threadBar } from '../core/art7.js';
import { TEMPLATES } from '../engine/templates.js';

export function createStoryView(ctx = {}) {
  const state = {
    saves: [],
    worlds: [],
    loading: true,
    error: '',
    q: '',
  };

  const listEl = h('div', { class: ['ak-list', isTheme('v7') ? 'ak-list--stories' : ''] });
  /* 统计条：kit 的 stats() 返回的是整块 .ak-stats 元素，这里只占个不生成盒子的槽位 */
  const statsEl = h('div', { style: 'display:contents' });
  const search = searchInput({
    placeholder: '搜索标题 / 作者 / 世界 / 简介…',
    onInput: (v) => {
      state.q = v.trim().toLowerCase();
      renderList();
    },
  });

  const el = h('div', { class: 'ak-page' },
    pageHead({
      idx: '01',
      title: '故事',
      en: 'STORY',
      sub: '每个故事是一份 .vns 剧本：手写开局，演到第一个行动节点，之后交给导演模型续写。',
      actions: [
        btn({ label: '导入剧本', icon: 'upload', kind: 'line', onClick: importScript }),
        btn({ label: '新建故事', icon: 'plus', kind: 'primary', onClick: openCreate }),
      ],
    }),
    h('div', { class: 'ak-toolbar' }, statsEl, h('div', { class: 'ak-spacer' }), h('div', { class: 'ak-search-box' }, iconEl('search'), search)),
    listEl
  );

  /* ---------------------------------------------------------------- 数据 */

  async function refresh() {
    state.loading = true;
    state.error = '';
    renderList();
    try {
      const [saves, worlds] = await Promise.all([api.listSaves(), api.listWorlds()]);
      state.saves = saves || [];
      state.worlds = worlds || [];
    } catch (err) {
      state.error = err.message || String(err);
    } finally {
      state.loading = false;
      renderList();
      renderStats();
    }
  }

  function filtered() {
    if (!state.q) return state.saves;
    const q = state.q;
    return state.saves.filter((s) =>
      [s.title, s.author, s.world, s.description, s.preview, s.id]
        .map((x) => String(x || '').toLowerCase())
        .some((x) => x.includes(q))
    );
  }

  function renderStats() {
    clear(statsEl);
    const total = state.saves.length;
    const lines = state.saves.reduce((n, s) => n + (s.lines || 0), 0);
    const inputs = state.saves.reduce((n, s) => n + (s.inputs || 0), 0);
    const node = stats([
      [String(total), '个故事'],
      [String(lines), '行剧本'],
      [String(inputs), '个行动节点'],
    ]);
    /* stats() 返回整块元素；万一哪天又改回返回数组，也别把整页渲染打断 */
    if (node instanceof Node) statsEl.append(node);
    else if (Array.isArray(node)) statsEl.append(h('div', { class: 'ak-stats' }, node));
  }

  /* ---------------------------------------------------------------- 列表 */

  function row(save) {
    const title = save.title || save.id;
    /* 标题以章节号开头（101 · …）就整个拿来做角标，否则取首字 */
    const num = /^(\d{1,3})/.exec(String(title).trim());
    const initial = num ? num[1] : [...String(title).trim()][0] || '故';
    const hasWorld = !!save.world;

    return h('article', { class: 'ak-row', dataset: { id: save.id } },
      h('div', { class: 'ak-row__ic' }, h('span', { class: ['ak-row__initial', num ? 'is-num' : ''] }, initial)),
      h('div', { class: 'ak-row__main' },
        h('div', { class: 'ak-row__title' },
          title,
          hasWorld ? tag(`世界 · ${save.world}`, 'accent') : tag('未绑定世界', 'warn'),
          save.author ? tag(save.author, 'cyan') : null
        ),
        h('div', { class: 'ak-row__sub' }, save.description || save.preview || '（还没有简介）'),
        h('div', { class: 'ak-row__meta' },
          h('span', { class: 'ak-num' }, `${save.lines || 0} 行`),
          h('span', { class: 'ak-dot' }),
          h('span', { class: 'ak-num' }, `${save.dialogues || 0} 句台词`),
          h('span', { class: 'ak-dot' }),
          h('span', { class: 'ak-num' }, `${save.inputs || 0} 个行动节点`),
          save.choices ? [h('span', { class: 'ak-dot' }), h('span', { class: 'ak-num' }, `${save.choices} 个选项`)] : null,
          h('span', { class: 'ak-dot' }),
          h('span', { class: 'ak-num' }, fmtSize(save.size)),
          h('span', { class: 'ak-dot' }),
          h('span', null, `${fmtRelative(save.mtime)}修改`)
        ),
        /* v5「澄金」结构条 / v6「圣迹」神谕节律线 / v7「星沙」行动节点线 */
        isTheme('v5') ? structureBar(save) : isTheme('v6') ? storyCadence6(save) : isTheme('v7') ? threadBar(save) : null
      ),
      h('div', { class: 'ak-row__actions' },
        btn({ label: '开始', icon: 'play', kind: 'primary', size: 'sm', onClick: () => ctx.openPlayer && ctx.openPlayer(save.id) }),
        iconBtn({ icon: 'edit', title: '编辑剧本', onClick: () => ctx.openEditor && ctx.openEditor(save.id) }),
        iconBtn({ icon: 'brush', title: '重命名', onClick: () => rename(save) }),
        iconBtn({ icon: 'trash', title: '删除', danger: true, onClick: () => remove(save) })
      )
    );
  }

  function renderList() {
    clear(listEl);
    if (state.loading) {
      listEl.appendChild(empty({ icon: 'refresh', text: '正在读取存档…' }));
      return;
    }
    if (state.error) {
      listEl.appendChild(empty({ icon: 'warning', title: '读取失败', text: state.error, error: true }));
      return;
    }
    const list = filtered();
    if (!list.length) {
      listEl.appendChild(
        state.saves.length
          ? empty({ icon: 'search', title: '没有匹配的故事', text: `没有标题、作者、世界或简介里带「${state.q}」的故事。` })
          : empty({
              icon: 'story',
              title: '还没有故事',
              text: '新建一个故事，或者把一份 .vns 剧本导入进来。',
              action: btn({ label: '新建故事', icon: 'plus', kind: 'primary', onClick: openCreate }),
            })
      );
      return;
    }
    for (const save of list) listEl.appendChild(row(save));
  }

  /* ---------------------------------------------------------------- 操作 */

  function openCreate() {
    const name = h('input', { class: 'ak-input', placeholder: '例如：雪山的访客' });
    const world = h('select', { class: 'ak-select' },
      h('option', { value: '' }, '（暂不绑定世界）'),
      state.worlds.map((w) => h('option', { value: w.name || w.id }, w.name || w.id))
    );
    const tplBox = h('div', { class: 'ak-tpl' });
    let tplId = TEMPLATES[0].id;

    const paintTpl = () => {
      clear(tplBox);
      for (const t of TEMPLATES) {
        tplBox.appendChild(
          h('button', {
            class: ['ak-tpl__item', t.id === tplId ? 'is-active' : ''],
            type: 'button',
            onclick: () => {
              tplId = t.id;
              paintTpl();
            },
          },
            h('b', null, t.label),
            h('span', null, t.desc)
          )
        );
      }
    };
    paintTpl();

    modal({
      title: '新建故事',
      subtitle: '会生成一份 .vns 剧本到 saves/ 目录',
      width: '560px',
      content: h('div', { class: 'ak-form' },
        field('故事标题', name),
        field('绑定世界', world, '剧本里的 @meta world 会被写成这个名字；之后可以在编辑器里改。'),
        h('div', { class: 'ak-field' }, h('span', { class: 'ak-field__label' }, '起始模板'), tplBox)
      ),
      actions: [
        { label: '取消', kind: 'line' },
        {
          label: '创建',
          kind: 'primary',
          onClick: async (close) => {
            const title = name.value.trim();
            if (!title) {
              name.focus();
              toast('先给故事起个名字', 'warn');
              return;
            }
            const tpl = TEMPLATES.find((t) => t.id === tplId) || TEMPLATES[0];
            const id = title.endsWith('.vns') ? title : `${title}.vns`;
            try {
              await api.writeSave(id, tpl.build(title, world.value), { create: true });
              close();
              toast('故事已创建', 'ok');
              await refresh();
            } catch (err) {
              toast(err.message, 'error', 4200);
            }
          },
        },
      ],
    });
    setTimeout(() => name.focus(), 120);
  }

  function importScript() {
    const input = h('input', { type: 'file', accept: '.vns,text/plain', style: 'display:none' });
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const id = file.name.toLowerCase().endsWith('.vns') ? file.name : `${file.name}.vns`;
        await api.writeSave(id, text, { create: true });
        toast(`已导入「${file.name}」`, 'ok');
        await refresh();
      } catch (err) {
        toast(err.message, 'error', 4200);
      } finally {
        input.remove();
      }
    });
    document.body.appendChild(input);
    input.click();
  }

  async function rename(save) {
    const to = await promptDialog({
      title: '重命名故事',
      subtitle: `当前文件名：${save.id}`,
      label: '新的标题',
      value: save.title || save.id.replace(/\.vns$/i, ''),
      okLabel: '重命名',
    });
    if (!to || to === save.title) return;
    try {
      await api.renameSave(save.id, to.endsWith('.vns') ? to : `${to}.vns`);
      toast('已重命名', 'ok');
      await refresh();
    } catch (err) {
      toast(err.message, 'error', 4200);
    }
  }

  async function remove(save) {
    const ok = await confirmDialog({
      title: '删除故事',
      message: `确定要删除「${save.title || save.id}」吗？\n它的剧本、剧情日志与全部存档点都会一起删掉，这一步无法撤销。`,
      okLabel: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteSave(save.id);
      toast('已删除', 'ok');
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
      if (!state.saves.length && !state.loading) refresh();
    },
    refresh,
  };
}

export default createStoryView;
