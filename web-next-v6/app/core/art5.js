/**
 * 首言 · v5「白描」的界面美术
 * ------------------------------------------------------------
 * 这一套主题在 JS 里按主题分支：页头的线稿拼贴、故事行的结构条、顶栏下的标尺都是真元素 ——
 * 它们要做 CSS 伪元素做不到的事（SVG 线稿、跟着数据变、跟着滚动走）。
 *
 * 所有 SVG 都是这里手写的静态字符串，不含任何模型输出，可以放心用 innerHTML。
 * 调色板与 tokens.css 保持一致：墨 #15171d / 钴蓝 #1f3fd0 / 淡紫蓝 #aeb8ea / 香槟金 #cdb98a。
 */

import { h } from './dom.js';

const INK = '#15171d';
const BLUE = '#1f3fd0';
const PERI = '#aeb8ea';
const GOLD = '#cdb98a';
const GOLD_HI = '#e6d8b4';
const GOLD_LO = '#a8905c';
const RED = '#c8362b';
const SHARD_LINE = '#9aa3c7';

/** 金箔圆盘（也是页头那个大字母）的圆心 */
const C = { x: 400, y: 130 };

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ------------------------------------------------------------------ 页头拼贴 */

function defs(id) {
  return `<defs>
    <linearGradient id="${id}-foil" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f5eed9"/><stop offset=".5" stop-color="#e7d9b3"/><stop offset="1" stop-color="#d4c092"/>
    </linearGradient>
    <filter id="${id}-speck" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency=".95" numOctaves="2" seed="9"/>
      <feColorMatrix values="0 0 0 0 .6  0 0 0 0 .47  0 0 0 0 .22  0 0 0 2.4 -1.32"/>
      <feComposite in2="SourceGraphic" operator="in"/>
    </filter>
    <pattern id="${id}-dots" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(20)"><circle cx="3" cy="3" r="1.35" fill="#fff"/></pattern>
    <linearGradient id="${id}-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>
    <mask id="${id}-mask"><rect x="150" y="120" width="160" height="140" fill="url(#${id}-fade)"/></mask>
  </defs>`;
}

/** 金环：外圈一道粗弧（缺口朝左下，不压标题）、一圈虚线、一圈细线；「世界」页多一道月牙 */
function rings(v) {
  return `<g class="ak5-hero__orbit" fill="none" stroke="${GOLD}">
    <circle cx="${C.x}" cy="${C.y}" r="120" stroke-width="2.4" stroke-dasharray="520 234" transform="rotate(-169 ${C.x} ${C.y})"/>
    <circle cx="${C.x}" cy="${C.y}" r="106" stroke-width=".8" stroke-dasharray="2 6"/>
    <circle cx="${C.x}" cy="${C.y}" r="92" stroke-width="1.2"/>
    ${v === 2 ? `<circle cx="${C.x}" cy="${C.y}" r="106" stroke="${GOLD_HI}" stroke-width="13" stroke-linecap="round" stroke-dasharray="150 516" transform="rotate(205 ${C.x} ${C.y})"/>` : ''}
  </g>`;
}

function disc(id) {
  return `<circle cx="${C.x}" cy="${C.y}" r="80" fill="url(#${id}-foil)"/>
  <circle cx="${C.x}" cy="${C.y}" r="80" fill="#fff" filter="url(#${id}-speck)" opacity=".62"/>`;
}

/** 蓝图框：钴蓝主框 + 错开一格的淡紫蓝副框，角上用短线连起来 */
function frames() {
  return `<g class="ak5-hero__frames" fill="none">
    <rect x="232" y="34" width="330" height="204" stroke="${BLUE}" stroke-width="1.2"/>
    <path d="M397 27v7M397 232v7M225 136h7M555 136h7" stroke="${BLUE}" stroke-width="1"/>
    <rect x="256" y="56" width="330" height="204" stroke="${PERI}" stroke-width="1"/>
    <path d="M232 34 256 56M562 34 586 56M232 238 256 260" stroke="${PERI}" stroke-width=".8"/>
    <g fill="${PERI}"><rect x="253" y="53" width="6" height="6"/><rect x="583" y="53" width="6" height="6"/></g>
  </g>`;
}

