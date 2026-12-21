/**
 * 首言 · v6「圣迹」SANCTUS 专属艺术与空间引擎（B 路线 · 零复用澄金）
 * ------------------------------------------------------------
 * 遵循 01 / 02 / 03 真实色比（92% 纯白圣光与青银大理石、6% 雕塑墨黑、2% 手术级钴蓝/微金）：
 *   1. 画廊级原画底板（celadon-mist / shrine-plate / marble-halo）以 multiply 无缝融于纯白画纸，
 *      彻底摒弃一切手绘简笔画 SVG；
 *   2. SVG 仅负责超精密数学测绘几何：01 维特鲁威关节圆连线与斜切蓝线、02 圣殿相切圆环虚线轴、
 *      03 点状星轨与 [×] 圣域交点、红蓝色散雕塑大字母与微金十字准星 —— 零 SVG 滤镜，切页零闪烁；
 *   3. 左侧「圣殿纵脊（Z-AXIS Spine）」：替代顶部标尺，以相切空心圆环 + 合成线程 scroll-timeline 驱动的
 *      纵向 [×] 坐标标标示阅读深度；
 *   4. 轻量级背景天光画布（Canvas 2D，30fps 低功耗）：极柔圣殿倾斜光瀑与微尘飘浮，隐藏页签或开启播放器自动暂停；
 *   5. 故事行「神谕节律线」：极细 1px 测绘骨线 + 空心节点圆，不铺彩条。
 */

import { h } from './dom.js';

const INK = '#0f1116';
const SLATE = '#69727e';
const MIST_LINE = '#b4c0bc';
const BLUE = '#2349cc';
const GOLD = '#a9935b';
const CRIMSON = '#c41e4d';

const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ------------------------------------------------------------------ 精密几何测绘叠加层（纯数学，绝无简笔画） */

