/**
 * 首言 · v7 的界面美术（舟味：白 / 淡香槟金 / 蓝）
 * ------------------------------------------------------------
 * 「星沙」是 v7 的名字。这一版的画面语言全部从舟味参考图里学来（02 / 03 / 05 权重略高）：
 *
 *   · 05「众生行记」：白底、钴蓝大圆 + 双金环、金箔面板、斜向金条纹、网点块、
 *     白鸽（纯白 + 钴蓝细线）、大理石胸像、选区框 + 方形节点、黑标签条、条码、微标注
 *   · 02 下半幅：极淡的蓝图网格、一条钴蓝地平线、中轴形象与它精确的倒影、
 *     虚线轴上叠着的圆、衬线小标
 *   · 03：两只向上伸出的手（瓷白线稿 + 大理石）、关节上的星座连线、飘落的白色碎片、
 *     带色差的黑色衬线大字、编号黑圆、点弧、十字线
 *
 * 页头右侧那张「图版」由 mountHero() 拼出来；三张图版各学一张参考图。
 * 故事行里那条结构线由 threadBar() 给出：金珠是行动节点，空心环是选项。
 *
 * 坐标：图版盒子固定 760 × 380（CSS 始终保持这个比例），这里所有坐标都按这个盒子写；
 * 盒子缩放时图、线、字一起缩放，不会错位。
 */

import { h } from './dom.js';

const W = 760;
const H = 380;

const pct = (v, total) => `${((v / total) * 100).toFixed(3)}%`;
const n1 = (v) => Number(v.toFixed(1)).toString();

/** 按图版坐标摆一个元素（left / top / width / height 写成百分比，盒子缩放时跟着走） */
function at(el, x, y, w, h) {
  el.style.left = pct(x, W);
  el.style.top = pct(y, H);
  if (w != null) el.style.width = pct(w, W);
  if (h != null) el.style.height = pct(h, H);
  return el;
}

/** 原画底板（都在 styles/v7/media/ 下） */
function pic(name, x, y, w, hh, cls = '') {
  const img = h('img', {
    class: `ak7-plate__img ${cls}`,
    src: `./styles/v7/media/${name}.png`,
    alt: '',
    decoding: 'async',
    draggable: 'false',
  });
  return at(img, x, y, w, hh);
}

/** 倒影：同一个元素绕底边翻过来（原件的底边就落在地平线上） */
function mirror(el) {
  const m = el.cloneNode(true);
  m.classList.add('is-mirror');
  m.setAttribute('aria-hidden', 'true');
  return m;
}

function svg(inner) {
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" focusable="false">${inner}</svg>`;
}

/* ------------------------------------------------------------------ SVG 小零件 */

const line = (x1, y1, x2, y2, cls = '') => `<path class="ak7-l ${cls}" d="M${n1(x1)} ${n1(y1)}L${n1(x2)} ${n1(y2)}"/>`;
const box = (x, y, w, h, cls = '') => `<rect class="ak7-b ${cls}" x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}"/>`;
const ring = (cx, cy, r, cls = '') => `<circle class="ak7-o ${cls}" cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(r)}"/>`;
const oval = (cx, cy, rx, ry, cls = '') => `<ellipse class="ak7-o ${cls}" cx="${n1(cx)}" cy="${n1(cy)}" rx="${n1(rx)}" ry="${n1(ry)}"/>`;
const dot = (cx, cy, r = 2.2, cls = '') => `<circle class="ak7-d ${cls}" cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(r)}"/>`;
const txt = (x, y, s, cls = '', anchor = 'start') => `<text class="ak7-t ${cls}" x="${n1(x)}" y="${n1(y)}" text-anchor="${anchor}">${s}</text>`;
const plus = (x, y, s = 4, cls = '') => `<path class="ak7-l ${cls}" d="M${n1(x - s)} ${n1(y)}h${n1(s * 2)}M${n1(x)} ${n1(y - s)}v${n1(s * 2)}"/>`;

