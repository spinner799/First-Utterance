/**
 * 首言 · VNScript 格式速查
 * 顶栏的「格式」与播放界面右上角的「格式」用的是同一份。
 */

import { h } from '../core/dom.js';
import { panel } from '../core/kit.js';
import { SPEC_GROUPS, EFFECT_TABLE, POSITION_TABLE, NAMING_RULES } from '../engine/spec.js';

export function createSpecView() {
  const el = h('div', { class: 'ak-spec' });

  for (const group of SPEC_GROUPS) {
    el.appendChild(
      panel({
        title: group.title,
        children: h('div', { class: 'ak-spec__group' },
          group.hint ? h('p', { class: 'ak-spec__hint' }, group.hint) : null,
          h('div', { class: 'ak-spec__items' },
            group.items.map((item) =>
              h('div', { class: 'ak-spec__item' },
                h('code', { class: 'ak-code ak-spec__syntax' }, item.syntax),
                h('span', { class: 'ak-spec__desc' }, item.desc)
              )
            )
          )
        ),
      })
    );
  }

  el.appendChild(
    panel({
      title: '过渡效果',
      sub: 'EFFECT',
      children: h('div', { class: 'ak-spec__grid' },
        EFFECT_TABLE.map((e) => h('div', { class: 'ak-spec__cell' }, h('code', { class: 'ak-code' }, e.name), h('span', null, e.desc)))
      ),
    })
  );

  el.appendChild(
    panel({
      title: '立绘位置',
      sub: 'POSITION',
      children: h('div', { class: 'ak-spec__grid' },
        POSITION_TABLE.map((p) => h('div', { class: 'ak-spec__cell' }, h('code', { class: 'ak-code' }, p.name), h('span', null, p.desc)))
      ),
    })
  );

  el.appendChild(
    panel({
      title: '命名与素材约定',
      sub: 'NAMING',
      children: h('ul', { class: 'ak-spec__rules' }, NAMING_RULES.map((r) => h('li', null, r))),
    })
  );

  return { el };
}

export default createSpecView;