/** 03.PNG 底部点状弧轨与 [×] 圣域交点 */
function dottedArc(cx, cy, r, startDeg, endDeg, skipDeg = 270) {
  const dots = [];
  for (let a = startDeg; a <= endDeg; a += 4.2) {
    if (Math.abs(a - skipDeg) < 8) continue;
    const rad = (a * Math.PI) / 180;
    const px = cx + Math.cos(rad) * r;
    const py = cy + Math.sin(rad) * r;
    dots.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="1.05" fill="${INK}" fill-opacity="0.58"/>`);
  }
  const rad0 = (skipDeg * Math.PI) / 180;
  const bx = cx + Math.cos(rad0) * r;
  const by = cy + Math.sin(rad0) * r;
  return `<g>
    ${dots.join('')}
    <g transform="translate(${bx.toFixed(1)} ${by.toFixed(1)})">
      <rect x="-7.5" y="-7.5" width="15" height="15" fill="#ffffff" stroke="${INK}" stroke-width="0.85"/>
      <path d="M-6.8 -6.8L6.8 6.8M6.8 -6.8L-6.8 6.8" stroke="${INK}" stroke-width="0.8"/>
      <rect x="-11.5" y="-11.5" width="2" height="2" fill="${BLUE}"/>
      <rect x="9.5" y="-11.5" width="2" height="2" fill="${BLUE}"/>
      <rect x="-11.5" y="9.5" width="2" height="2" fill="${BLUE}"/>
      <rect x="9.5" y="9.5" width="2" height="2" fill="${BLUE}"/>
    </g>
  </g>`;
}

/** 03.PNG 编号黑珠 */
function bead(x, y, n) {
  return `<g transform="translate(${x} ${y})">
    <circle r="6.5" fill="${INK}"/>
    <text y="2.8" text-anchor="middle" fill="#ffffff" font-size="8" font-weight="700" class="ak6-mono">${esc(n)}</text>
  </g>`;
}

/** 01.jpg / 03.PNG 雕塑衬线大字母（微光学色散，极克制） */
function glyph(ch, x, y, size = 148, color = INK, split = true) {
  return `<g class="ak6-serif" text-anchor="middle" font-size="${size}" font-weight="700">
    ${split ? `<text x="${(x - 2.4).toFixed(1)}" y="${y}" fill="${CRIMSON}" opacity="0.16">${esc(ch)}</text>` : ''}
    ${split ? `<text x="${(x + 2.4).toFixed(1)}" y="${y}" fill="${BLUE}" opacity="0.28">${esc(ch)}</text>` : ''}
    <text x="${x}" y="${y}" fill="${color}" opacity="0.88">${esc(ch)}</text>
  </g>`;
}

/**
 * 01 故事 · THEOPHANY（叠于右对齐等比 celadon-mist.jpg 之上，原画占据 x=227..760）
 * 仅绘制 01.jpg 的精密天球轨道弧、钴蓝斜切投影射线与维特鲁威空心关节圆连线
 */
function draftingStory(letter, idx) {
  return `<svg class="ak6-draft__svg" viewBox="0 0 760 300" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    <!-- 极淡建筑基准网格 -->
    <g stroke="${MIST_LINE}" stroke-opacity="0.32" stroke-width="0.65">
      <path d="M276 14V286M356 14V286M436 14V286M516 14V286M596 14V286M676 14V286"/>
      <path d="M232 76H744M232 150H744M232 224H744"/>
    </g>
    <!-- 01.jpg 标志性手术级钴蓝斜切投影射线与止端刻度 -->
    <g fill="none" stroke="${BLUE}" stroke-opacity="0.62" stroke-width="0.9">
      <path d="M242 20 L554 114 M262 72 L532 136 M358 10 L520 100"/>
      <path d="M624 146 L708 178 M614 176 L682 238"/>
      <path d="M704 172 L712 184 M677 234 L687 242" stroke-width="1.15"/>
      <path d="M462 128 A128 128 0 0 1 686 84" stroke-width="0.92"/>
    </g>
    <!-- 01.jpg 维特鲁威关节空心圆与发丝测绘骨架（精准落于 celadon-mist.jpg 翼神肩/胯/膝光位 x≈588） -->
    <g fill="none" stroke="${SLATE}" stroke-opacity="0.7" stroke-width="0.85">
      <circle cx="572" cy="126" r="4.2" fill="#ffffff"/>
      <circle cx="604" cy="126" r="4.2" fill="#ffffff"/>
      <circle cx="577" cy="178" r="8.5" fill="#ffffff" fill-opacity="0.62"/>
      <circle cx="599" cy="178" r="8.5" fill="#ffffff" fill-opacity="0.62"/>
      <circle cx="580" cy="224" r="3.6" fill="#ffffff"/>
      <circle cx="594" cy="224" r="3.6" fill="#ffffff"/>
      <path d="M572 126 L526 168 M604 126 L646 170 M572 126 L577 178 L580 224 M604 126 L599 178 L594 224 M577 178 L599 178"/>
      <ellipse cx="588" cy="74" rx="22" ry="5" stroke="${BLUE}" stroke-opacity="0.52" stroke-width="0.95"/>
    </g>
    <!-- 01.jpg 钴蓝大衬线字母（左侧纯白呼吸区主锚点） -->
    ${glyph(letter, 214, 178, 152, BLUE, false)}
    ${dottedArc(588, 434, 166, 232, 308, 270)}
    <!-- 极简微金十字准星 -->
    <g stroke="${GOLD}" stroke-width="0.9">
      <line x1="704" y1="62" x2="726" y2="62"/>
      <line x1="715" y1="51" x2="715" y2="73"/>
    </g>
    <g class="ak6-mono" font-size="8" letter-spacing="2">
      <rect x="692" y="14" width="46" height="14" fill="${INK}"/>
      <text x="715" y="23.5" text-anchor="middle" fill="#ffffff" font-size="7.2">Z AXIS</text>
      <text x="192" y="266" fill="${SLATE}" opacity="0.72">THEOPHANY // ${esc(idx)}</text>
      <text x="656" y="274" fill="${BLUE}" opacity="0.75">GLANCE ↵/</text>
    </g>
  </svg>`;
}

/**
 * 02 世界 · THE SHRINE（叠于右对齐等比 shrine-plate.jpg 之上，圣堂中轴严格在 x=493）
 * 仅绘制 02.PNG 下半幅标志性右侧相切空心圆环虚线轴、天球中轴与经典衬线题铭
 */
function draftingWorld(letter, idx) {
  return `<svg class="ak6-draft__svg" viewBox="0 0 760 300" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    <!-- 圣堂中轴（严格对准尖顶与蓝晒倒影 x=493）与 02.PNG 右侧相切空心圆环虚线柱 -->
    <g fill="none">
      <line x1="493" y1="6" x2="493" y2="294" stroke="${BLUE}" stroke-opacity="0.3" stroke-width="0.8"/>
      <path d="M493 24 H656 V282" stroke="${BLUE}" stroke-opacity="0.46" stroke-width="0.85" stroke-dasharray="6 5"/>
      <circle cx="656" cy="78" r="24" stroke="${BLUE}" stroke-opacity="0.32" stroke-width="0.85"/>
      <circle cx="656" cy="118" r="24" stroke="${BLUE}" stroke-opacity="0.34" stroke-width="0.85"/>
      <circle cx="656" cy="150" r="24" stroke="${BLUE}" stroke-opacity="0.56" stroke-width="0.95"/>
      <circle cx="656" cy="190" r="24" stroke="${BLUE}" stroke-opacity="0.3" stroke-width="0.85"/>
      <circle cx="656" cy="230" r="24" stroke="${BLUE}" stroke-opacity="0.26" stroke-width="0.85"/>
      <circle cx="656" cy="150" r="2.2" fill="${BLUE}"/>
      <!-- 左侧 02.PNG 细选区框 -->
      <rect x="296" y="172" width="42" height="58" stroke="${BLUE}" stroke-opacity="0.46" stroke-width="0.85"/>
      <!-- 顶部垂直刻度 -->
      <path d="M356 44V112M352 64H360M352 88H360M353 112H359" stroke="${BLUE}" stroke-opacity="0.48" stroke-width="0.85"/>
    </g>
    ${glyph(letter, 208, 170, 134, INK, true)}
    <!-- 02.PNG 圣堂铭文与微缩编码 -->
    <g class="ak6-serif" font-size="10.5" letter-spacing="2.4">
      <text x="564" y="44" fill="${INK}" font-weight="700">SHRINE ↵/</text>
      <text x="688" y="30" fill="${SLATE}" opacity="0.56" font-size="9">GLANCE</text>
      <text x="680" y="274" fill="${SLATE}" opacity="0.5" font-size="9">THE SHRINE</text>
    </g>
    <g class="ak6-mono" font-size="7.5" letter-spacing="1.6">
      <text x="346" y="182" fill="${INK}" font-weight="700">COVENANT ↵/</text>
      <text x="296" y="246" fill="${BLUE}">THE NEW</text>
      <text x="296" y="256" fill="${INK}" font-weight="700">WORLD · ${esc(idx)}</text>
    </g>
  </svg>`;
}

/**
 * 03 角色与素材 · AUDIENCE（叠于右对齐等比 marble-halo.jpg 之上，双掌居中于 x≈588）
 * 仅绘制 03.PNG 标志性墨色关节空心圆三角测绘线、编号黑珠 ⑤⑥、底部点状星轨 [×] 与微金十字
 */
function draftingAssets(letter, idx) {
  return `<svg class="ak6-draft__svg" viewBox="0 0 760 300" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    <!-- 03.PNG 双掌精密墨色关节空心圆与三角连线（精准落于 marble-halo.jpg 指掌关节） -->
    <g fill="none" stroke="${INK}" stroke-opacity="0.62" stroke-width="0.85">
      <circle cx="562" cy="198" r="13"/>
      <circle cx="536" cy="134" r="9.5"/>
      <circle cx="562" cy="152" r="5"/>
      <circle cx="574" cy="110" r="4"/>
      <path d="M554 282 L562 198 L536 134 M562 198 L562 152 L574 110 M536 134 L562 152"/>
      <circle cx="624" cy="192" r="11.5"/>
      <circle cx="608" cy="134" r="7.5"/>
      <circle cx="634" cy="84" r="5.5"/>
      <circle cx="652" cy="126" r="8.5"/>
      <path d="M636 282 L624 192 L608 134 L634 84 M608 134 L652 126"/>
    </g>
    <!-- 03.PNG 底部弧形点轨与 [×] 圣域交点 -->
    ${dottedArc(592, 404, 146, 224, 316, 270)}
    ${bead(470, 152, '5')}
    ${bead(668, 66, '6')}
    ${glyph(letter, 218, 174, 144, INK, true)}
    <!-- 03.PNG 右下微金十字准星 + 极简外斜发丝 -->
    <g stroke="${GOLD}" stroke-width="0.95">
      <line x1="690" y1="230" x2="718" y2="230"/>
      <line x1="704" y1="216" x2="704" y2="244"/>
    </g>
    <g stroke="${BLUE}" stroke-opacity="0.45" stroke-width="0.85">
      <line x1="708" y1="162" x2="742" y2="280"/>
      <line x1="286" y1="208" x2="248" y2="282"/>
    </g>
    <g class="ak6-mono" font-size="8" letter-spacing="1.8">
      <text x="568" y="278" fill="${INK}" font-weight="700">SANT // ${esc(idx)}</text>
      <text x="646" y="264" fill="${SLATE}" opacity="0.72">AUDIENCE · RELIC</text>
    </g>
  </svg>`;
}

/**
 * 挂载 v6 画廊双联页头（真实 fine-art 底板 + 纯数学精密测绘线 + GPU 轻准星）
 * 注意：不使用 .is-active 重播入场动画、不使用 SVG filter，确保三页横向滑动切换零闪烁零跳变！
 */
export function mountSanctumHero(header, { idx = '01', letter = 'S', en = '' } = {}) {
  const v = Number(idx) % 3 || 3;
  const ch = String(letter || 'S').charAt(0).toUpperCase();
  const plateClass = v === 1 ? 'is-story' : v === 2 ? 'is-world' : 'is-assets';
  const draftHtml = v === 1 ? draftingStory(ch, idx) : v === 2 ? draftingWorld(ch, idx) : draftingAssets(ch, idx);

  header.classList.add('ak6-phead', plateClass);

  const stage = h(
    'div',
    { class: ['ak6-exhibit', plateClass], 'aria-hidden': 'true' },
    h('div', { class: 'ak6-exhibit__plate' }),
    h('div', { class: 'ak6-exhibit__draft', html: draftHtml })
  );
  header.appendChild(stage);

  /* 轻盈静谧的坐标读数（rAF 节流 + GPU transform 直接移动，零主线程样式重算） */
  const coord = h('span', { class: 'ak6-cursor__text' }, '000 · 000');
  const cursor = h('div', { class: 'ak6-cursor', 'aria-hidden': 'true' }, h('i'), coord);
  header.appendChild(cursor);

  let raf = 0;
  let px = 0;
  let py = 0;

  header.addEventListener(
    'pointermove',
    (e) => {
      const r = header.getBoundingClientRect();
      px = e.clientX - r.left;
      py = e.clientY - r.top;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        cursor.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
        coord.textContent = `${String(Math.round(px)).padStart(3, '0')} · ${String(Math.round(py)).padStart(3, '0')}`;
        header.classList.add('is-aim');
      });
    },
    { passive: true }
  );
  header.addEventListener('pointerleave', () => header.classList.remove('is-aim'));

  return header;
}

/* ------------------------------------------------------------------ 故事行：极简神谕节律线（零复用 v5 彩条） */

/**
 * 故事行下方的建筑测绘节律线：
 * 1px 墨青骨线 + 空心关节圆 + 极克制单色占比细线（台词 = 墨灰、行动 = 手术级钴蓝节点、选项 = 纯墨）
 */
export function storyCadence6(save) {
  const talk = Number(save.dialogues) || 0;
  const act = Number(save.inputs) || 0;
  const opt = Number(save.choices) || 0;
  if (!talk && !act && !opt) return null;

  const total = talk + act + opt;
  const talkPct = Math.round((talk / total) * 100);
  const actPct = Math.max(act ? 6 : 0, Math.round((act / total) * 100));

  return h(
    'div',
    { class: 'ak6-cadence', title: `${talk} 句台词 · ${act} 个行动节点 · ${opt} 个选项` },
    h('span', { class: 'ak6-cadence__o' }),
    h(
      'div',
      { class: 'ak6-cadence__rail' },
      h('i', { class: 'is-talk', style: { width: `${Math.min(100, talkPct)}%` } }),
      act ? h('b', { class: 'is-act', style: { left: `${Math.min(96, Math.max(8, 100 - actPct))}%` } }) : null
    ),
    h('span', { class: 'ak6-cadence__o is-end' }),
    h('em', { class: 'ak6-cadence__num' }, `${String(talk).padStart(2, '0')}D / ${String(act).padStart(2, '0')}A${opt ? ` / ${String(opt).padStart(2, '0')}C` : ''}`)
  );
}

/* ------------------------------------------------------------------ 左侧圣殿纵脊（Z-AXIS Spine，替代顶部标尺） */

export function sanctumSpine6() {
  const beacon = h('div', { class: 'ak6-spine__beacon' }, h('i'));
  return h(
    'aside',
    { class: 'ak6-spine', 'aria-hidden': 'true' },
    h('span', { class: 'ak6-spine__cap' }, 'Z AXIS'),
    h(
      'div',
      { class: 'ak6-spine__track' },
      h('span', { class: 'ak6-spine__ring is-1' }),
      h('span', { class: 'ak6-spine__ring is-2' }),
      h('span', { class: 'ak6-spine__ring is-3' }),
      beacon
    ),
    h('span', { class: 'ak6-spine__foot' }, 'SANCTUS')
  );
}

/* ------------------------------------------------------------------ 轻量级圣殿天光微尘 Canvas（纯背景氛围） */

export function mountAmbientLight6(shell) {
  const canvas = h('canvas', { class: 'ak6-ambient', 'aria-hidden': 'true' });
  shell.insertBefore(canvas, shell.firstChild);

  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return { el: canvas, destroy: () => canvas.remove() };

  let w = 0;
  let hgt = 0;
  let raf = 0;
  let alive = true;
  let lastTs = 0;

  /* 26 颗极淡微尘与 3 道斜向圣殿天光 */
  const motes = Array.from({ length: 26 }, (_, i) => ({
    x: (Math.sin(i * 12.9898) * 43758.5453) % 1,
    y: (Math.cos(i * 78.233) * 23421.631) % 1,
    r: 0.9 + (i % 4) * 0.55,
    vy: 0.00008 + (i % 5) * 0.00003,
    vx: ((i % 2 === 0 ? 1 : -1) * (0.00003 + (i % 3) * 0.00002)),
    phase: i * 0.9,
    blue: i % 9 === 0,
  })).map((m) => ({ ...m, x: Math.abs(m.x), y: Math.abs(m.y) }));

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = shell.clientWidth || window.innerWidth;
    hgt = shell.clientHeight || window.innerHeight;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(hgt * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize, { passive: true });

  const draw = (ts) => {
    if (!alive) return;
    if (document.hidden || document.querySelector('.player-root')) {
      raf = requestAnimationFrame(draw);
      return;
    }
    if (ts - lastTs < 34) {
      raf = requestAnimationFrame(draw);
      return;
    }
    const dt = Math.min(80, ts - (lastTs || ts));
    lastTs = ts;

    ctx.clearRect(0, 0, w, hgt);

    /* 极柔和的教堂斜向柔光带（青银雾光，几乎不可察却极具空气感） */
    const t = ts * 0.00018;
    for (let b = 0; b < 3; b++) {
      const bx = w * (0.18 + b * 0.32) + Math.sin(t + b * 2.1) * 28;
      const grad = ctx.createLinearGradient(bx - 120, 0, bx + 160, hgt);
      grad.addColorStop(0, 'rgba(207, 217, 212, 0.09)');
      grad.addColorStop(0.5, 'rgba(207, 217, 212, 0.03)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(bx - 90, 0);
      ctx.lineTo(bx + 90, 0);
      ctx.lineTo(bx + 250, hgt);
      ctx.lineTo(bx + 50, hgt);
      ctx.closePath();
      ctx.fill();
    }

    /* 漂浮微尘 */
    for (const m of motes) {
      if (!reduce) {
        m.y -= m.vy * dt * 0.45;
        m.x += m.vx * dt * 0.45;
        if (m.y < -0.02) m.y = 1.02;
        if (m.x < -0.02) m.x = 1.02;
        if (m.x > 1.02) m.x = -0.02;
      }
      const alpha = 0.22 + 0.16 * Math.sin(ts * 0.001 + m.phase);
      ctx.fillStyle = m.blue ? `rgba(35, 73, 204, ${(alpha * 0.65).toFixed(3)})` : `rgba(118, 134, 132, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(m.x * w, m.y * hgt, m.r, 0, Math.PI * 2);
      ctx.fill();
    }

    if (!reduce) raf = requestAnimationFrame(draw);
  };

  raf = requestAnimationFrame(draw);

  return {
    el: canvas,
    destroy() {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      canvas.remove();
    },
  };
}