/** 选区框：1px 细线 + 四角与边中点的方形节点（05） */
function frame(x, y, w, h, s = 5, mids = false) {
  const pts = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]];
  if (mids) pts.push([x + w / 2, y], [x + w / 2, y + h], [x, y + h / 2], [x + w, y + h / 2]);
  return `<g class="ak7-fr"><rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}"/>${pts
    .map(([cx, cy]) => `<rect class="ak7-fr__h" x="${n1(cx - s / 2)}" y="${n1(cy - s / 2)}" width="${s}" height="${s}"/>`)
    .join('')}</g>`;
}

/** 四角星芒（05：钴蓝圆上的白色星芒）；i 用来错开闪烁的相位 */
const star = (x, y, s, i = 0) => {
  const k = s * 0.13;
  return `<path class="ak7-star" style="--i:${i}" d="M${n1(x)} ${n1(y - s)}Q${n1(x + k)} ${n1(y - k)} ${n1(x + s)} ${n1(y)}Q${n1(x + k)} ${n1(y + k)} ${n1(x)} ${n1(y + s)}Q${n1(x - k)} ${n1(y + k)} ${n1(x - s)} ${n1(y)}Q${n1(x - k)} ${n1(y - k)} ${n1(x)} ${n1(y - s)}Z"/>`;
};

/** 衬线小标后面那个「⇥/」小箭头（02） */
const arrow = (x, y, cls = '') =>
  `<path class="ak7-l is-ink ${cls}" d="M${n1(x)} ${n1(y)}h8M${n1(x + 5)} ${n1(y - 2.6)}l3 2.6-3 2.6M${n1(x + 10)} ${n1(y + 3.4)}l2.6-6.8"/>`;

/* ------------------------------------------------------------------ 01 故事（学 05） */