/** 右侧的竖向虚线轴：「故事 / 素材」挂空心圆，「世界」挂刻度 */
function axis(v) {
  const line = `<path d="M506 0V280" stroke-dasharray="7 5"/>`;
  if (v === 2) {
    let ticks = '';
    for (let i = 0; i < 22; i++) {
      const y = 22 + i * 10;
      ticks += `<path d="M506 ${y}h${i % 5 === 0 ? 12 : 6}"/>`;
      if (i % 5 === 0) ticks += `<text x="524" y="${y + 3}" class="ak5-hero__mono" font-size="7.5" fill="${BLUE}" stroke="none" letter-spacing="1">${(220 - i * 10).toFixed(0)}</text>`;
    }
    return `<g class="ak5-hero__axis" fill="none" stroke="${BLUE}" stroke-width=".9">${line}${ticks}</g>`;
  }
  const sq = v === 3;
  return `<g class="ak5-hero__axis" fill="none" stroke="${BLUE}" stroke-width=".9">
    ${line}
    ${sq
      ? `<g fill="#fff"><rect x="495" y="52" width="22" height="22" stroke="${PERI}"/><rect x="500" y="112" width="13" height="13"/><rect x="502.5" y="154" width="8" height="8" stroke="${PERI}"/></g>`
      : `<circle cx="506" cy="66" r="22" stroke="${PERI}"/><circle cx="506" cy="122" r="14"/><circle cx="506" cy="164" r="9" stroke="${PERI}"/><circle cx="506" cy="196" r="5.5"/>`}
  </g>`;
}

/** 左侧压角的小拼贴：钴蓝色块 + 网点 + 香槟金方块 / 等高线 / 叠框 + 像素阶梯 */
function leftBlock(id, v) {
  if (v === 2) {
    return `<g class="ak5-hero__patch" fill="none" stroke="${GOLD_LO}" stroke-width=".9">
      <ellipse cx="222" cy="192" rx="46" ry="32" transform="rotate(-14 222 192)"/>
      <ellipse cx="224" cy="192" rx="35" ry="23" transform="rotate(-10 224 192)"/>
      <ellipse cx="226" cy="191" rx="24" ry="15" transform="rotate(-6 226 191)"/>
      <ellipse cx="228" cy="190" rx="13" ry="7.5"/>
      <path d="M170 150h8M174 146v8" stroke="${GOLD}"/>
      <text x="176" y="140" class="ak5-hero__mono" font-size="7.5" fill="${GOLD_LO}" stroke="none" letter-spacing="1.2">ALT 1,280</text>
    </g>`;
  }
  if (v === 3) {
    return `<g class="ak5-hero__patch">
      <g fill="#fff" stroke="${PERI}" stroke-width="1">
        <rect x="176" y="124" width="72" height="98"/><rect x="190" y="138" width="72" height="98"/><rect x="204" y="152" width="72" height="86"/>
      </g>
      <rect x="204" y="152" width="72" height="86" fill="url(#${id}-dots)" opacity=".5"/>
      <rect x="276" y="210" width="14" height="14" fill="#c9cbd2"/><rect x="290" y="224" width="14" height="14" fill="#9297a3"/>
      <rect x="276" y="224" width="14" height="14" fill="${BLUE}"/>
    </g>`;
  }
  return `<g class="ak5-hero__patch">
    <rect x="196" y="140" width="66" height="98" fill="${BLUE}"/>
    <rect x="196" y="140" width="66" height="98" fill="url(#${id}-dots)" mask="url(#${id}-mask)"/>
    <rect x="262" y="196" width="44" height="42" fill="${GOLD_HI}"/>
    <rect x="262" y="196" width="10" height="10" fill="${INK}"/>
  </g>`;
}

