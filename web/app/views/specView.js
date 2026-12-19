/**
 * 首言 · 格式速查面板（应用内手册）
 */

import { h, modal, clear } from '../dom.js';
import { iconEl } from '../icons.js';
import { SPEC_GROUPS, EFFECT_TABLE, POSITION_TABLE, NAMING_RULES } from '../engine/spec.js';

export function openSpec({ initialGroup = null } = {}) {
  const listHost = h('div', { class: 'spec-list' });
  const search = h('input', { class: 'input spec-search', type: 'search', placeholder: '搜索指令、关键字，例如 input / 闪白 / 立绘' });

  const render = (keyword = '', onlyGroup = null) => {
    clear(listHost);
    const kw = keyword.trim().toLowerCase();
    let hits = 0;
    for (const group of SPEC_GROUPS) {
      if (onlyGroup && group.id !== onlyGroup) continue;
      const items = group.items.filter((item) => {
        if (!kw) return true;
        return (item.syntax + item.desc).toLowerCase().includes(kw);
      });
      if (!items.length) continue;
      hits += items.length;
      listHost.appendChild(
        h('section', { class: 'spec-group' },
          h('header', { class: 'spec-group-head' },
            h('h4', null, group.title),
            h('span', { class: 'spec-group-hint' }, group.hint)
          ),
          h('div', { class: 'spec-items' },
            items.map((item) =>
              h('div', { class: 'spec-item' },
                h('code', { class: 'spec-syntax' }, item.syntax),
                h('span', { class: 'spec-desc' }, item.desc)
              )
            )
          )
        )
      );
    }

    if (kw) {
      const effectHits = EFFECT_TABLE.filter((e) => (e.name + e.desc).toLowerCase().includes(kw));
      const posHits = POSITION_TABLE.filter((e) => (e.name + e.desc).toLowerCase().includes(kw));
      if (effectHits.length) {
        hits += effectHits.length;
        listHost.appendChild(tableSection('过渡效果 with:', effectHits));
      }
      if (posHits.length) {
        hits += posHits.length;
        listHost.appendChild(tableSection('立绘位置 at:', posHits));
      }
    } else {
      listHost.appendChild(tableSection('过渡效果 with:', EFFECT_TABLE));
      listHost.appendChild(tableSection('立绘位置 at:', POSITION_TABLE));
      listHost.appendChild(
        h('section', { class: 'spec-group' },
          h('header', { class: 'spec-group-head' }, h('h4', null, '素材命名约定')),
          h('div', { class: 'spec-items' }, NAMING_RULES.map((r) => h('div', { class: 'spec-item' }, h('span', { class: 'spec-desc' }, r))))
        )
      );
    }

    if (!hits) listHost.appendChild(h('div', { class: 'empty' }, '没有匹配的指令。'));
  };

  const tableSection = (title, rows) =>
    h('section', { class: 'spec-group' },
      h('header', { class: 'spec-group-head' }, h('h4', null, title)),
      h('div', { class: 'spec-table' },
        rows.map((r) => h('div', { class: 'spec-row' }, h('code', null, r.name), h('span', null, r.desc)))
      )
    );

  search.addEventListener('input', () => render(search.value));

  const content = h('div', { class: 'spec-wrap' },
    h('div', { class: 'spec-toolbar' },
      h('span', { class: 'spec-toolbar-ic' }, iconEl('script')),
      search
    ),
    listHost
  );

  render('', initialGroup);

  return modal({
    title: 'VNScript 格式速查',
    subtitle: '写剧情存档时对照这一页即可；完整版见 docs/VNScript-叙事脚本格式规范.md',
    width: '860px',
    content,
  });
}

export default openSpec;