function storyPlate() {
  const survey = [
    /* 中轴：金线穿过圆心，白线穿过靶环 */
    line(404, 0, 404, 206, 'is-gold'),
    line(384, 40, 384, 198, 'is-white'),
    dot(384, 198, 2.6, 'is-white'),
    star(384, 176, 13, 1),
    star(552, 268, 20, 2),
    star(566, 246, 9, 3),
    star(470, 150, 8, 4),
    /* 大理石胸像上的选区框 */
    frame(156, 138, 112, 150, 5, true),
    frame(132, 186, 168, 134),
    frame(236, 150, 54, 60),
    /* 金箔面板：十字细线 + 小方标 */
    line(364, 206, 364, 338, 'is-gold'),
    line(296, 272, 428, 272, 'is-gold'),
    box(380, 222, 9, 9, 'is-gold'),
    box(410, 250, 9, 9, 'is-blue'),
    /* 节点连线图（灰） */
    box(636, 212, 108, 68, 'is-gray'),
    box(664, 238, 58, 42, 'is-gray'),
    box(690, 246, 20, 20, 'is-gray'),
    dot(636, 212, 2.4, 'is-gray'),
    dot(664, 280, 2.4, 'is-gray'),
    dot(722, 280, 2.4, 'is-gray'),
    dot(744, 238, 2.4, 'is-gray'),
    txt(744, 298, '#28796', 'is-gray', 'end'),
    box(40, 286, 84, 50, 'is-gray'),
    box(74, 306, 34, 24, 'is-gray'),
    box(104, 294, 18, 18, 'is-gray'),
    dot(40, 336, 2.4, 'is-gray'),
    dot(74, 330, 2.4, 'is-gray'),
    dot(108, 312, 2.4, 'is-gray'),
    txt(40, 278, '#8257', 'is-gray'),
    /* 左上：带方形节点的选区框 */
    box(40, 46, 118, 80, 'is-blue'),
    box(62, 70, 28, 20, 'is-blue'),
    box(104, 60, 44, 36, 'is-blue'),
    box(38, 44, 5, 5, 'is-node'),
    box(156, 44, 5, 5, 'is-node'),
    box(156, 124, 5, 5, 'is-node'),
    box(102, 124, 5, 5, 'is-node'),
    txt(48, 60, 'REV 0.3.0', 'is-gray'),
    /* 微标注 */
    box(104, 152, 26, 18, 'is-ink'),
    txt(134, 174, '@100', 'is-ink'),
    box(140, 248, 28, 20, 'is-ink'),
    txt(150, 282, '@60%', 'is-ink'),
    box(186, 62, 20, 20, 'is-blue'),
    txt(212, 86, '#55', 'is-ink'),
    box(600, 284, 16, 12, 'is-blue'),
    box(608, 278, 22, 16, 'is-blue'),
    txt(636, 300, '5%', 'is-ink'),
  ].join('');

  const bar = at(
    h('div', { class: 'ak7-bar' },
      h('span', { class: 'ak7-bar__dots' }, h('i'), h('i'), h('i'), h('i', { class: 'is-on' }), h('i', { class: 'is-on' }), h('i', { class: 'is-on' })),
      h('b', null, '首言 · First Utterance'),
      h('span', { class: 'ak7-bar__dots' }, h('i', { class: 'is-on' }), h('i', { class: 'is-on' }), h('i', { class: 'is-on' }), h('i'), h('i'), h('i'))
    ),
    56, 324, 300, 24
  );

  const doc = at(
    h('div', { class: 'ak7-doc' },
      h('span', { class: 'ak7-doc__tab' }, 'NO.1'),
      h('b'),
      h('em', null, 'document')
    ),
    350, 296
  );

  const title = at(
    h('div', { class: 'ak7-title' },
      h('span', null, 'Stories'),
      h('i', { html: '<svg viewBox="0 0 16 16"><path d="M8 13V3M3.8 7.2 8 3l4.2 4.2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>' })
    ),
    536, 310
  );
  const tagline = at(h('div', { class: 'ak7-tagline' }, '写下第一句，故事从这里开始'), 536, 348);

  const vblock = at(h('div', { class: 'ak7-vblock' }, '首言'), 724, 308, 28, 58);
  const code = at(h('div', { class: 'ak7-code' }, h('i'), h('span', null, '27587907175')), 244, 352, 92);
  const dots = at(h('div', { class: 'ak7-dots' }, Array.from({ length: 12 }, () => h('i'))), 36, 356);

  const fig = h('figure', { class: 'ak7-plate ak7-plate--story', 'aria-hidden': 'true' },
    h('i', { class: 'ak7-plate__ground' }),
    at(h('i', { class: 'ak7-plate__ring' }), 228, 20, 352, 352),
    at(h('i', { class: 'ak7-plate__stripes' }), 228, 20, 352, 352),
    at(h('i', { class: 'ak7-plate__disc' }), 278, 72, 264, 264),
    at(h('i', { class: 'ak7-plate__halftone' }), 452, 40, 148, 156),
    at(h('i', { class: 'ak7-plate__wash' }), 452, 196, 148, 156),
    at(h('i', { class: 'ak7-plate__crescent' }), 340, 18, 88, 88),
    at(h('i', { class: 'ak7-plate__target' }), 351, 95, 66, 66),
    at(h('i', { class: 'ak7-plate__foil' }), 296, 206, 132, 132),
    pic('bust', 132, 120, 158, 200, 'is-bust'),
    pic('dove', 540, 96, 180, 107, 'is-dove'),
    pic('dove-2', 262, 222, 46, 41, 'is-sm'),
    pic('dove-3', 304, 292, 38, 34, 'is-sm'),
    pic('dove-1', 24, 150, 84, 39),
    pic('dove-4', 678, 20, 60, 54),
    pic('dove-1', 468, 262, 44, 20.5, 'is-sm'),
    h('div', { class: 'ak7-plate__survey', html: svg(survey) }),
    bar, doc, title, tagline, vblock, code, dots
  );
  return fig;
}

/* ------------------------------------------------------------------ 02 世界（学 02 下半幅） */