/** 黑色标签条：五个渐淡的金点 + 一行等宽小字 */
function labelBar(text, x = 232, y = 6, w = 210) {
  let dots = '';
  for (let i = 0; i < 5; i++) dots += `<circle cx="${x + 11 + i * 8}" cy="${y + 10}" r="1.9" fill="${GOLD}" fill-opacity="${(1 - i * 0.17).toFixed(2)}"/>`;
  return `<g class="ak5-hero__label">
    <rect x="${x}" y="${y}" width="${w}" height="20" fill="${INK}"/>
    ${dots}
    <text x="${x + 56}" y="${y + 13.3}" class="ak5-hero__mono" font-size="8.5" fill="#fff" letter-spacing="2.4">${esc(text)}</text>
  </g>`;
}

/** 大字母：墨色衬线体，左右各错开一点的朱红与钴蓝（色差） */
function bigLetter(ch) {
  const y = C.y + 60;
  return `<g class="ak5-hero__letter" text-anchor="middle" font-size="172" font-weight="700">
    <text x="${C.x - 3.4}" y="${y}" fill="${RED}" opacity=".5">${esc(ch)}</text>
    <text x="${C.x + 3.4}" y="${y}" fill="${BLUE}" opacity=".55">${esc(ch)}</text>
    <text x="${C.x}" y="${y}" fill="${INK}">${esc(ch)}</text>
  </g>`;
}

/** 白色碎片：细边白片斜着压在圆盘与框的边缘上 */
const SHARDS = {
  1: ['150,92 168,80 236,150 224,160', '474,18 496,8 566,94 554,104', '268,206 286,196 356,246 346,256', '522,168 542,158 608,212 598,224', '316,6 332,2 376,52 366,58'],
  2: ['160,70 178,58 250,124 238,134', '470,28 490,18 560,100 548,110', '290,214 308,204 372,250 362,260', '530,150 548,140 606,196 596,208'],
  3: ['150,60 170,48 238,118 226,128', '478,14 498,4 572,88 560,98', '300,208 318,198 384,246 374,256', '524,180 544,170 610,226 600,238', '404,238 420,230 462,262 452,270'],
};
function shards(v) {
  return `<g class="ak5-hero__shards" fill="#fff" stroke="${SHARD_LINE}" stroke-width=".8" stroke-linejoin="round">${(SHARDS[v] || SHARDS[1]).map((p) => `<polygon points="${p}"/>`).join('')}</g>`;
}

/** 折纸鸽：白面钴蓝细线 */
function dove(x, y, s, cls = '') {
  return `<g transform="translate(${x} ${y}) scale(${s})"><g class="ak5-hero__dove ${cls}" fill="#fff" stroke="${BLUE}" stroke-width="${(1 / s).toFixed(2)}" stroke-linejoin="round">
    <polygon points="2,30 18,24 22,34 8,38"/><polygon points="16,26 46,18 52,26 22,36"/>
    <polygon points="46,18 56,10 60,15 52,26"/><polygon points="56,10 64,12 59,16"/>
    <polygon points="22,26 30,2 42,20"/><polygon points="30,26 20,10 36,22"/>
  </g></g>`;
}

function star(x, y, r, fill = GOLD) {
  const k = r * 0.18;
  return `<path class="ak5-hero__star" transform="translate(${x} ${y})" d="M0 ${-r}L${k} ${-k}L${r} 0L${k} ${k}L0 ${r}L${-k} ${k}L${-r} 0L${-k} ${-k}Z" fill="${fill}"/>`;
}

/** 鸽子、星芒、微标注 */
function extras(v) {
  const birds = v === 1 ? dove(566, 10, 0.92) + dove(604, 70, 0.5, 'is-late') : v === 2 ? dove(548, 196, 0.8) + dove(596, 150, 0.46, 'is-late') : '';
  const stars = v === 3 ? star(300, 66, 11) + star(560, 30, 7, GOLD_HI) : star(296, 62, 10);
  const bars = [0, 3, 4, 8, 10, 12, 15, 16, 20, 23, 24, 27, 30, 31, 35, 38].map((o, i) => `<rect x="${566 + o}" y="262" width="${i % 3 === 0 ? 2 : 1}" height="10" fill="${INK}"/>`).join('');
  return `<g class="ak5-hero__extras">
    ${birds}${stars}
    <g class="ak5-hero__mono" font-size="8" letter-spacing="1.3">
      <text x="586" y="22" fill="${BLUE}">@2026.12.20</text>
      <text x="586" y="34" fill="#9297a3">#${esc(v)}</text>
      <text x="176" y="130" fill="${BLUE}">5%</text>
      <text x="556" y="256" fill="#9297a3">0755</text>
    </g>
    <g opacity=".8">${bars}</g>
  </g>`;
}