function worldPlate() {
  const HZ = 236; // 地平线

  const survey = [
    /* 右侧的淡色块（02：像被雾盖住的字母） */
    '<rect class="ak7-fill is-mist" x="604" y="58" width="38" height="178"/>',
    '<rect class="ak7-fill is-mist" x="652" y="98" width="30" height="138"/>',
    '<rect class="ak7-fill is-mist" x="692" y="40" width="46" height="196"/>',
    '<rect class="ak7-fill is-mist" x="604" y="96" width="134" height="22"/>',
    '<rect class="ak7-fill is-mist" x="86" y="150" width="30" height="86"/>',
    '<rect class="ak7-fill is-mist" x="60" y="186" width="64" height="50"/>',
    /* 中轴 */
    line(380, 6, 380, 374, 'is-blue'),
    '<rect class="ak7-fill is-blue" x="377" y="190" width="6" height="46"/>',
    /* 照片矩形的钴蓝细边 */
    box(262, 96, 236, 82, 'is-blue'),
    /* 虚线轴 + 叠圆 */
    line(380, 62, 560, 62, 'is-blue is-dash'),
    line(560, 96, 560, 374, 'is-blue is-dash'),
    ring(560, HZ - 42, 42, 'is-blue'),
    oval(560, 262, 40, 13, 'is-blue'),
    oval(560, 286, 40, 9, 'is-blue'),
    ring(560, 334, 38, 'is-blue'),
    /* 两只小窗 */
    box(212, 250, 44, 78, 'is-blue'),
    box(366, 250, 30, 92, 'is-blue'),
    /* 刻度 */
    line(232, 40, 232, 150, 'is-blue'),
    line(228, 72, 236, 72, 'is-blue'),
    line(228, 96, 240, 96, 'is-blue'),
    line(228, 132, 236, 132, 'is-blue'),
    plus(150, 36),
    plus(640, 300),
    plus(60, 300),
    /* 地平线压在上面 */
    line(0, HZ, W, HZ, 'is-blue is-strong'),
    /* 微标注 */
    txt(388, 20, 'AXIS 02', 'is-blue'),
    txt(60, 228, 'ALT 0.00', 'is-blue'),
    txt(604, 368, 'REFLECT 1 : 1', 'is-blue'),
    /* 衬线小标 */
    txt(512, 92, 'REALM', 'is-serif is-ink'),
    arrow(576, 88),
    txt(648, 74, 'GAZE', 'is-serif is-gray'),
    txt(218, 244, 'CODEX', 'is-serif is-ink'),
    arrow(282, 240),
    txt(266, 300, 'THE', 'is-serif is-ink is-sm'),
    txt(266, 313, 'NEW', 'is-serif is-ink is-sm'),
    txt(266, 326, 'REALM', 'is-serif is-ink is-sm'),
    txt(660, 318, 'THE REALM', 'is-serif is-gray'),
  ].join('');

  const sky = at(h('div', { class: 'ak7-photo' }, h('img', { src: './styles/v7/media/sky.jpg', alt: '', decoding: 'async', draggable: 'false' })), 262, 96, 236, 82);
  const skyline = pic('skyline', 214, HZ - 132, 522, 132, 'is-skyline');
  const statue = pic('veiled', 298, HZ - 206, 164, 206, 'is-statue');
  const bust = pic('bustline', 8, HZ - 200, 172, 200, 'is-bustline');

  /* 两只小窗里各装一小块画面：左边一截剪影，右边一截染蓝的衣褶 */
  const winA = at(
    h('div', { class: 'ak7-win' }, h('img', { src: './styles/v7/media/sil-girl.png', alt: '', style: { left: '-54%', top: '-6%', width: '190%' } })),
    212, 250, 44, 78
  );
  const winB = at(
    h('div', { class: 'ak7-win is-tint' }, h('img', { src: './styles/v7/media/veiled.png', alt: '', style: { left: '-470%', top: '-86%', width: '840%' } })),
    366, 250, 30, 92
  );

  return h('figure', { class: 'ak7-plate ak7-plate--world', 'aria-hidden': 'true' },
    h('i', { class: 'ak7-plate__ground' }),
    h('div', { class: 'ak7-plate__mirror' }, mirror(skyline), mirror(statue)),
    skyline,
    sky,
    bust,
    statue,
    winA,
    winB,
    h('div', { class: 'ak7-plate__survey', html: svg(survey) })
  );
}

/* ------------------------------------------------------------------ 03 角色与素材（学 03） */

/** 可复现的伪随机数：碎片每次都落在同一个地方 */
function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 飘落的碎片：一根根细长的菱形刃，统一朝右上倾斜（03）。
 * 每片正面是白的，侧棱是一条浅灰；少数只有钴蓝细线勾边。
 */
function shards(seed = 11, count = 36) {
  const rnd = mulberry32(seed);
  const A = (-60 * Math.PI) / 180; // 长轴方向：右上
  const dx = Math.cos(A);
  const dy = Math.sin(A);
  const nx = -dy;
  const ny = dx;
  const P = (x, y) => `${n1(x)} ${n1(y)}`;
  let out = '';
  for (let i = 0; i < count; i++) {
    const cx = 14 + rnd() * (W - 28);
    const cy = -10 + rnd() * (H - 30);
    const len = 20 + rnd() * 62;
    const wid = 3.5 + rnd() * 8;
    const skew = 0.08 + rnd() * 0.22; // 最宽处偏向尾端
    const head = cx - (dx * len) / 2;
    const hy = cy - (dy * len) / 2;
    const tail = cx + (dx * len) / 2;
    const ty = cy + (dy * len) / 2;
    const mx = cx + dx * len * skew;
    const my = cy + dy * len * skew;
    const a = [mx + (nx * wid) / 2, my + (ny * wid) / 2];
    const b = [mx - (nx * wid) / 2, my - (ny * wid) / 2];
    const roll = rnd();
    const dur = (6 + rnd() * 6).toFixed(1);
    const delay = (-rnd() * 10).toFixed(1);
    const far = (8 + rnd() * 14).toFixed(1);
    let body;
    if (roll < 0.6) {
      body =
        `<polygon class="ak7-shard__face" points="${P(head, hy)} ${P(a[0], a[1])} ${P(tail, ty)} ${P(b[0], b[1])}"/>` +
        `<polygon class="ak7-shard__side" points="${P(head, hy)} ${P(a[0], a[1])} ${P(mx + nx * wid * 0.22, my + ny * wid * 0.22)}"/>`;
    } else if (roll < 0.8) {
      body = `<polygon class="ak7-shard__face is-gray" points="${P(head, hy)} ${P(a[0], a[1])} ${P(tail, ty)} ${P(b[0], b[1])}"/>`;
    } else {
      body = `<polygon class="ak7-shard__face is-line" points="${P(head, hy)} ${P(a[0], a[1])} ${P(tail, ty)} ${P(b[0], b[1])}"/>`;
    }
    out += `<g class="ak7-shard" style="--t:${dur}s;--d:${delay}s;--f:${far}">${body}</g>`;
  }
  return out;
}

/** 手的摆放：底图坐标 → 图版坐标（含绕枢轴的旋转，和 CSS 的 rotate 同一套矩阵） */
const HANDS = {
  left: { src: 'hand-white', w: 367, h: 820, x: 150, y: 46, scale: 0.41, rot: 7, pivot: [180, 820] },
  right: { src: 'hand-marble', w: 525, h: 820, x: 404, y: 118, scale: 0.34, rot: -8, pivot: [260, 820] },
};

function handEl(p) {
  const el = pic(p.src, p.x, p.y, p.w * p.scale, p.h * p.scale, `is-hand is-${p.src}`);
  el.style.transformOrigin = `${n1(p.pivot[0] * p.scale)}px ${n1(p.pivot[1] * p.scale)}px`;
  el.style.transform = `rotate(${p.rot}deg)`;
  return el;
}

function handPt(p, px, py) {
  const x = (px - p.pivot[0]) * p.scale;
  const y = (py - p.pivot[1]) * p.scale;
  const a = (p.rot * Math.PI) / 180;
  return [p.x + p.pivot[0] * p.scale + x * Math.cos(a) - y * Math.sin(a), p.y + p.pivot[1] * p.scale + x * Math.sin(a) + y * Math.cos(a)];
}