/**
 * 页头右侧那幅线稿拼贴。三页共用骨架（金环 + 金箔圆盘 + 蓝图框 + 大字母 + 碎片），
 * 压角的小拼贴与右侧的轴按页换：1 故事 / 2 世界 / 3 素材。
 */
function heroSvg(idx, letter, en) {
  const id = `ak5h${String(idx).replace(/\W/g, '') || '0'}`;
  const v = Number(idx) % 3 || 3;
  const label = `RECORD ${idx}${en ? ` · ${String(en).toUpperCase()}` : ''}`;
  return `<svg class="ak5-hero__svg" viewBox="0 0 640 280" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    ${defs(id)}
    ${rings(v)}
    ${disc(id)}
    ${frames()}
    ${axis(v)}
    ${leftBlock(id, v)}
    ${labelBar(label)}
    ${bigLetter(String(letter || 'S').charAt(0))}
    ${shards(v)}
    ${extras(v)}
  </svg>`;
}

/** 把拼贴挂到页头上，并接上跟着指针走的准星 */
export function mountHero(header, { idx = '01', letter = 'S', en = '' } = {}) {
  header.classList.add('ak5-phead');
  header.appendChild(h('div', { class: 'ak5-hero', 'aria-hidden': 'true', html: heroSvg(idx, letter, en) }));
  header.appendChild(h('i', { class: 'ak5-aim', 'aria-hidden': 'true' }));

  header.addEventListener('pointermove', (e) => {
    const r = header.getBoundingClientRect();
    header.style.setProperty('--ak5-mx', `${(e.clientX - r.left).toFixed(1)}px`);
    header.style.setProperty('--ak5-my', `${(e.clientY - r.top).toFixed(1)}px`);
    header.classList.add('is-aim');
  });
  header.addEventListener('pointerleave', () => header.classList.remove('is-aim'));
  return header;
}

/* ------------------------------------------------------------------ 故事行 */

/**
 * 结构条：一句台词 / 一个行动节点 / 一个选项各占一段，颜色分别是钴蓝 / 香槟金 / 墨。
 * 宽窄按数量分 —— 一眼能看出这份剧本是「话多」还是「选择多」。
 */
export function structureBar(save) {
  const talk = Number(save.dialogues) || 0;
  const act = Number(save.inputs) || 0;
  const opt = Number(save.choices) || 0;
  if (!talk && !act && !opt) return null;
  const seg = (n, cls) => (n > 0 ? h('i', { class: cls, style: { flex: `${n} 1 0` } }) : null);
  return h('div', { class: 'ak5-bar', title: `${talk} 句台词 · ${act} 个行动节点 · ${opt} 个选项` },
    seg(talk, 'is-talk'),
    seg(act, 'is-act'),
    seg(opt, 'is-opt')
  );
}

/* ------------------------------------------------------------------ 标尺 */

/** 顶栏下的一把标尺：每 2.5% 一道刻度，每 10% 一个读数；朱红游标跟着当前界面的滚动位置走 */
export function ruler() {
  const el = h('div', { class: 'ak5-ruler', 'aria-hidden': 'true' }, h('i', { class: 'ak5-ruler__mark' }));
  for (let n = 1; n < 40; n++) {
    const major = n % 4 === 0;
    const t = h('span', { class: major ? 'is-major' : '' }, major ? String(n * 10) : '');
    t.style.left = `${n * 2.5}%`;
    el.appendChild(t);
  }
  return el;
}