/** 关节（底图坐标，量自带网格的预览图） */
const JOINTS = {
  left: {
    W: [160, 480], IB: [135, 195], IM: [150, 100], IT: [175, 30],
    MB: [215, 205], MM: [235, 95], MT: [255, 12],
    RB: [262, 215], RT: [300, 65], PB: [310, 245], PT: [340, 150],
    TB: [60, 210], TT: [30, 120],
  },
  right: {
    W: [230, 520], TB: [120, 215], TT: [165, 75],
    IB: [275, 190], IM: [340, 95], IT: [400, 10],
    MB: [335, 200], MT: [480, 15],
    RB: [385, 230], RT: [500, 65],
    PB: [440, 270], PT: [490, 165],
  },
};

function constellation(p, J) {
  const P = (k) => handPt(p, J[k][0], J[k][1]);
  const seg = (a, b, cls = '') => {
    const [x1, y1] = P(a);
    const [x2, y2] = P(b);
    return line(x1, y1, x2, y2, `is-ink ${cls}`);
  };
  const c = (k, r) => {
    const [x, y] = P(k);
    return ring(x, y, r, 'is-ink is-joint');
  };
  let out = '';
  for (const f of ['I', 'M', 'R', 'P']) {
    out += seg('W', `${f}B`);
    out += seg(`${f}B`, `${f}T`);
  }
  out += seg('W', 'TB') + seg('TB', 'TT');
  if (J.IM) out += seg('IB', 'IM') + seg('IM', 'IT');
  if (J.MM) out += seg('MB', 'MM') + seg('MM', 'MT');
  /* 顺着前臂往下的一对平行线 */
  const [wx, wy] = P('W');
  const [bx, by] = handPt(p, p.pivot[0], p.pivot[1]);
  const len = Math.hypot(bx - wx, by - wy) || 1;
  const ox = (-(by - wy) / len) * 7;
  const oy = ((bx - wx) / len) * 7;
  out += line(wx + ox, wy + oy, bx + ox, by + oy, 'is-ink');
  out += line(wx - ox, wy - oy, bx - ox, by - oy, 'is-ink');
  out += c('W', 17) + c('IB', 9) + c('MB', 6) + c('RB', 5) + c('TB', 5);
  out += c('IT', 3.6) + c('MT', 3.6) + c('RT', 3.6) + c('PT', 3.6) + c('TT', 3.6);
  if (J.IM) out += c('IM', 4.5);
  return out;
}

function assetsPlate() {
  /* 点弧：以 (400,150) 为圆心的一段弧，每 4° 一个点 */
  let arc = '';
  for (let a = 38; a <= 142; a += 4) {
    const r = (a * Math.PI) / 180;
    arc += dot(400 + 222 * Math.cos(r), 150 + 222 * Math.sin(r), 1.1, 'is-ink');
  }
  /* 右缘两列小点 */
  let cols = '';
  for (let y = 28; y <= 148; y += 15) cols += dot(738, y, 1, 'is-ink') + dot(746, y, 1, 'is-ink');

  const survey = [
    /* 背景里被雾盖住的淡色块（03：像像素化的字母） */
    '<rect class="ak7-fill is-mist" x="232" y="28" width="34" height="124"/>',
    '<rect class="ak7-fill is-mist" x="266" y="58" width="40" height="62"/>',
    '<rect class="ak7-fill is-mist" x="528" y="66" width="30" height="116"/>',
    '<rect class="ak7-fill is-mist" x="558" y="66" width="64" height="28"/>',
    '<rect class="ak7-fill is-mist" x="590" y="94" width="32" height="88"/>',
    '<rect class="ak7-fill is-mist" x="36" y="252" width="96" height="40"/>',
    shards(),
    constellation(HANDS.left, JOINTS.left),
    constellation(HANDS.right, JOINTS.right),
    arc,
    cols,
    /* 编号黑圆 */
    dot(252, 176, 6.4, 'is-num'),
    txt(252, 179.2, '5', 'is-numtxt', 'middle'),
    dot(486, 104, 6.4, 'is-num'),
    txt(486, 107.2, '6', 'is-numtxt', 'middle'),
    /* 方框打叉 + 一行竖排小字 */
    box(352, 332, 20, 20, 'is-ink'),
    line(352, 332, 372, 352, 'is-ink'),
    line(372, 332, 352, 352, 'is-ink'),
    /* 十字线：实线短臂 + 点线长臂 */
    line(493, 318, 519, 318, 'is-ink'),
    line(506, 305, 506, 331, 'is-ink'),
    line(446, 318, 486, 318, 'is-ink is-dot'),
    line(526, 318, 566, 318, 'is-ink is-dot'),
    line(506, 258, 506, 298, 'is-ink is-dot'),
    line(506, 338, 506, 372, 'is-ink is-dot'),
    /* 右下角的钴蓝斜线 */
    line(628, 380, 760, 236, 'is-blue'),
    line(694, 380, 760, 306, 'is-blue'),
    line(646, 380, 760, 258, 'is-blue'),
    /* 小标 */
    txt(338, 330, '首', 'is-vert'),
    txt(338, 341, '言', 'is-vert'),
    txt(60, 196, 'FIG. 03', 'is-gray'),
    txt(60, 208, 'CAST / ASSETS', 'is-gray'),
  ].join('');

  return h('figure', { class: 'ak7-plate ak7-plate--assets', 'aria-hidden': 'true' },
    h('i', { class: 'ak7-plate__ground' }),
    h('span', { class: 'ak7-plate__ghost is-i' }, 'I'),
    h('span', { class: 'ak7-plate__ghost is-k' }, 'K'),
    handEl(HANDS.left),
    handEl(HANDS.right),
    h('div', { class: 'ak7-plate__survey', html: svg(survey) }),
    h('span', { class: 'ak7-plate__letter is-v' }, 'V'),
    h('span', { class: 'ak7-plate__letter is-k' }, 'K'),
    h('span', { class: 'ak7-plate__letter is-s' }, 'S'),
    at(h('div', { class: 'ak7-plate__word' }, h('span', null, 'IN'), h('span', null, 'ART')), 124, 226)
  );
}

/* ------------------------------------------------------------------ 图版 */

const PLATES = { '01': storyPlate, '02': worldPlate, '03': assetsPlate };

/**
 * 把图版挂到页头右侧。idx 决定用哪张：01 故事（05）/ 02 世界（02）/ 03 角色与素材（03）。
 * 指针在页头上移动时，原画与测绘线做一点点反向视差（只写 transform，不触发重排）。
 */
export function mountHero(header, { idx = '01' } = {}) {
  const fig = (PLATES[idx] || storyPlate)();
  header.classList.add('ak7-phead');
  header.appendChild(fig);

  let raf = 0;
  header.addEventListener('pointermove', (e) => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const r = header.getBoundingClientRect();
      fig.style.setProperty('--ak7-nx', (((e.clientX - r.left) / r.width - 0.5) * 2).toFixed(3));
      fig.style.setProperty('--ak7-ny', (((e.clientY - r.top) / r.height - 0.5) * 2).toFixed(3));
    });
  }, { passive: true });
  return fig;
}

/* ------------------------------------------------------------------ 结构线 */

/**
 * 故事行里的结构线：一条细线，线上撒着金珠（行动节点）与空心环（选项）。
 * 只读存档摘要里的计数，不读剧本正文。
 */
export function threadBar(save) {
  const talk = save.dialogues || 0;
  const act = Math.min(save.inputs || 0, 24);
  const opt = Math.min(save.choices || 0, 16);
  const kinds = [];
  let a = act;
  let o = opt;
  while (a + o > 0) {
    if (a > 0 && (o === 0 || a / (a + o) >= o / (a + o))) {
      kinds.push('is-act');
      a -= 1;
    } else {
      kinds.push('is-opt');
      o -= 1;
    }
  }
  const total = kinds.length;
  const el = h('div', {
    class: 'ak7-thread',
    title: `${talk} 句台词 · ${act} 个行动节点 · ${opt} 个选项`,
    'aria-hidden': 'true',
  });
  kinds.forEach((kind, i) => {
    const mark = h('i', { class: kind });
    mark.style.left = `${(((i + 1) / (total + 1)) * 100).toFixed(2)}%`;
    el.appendChild(mark);
  });
  return el;
}
