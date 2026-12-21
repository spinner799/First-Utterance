/**
 * 首言 · 视觉小说舞台（舟味重写版）
 * ------------------------------------------------------------
 * 负责把运行时的指令变成屏幕上真正的演出：
 *   · 背景层（双层交叉淡入 / 黑场 / 白场 / 溶解）
 *   · 立绘层（左 / 中 / 右，可扩展到远左远右；入场、退场、移动、聚焦）
 *   · 对话框（打字机、角色名配色、内联强调与停顿）
 *   · 特效（闪白、闪黑、震动、电影黑边、黑屏切换）
 *   · 玩家交互（点击继续、选项、行动输入、章节结束）
 *
 * 接口与旧版 stage.js 完全一致（runtime.js / playerView.js 依赖的那些方法一个不少），
 * 换掉的只有 DOM 结构与样式：斜切面板、橙色强调、编号与英文小标。
 *
 * 所有等待都挂在同一条 Timeline 上，退出时一次性释放。
 */

import { h, clear, nextFrame } from '../core/dom.js';
import { isTheme } from '../core/theme.js';
import { parseInline } from './parser.js';
import { Timeline, composeTransform, shakeKeyframes, hashColor, hashGradient } from './effects.js';
import { CANCELLED } from './runtime.js';
import { iconEl } from '../core/icons.js';
import { visualLabels } from './assets.js';

/** 立绘位置的横向百分比 */
export const POSITION_BASE = { farleft: 10, left: 26, center: 50, right: 74, farright: 90 };

/** 位置的中文说法（提示、快照、给模型的舞台描述都用它） */
export const POSITION_LABEL = { farleft: '远左', left: '左', center: '中', right: '右', farright: '远右' };

export function posLabel(pos) {
  return POSITION_LABEL[pos] || String(pos || '?');
}

/** 去掉常见前缀 / 扩展名，生成多个可匹配的键 */
function keyVariants(name) {
  const raw = String(name || '').trim();
  if (!raw) return [];
  const noExt = raw.replace(/\.[^.\\/]+$/, '');
  const keys = new Set([raw.toLowerCase(), noExt.toLowerCase()]);
  for (const base of [...keys]) {
    keys.add(base.replace(/^(bg|背景|sprite|立绘|char|角色)[_\-\s]*/i, ''));
  }
  return [...keys].filter(Boolean);
}

/** 顺序追加多个子节点 */
function appendAll(parent, ...nodes) {
  for (const node of nodes) if (node) parent.appendChild(node);
  return parent;
}

export class VNStage {
  /**
   * @param {HTMLElement} root 舞台容器（播放器提供）
   * @param {{assets?:object, hooks?:object, title?:string}} [opts]
   */
  constructor(root, opts = {}) {
    this.root = root;
    this.hooks = opts.hooks || {};
    this.title = opts.title || '';

    this.timeline = new Timeline();
    this.slots = new Map(); // pos -> { el, name, url, order, ... }（一个位置只挂一张立绘）
    this.textSpeed = 26;
    this.auto = false;
    this.notices = [];
    this._noticed = new Set();
    this._order = 1;
    this._skipTyping = false;
    this._typing = false;
    this._advance = null;
    this._pending = null;
    this._autoTimer = null;
    this._cancelled = false;
    this._bgActive = 0;
    this._bgName = null;
    this._cgName = null;
    this._audioBgm = null;
    this._capturing = false;
    /** 快进模式：回放已有存档时用 —— 所有等待、动画、打字机都瞬间完成 */
    this.fastForward = false;

    this.charCards = new Map();
    this.bgIndex = new Map();
    this.spriteIndex = new Map();
    this.audioIndex = new Map();

    this._build();
    this.setAssets(opts.assets || {});
  }

  /* ------------------------------------------------------------ DOM 构建 */

  _build() {
    const bgLayer = (i) => h('div', { class: 'vn-bg-layer', dataset: { layer: String(i) } });
    this.bgLayers = [bgLayer(0), bgLayer(1)];

    this.el = {
      /* v7「星沙」：没有背景图时露出来的底 —— 淡晕 + 白色剪影 + 钴蓝轨道（学 01），有背景图时被盖住。
         只在 v7 下建这个节点：别的主题没有它的样式，绝不能挂进来。 */
      deco: isTheme('v7')
        ? h('div', { class: 'vn-deco' },
            h('i', { class: 'vn-deco__wash' }),
            h('i', { class: 'vn-deco__orbit' }),
            h('i', { class: 'vn-deco__orbit is-two' }),
            h('i', { class: 'vn-deco__orbit is-three' }),
            h('img', { class: 'vn-deco__sil', src: './styles/v7/media/sil-girl.png', alt: '', draggable: 'false' }),
            h('b', { class: 'vn-deco__letter' }, 'S'),
            h('span', { class: 'vn-deco__tag' }, 'FIRST UTTERANCE')
          )
        : null,
      bg: h('div', { class: 'vn-bg' }, this.bgLayers),
      sprites: h('div', { class: 'vn-sprites' }),
      /* 演出 CG：全屏一张图，压在立绘之上、黑屏与闪光之下 */
      cg: h('div', { class: 'vn-cg' }),
      flash: h('div', { class: 'vn-fx-flash' }),
      black: h('div', { class: 'vn-fx-black' }),
      vignette: h('div', { class: 'vn-vignette' }),
      barTop: h('div', { class: 'vn-bar is-top' }),
      barBottom: h('div', { class: 'vn-bar is-bottom' }),
      nameplate: h('div', { class: 'vn-nameplate' }),
      text: h('div', { class: 'vn-text' }),
      next: h('div', { class: 'vn-next' }, h('i')),
      clickHint: h('div', { class: 'vn-clickhint' }, h('i'), h('span', null, '继续')),
      hit: h('div', { class: 'vn-hit' }),
      choices: h('div', { class: 'vn-choices' }),
      endLayer: h('div', { class: 'vn-end-layer' }),
      toast: h('div', { class: 'vn-notice-host' }),
      progressBar: h('div', { class: 'vn-progress' }, h('i')),
      chapter: h('div', { class: 'vn-chapter' },
        h('span', { class: 'vn-chapter__mark' }, '首'),
        h('span', { class: 'vn-chapter__title' }, this.title)
      ),
      modeBadge: h('div', { class: 'vn-mode-badge' }),
      ffChip: h('div', { class: 'vn-ff' },
        h('i'),
        h('span', null, '正在快进到上次的进度'),
        h('button', { type: 'button', onclick: () => this.setFastForward(false) }, '停下')
      ),
      /* 右上角状态栏：世界绑定栏目 → 模型每轮输出 → 折叠面板 */
      status: h('div', { class: 'vn-status' }),
    };

    /* 折叠状态记在本地，玩家怎么摆的，下次打开还是那样 */
    this._statusCollapsed = false;
    try {
      this._statusCollapsed = localStorage.getItem('vn.status.collapsed') === '1';
    } catch {
      /* 隐私模式下拿不到 localStorage，无所谓 */
    }
    this._statusRows = [];
    this._statusPrev = new Map();

    // 对话框：文本容器 + 行动输入（输入是后来插进来的）都住在这里
    this.el.textbox = h('div', { class: 'vn-textbox' }, this.el.text);

    this.el.dialogue = h('div', { class: 'vn-dialogue' },
      this.el.nameplate,
      this.el.textbox,
      this.el.next,
      h('div', { class: 'vn-dialogue__deco' })
    );

    const hudBtn = (icon, label, handler, extra = '') => {
      const btn = h('button', {
        class: ['vn-hud-btn', extra],
        type: 'button',
        title: label,
        onclick: (e) => {
          e.stopPropagation();
          handler();
        },
      }, iconEl(icon), h('span', { class: 'vn-hud-label' }, label));
      return btn;
    };

    this.el.autoBtn = hudBtn('auto', '自动 OFF', () => this.toggleAuto());

    /* 左上角那只眼睛：把界面整个藏起来只看画面，再点一下画面就回来 */
    this.el.hideBtn = hudBtn('eye', '隐藏界面', () => this.setClean(!this.clean));
    this.el.chapter.appendChild(h('span', { class: 'vn-tools' }, this.el.hideBtn));

    this.el.hud = h('div', { class: 'vn-hud' },
      hudBtn('back', '返回', () => this.hooks.onExit && this.hooks.onExit()),
      hudBtn('list', '回看', () => this.hooks.onBacklog && this.hooks.onBacklog()),
      this.el.autoBtn,
      hudBtn('archive', '梗概', () => this.hooks.onSummary && this.hooks.onSummary()),
      hudBtn('save', '存档', () => this.hooks.onSaves && this.hooks.onSaves()),
      hudBtn('report', '解析', () => this.hooks.onReport && this.hooks.onReport()),
      hudBtn('help', '格式', () => this.hooks.onSpec && this.hooks.onSpec()),
      hudBtn('refresh', '重播', () => this.hooks.onRestart && this.hooks.onRestart())
    );

    const frame = h('div', { class: 'vn-stage' },
      this.el.deco,
      this.el.bg,
      this.el.sprites,
      this.el.cg,
      this.el.vignette,
      this.el.flash,
      this.el.black,
      this.el.barTop,
      this.el.barBottom,
      this.el.clickHint,
      this.el.choices,
      this.el.endLayer,
      this.el.dialogue,
      this.el.hit,
      this.el.chapter,
      this.el.modeBadge,
      this.el.ffChip,
      this.el.status
    );
    this.frame = frame;

    appendAll(this.root, frame, this.el.hud, this.el.progressBar, this.el.toast);

    this.el.hit.addEventListener('click', () => this._onAdvanceClick());
    /* 隐藏界面时，第一次点击只负责把界面叫回来，不推进剧情 */
    this.root.addEventListener(
      'click',
      (e) => {
        if (!this.clean) return;
        const t = e.target instanceof Element ? e.target : null;
        if (t && t.closest('.vn-choices, .vn-end-layer, .vn-busy, .player-panel')) return;
        e.stopPropagation();
        e.preventDefault();
        this.setClean(false);
      },
      true
    );
    this._onKey = (e) => {
      if (this._capturing) return;
      if (!this.root.isConnected) return;
      // 有弹窗或侧边面板打开时，不要把按键当成「推进剧情」
      if (document.querySelector('.ak-modal-root') || document.querySelector('.player-panel.is-open')) return;
      if (this.clean && !this.el.choices.classList.contains('is-open')) {
        if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') {
          e.preventDefault();
          this.setClean(false);
        }
        return;
      }
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') {
        if (this.el.choices.classList.contains('is-open')) return;
        if (document.activeElement && document.activeElement.tagName === 'TEXTAREA') return;
        e.preventDefault();
        this._onAdvanceClick();
      } else if (e.key.toLowerCase() === 'a') {
        if (document.activeElement && document.activeElement.tagName === 'TEXTAREA') return;
        this.toggleAuto();
      }
    };
    document.addEventListener('keydown', this._onKey);
  }

  /** 隐藏界面：只剩画面。再点一下（或按空格）就回来 */
  setClean(on) {
    this.clean = !!on;
    this.root.classList.toggle('is-clean', this.clean);
  }

  /** 快进模式：载入存档后自动演到上次的进度，中途可以按下小条停下 */
  setFastForward(on) {
    this.fastForward = !!on;
    if (this.el.ffChip) this.el.ffChip.classList.toggle('is-on', this.fastForward);
  }

  /** 快进时把所有时长归零 */
  _dur(d) {
    return this.fastForward ? 0 : d;
  }

  setTitle(title) {
    this.title = title || '';
    if (this.el.chapter) this.el.chapter.querySelector('.vn-chapter__title').textContent = this.title;
  }

  /** 左上角的状态徽记：用来标明「现在是模拟模式」这类全局状态 */
  setModeBadge(text, kind = 'warn') {
    if (!this.el.modeBadge) return;
    if (!text) {
      this.el.modeBadge.classList.remove('is-on');
      this.el.modeBadge.textContent = '';
      return;
    }
    this.el.modeBadge.textContent = text;
    this.el.modeBadge.dataset.kind = kind;
    this.el.modeBadge.classList.add('is-on');
  }

  /* --------------------------------------------------------------- 状态栏 */

  /**
   * 刷新右上角状态栏。传空数组就把整块收起来。
   *
   * @param {Array<{label:string,value:string}>} rows 解析出来的栏目
   * @param {{title?:string, note?:string}} [opts]
   */
  setStatus(rows, opts = {}) {
    const el = this.el.status;
    if (!el) return;
    const list = (Array.isArray(rows) ? rows : []).filter((r) => r && String(r.label || '').trim());

    this._statusRows = list;
    if (!list.length) {
      el.classList.remove('is-on', 'is-open');
      clear(el);
      return;
    }

    const title = opts.title || this._statusTitle || '状态';
    this._statusTitle = title;
    const collapsed = this._statusCollapsed;
    el.classList.add('is-on');
    el.classList.toggle('is-open', !collapsed);
    clear(el);

    const head = h('button', {
      class: 'vn-status-head',
      type: 'button',
      title: collapsed ? '展开状态栏' : '收起状态栏',
      onclick: (e) => {
        e.stopPropagation();
        this._statusCollapsed = !this._statusCollapsed;
        try {
          localStorage.setItem('vn.status.collapsed', this._statusCollapsed ? '1' : '0');
        } catch {
          /* 忽略 */
        }
        el.classList.toggle('is-open', !this._statusCollapsed);
      },
    },
      h('i', { class: 'vn-status-dot' }),
      h('span', { class: 'vn-status-title' }, title),
      h('span', { class: 'vn-status-en' }, 'STATUS'),
      h('span', { class: 'vn-status-caret' }, iconEl('down'))
    );
    el.appendChild(head);

    const body = h('div', { class: 'vn-status-body' });
    const prev = this._statusPrev;
    const next = new Map();
    for (const r of list) {
      const value = String(r.value == null ? '' : r.value).trim();
      const key = String(r.label);
      next.set(key, value);
      /* 这一轮真的变了 → 闪一下，让玩家看见「时间往前走了」 */
      const changed = prev.has(key) && prev.get(key) !== value && value !== '';
      body.appendChild(
        h('div', { class: ['vn-status-row', value ? '' : 'is-blank', changed ? 'is-changed' : ''] },
          h('span', { class: 'vn-status-key' }, r.label),
          h('span', { class: 'vn-status-val' },
            /* 换行要真的换行（模型偶尔把「当前位置」写成两行） */
            value.split('\n').map((line, i) => h('span', { class: ['vn-status-line', i > 0 ? 'is-cont' : ''] }, line || '—'))
          )
        )
      );
    }
    this._statusPrev = next;
    el.appendChild(body);
  }

  /** 读回当前面板上的数据（存档、报告里要用） */
  getStatusRows() {
    return this._statusRows ? this._statusRows.slice() : [];
  }

  /**
   * 只更新一栏 —— 剧本里的 `@status 时间：次日 07:30` 走这条。
   * 栏不存在就按世界栏目表的顺序插进去；世界没绑状态栏时也会照常出现
   * （剧本自己写了 @status，就说明这个故事想要状态栏）。
   */
  async setStatusField(label, value) {
    const key = String(label == null ? '' : label).trim();
    if (!key) return;
    const rows = this._statusRows ? this._statusRows.slice() : [];
    const same = (a, b) => a === b || a.startsWith(b) || b.startsWith(a);
    const hit = rows.find((r) => same(String(r.label), key));
    if (hit) hit.value = String(value == null ? '' : value);
    else rows.push({ label: key, value: String(value == null ? '' : value) });
    this._statusTitle = this._statusTitle || '状态';
    this.setStatus(rows, { title: this._statusTitle });
  }

  /** 状态栏面板的标题（世界给的那个名字；剧本没绑世界时是「状态」） */
  setStatusTitle(title) {
    this._statusTitle = String(title || '').trim() || '状态';
  }

  /* --------------------------------------------------------------- 舞台快照 */

  /**
   * 此刻舞台上的实况。
   *
   * 这是发给导演模型的**关键信息**：没有它，模型不知道谁已经站在台上了，
   * 于是下一轮又写一次 `@show 罗拉 at 中` —— 屏幕上就出现两个罗拉。
   */
  snapshot() {
    const recs = [...this.slots.values()].sort(
      (a, b) => (POSITION_BASE[a.pos] ?? 50) - (POSITION_BASE[b.pos] ?? 50)
    );
    const sprites = recs.map((r) => ({ pos: r.pos, label: posLabel(r.pos), name: String(r.name) }));
    /* 都亮着 = 没有聚光；只剩一个亮着 = 聚光在他身上 */
    const lit = recs.filter((r) => !r.el.classList.contains('is-dimmed'));
    const focus = !recs.length || lit.length === recs.length ? '' : lit.map((r) => String(r.name)).join('、');

    return { background: this._bgName || '', sprites, focus, cg: this._cgName || '' };
  }

  /** 把快照渲染成一段中文，直接塞进提示词 */
  describeStage() {
    const s = this.snapshot();
    const bg = !s.background ? '（还没有设置）' : s.background === '__black__' ? '纯黑（@bg none）' : s.background;
    const lines = [`当前背景：${bg}`];
    lines.push(
      s.sprites.length
        ? `台上立绘：${s.sprites.map((x) => `${x.label}=${x.name}`).join('、')}`
        : '台上立绘：（空的，一个人都没有）'
    );
    /* 有 CG 盖着的时候必须说出来 —— 否则模型读不到「现在画面被一张 CG 占着」，
       也就不会想到要 @cg clear 把它收掉。 */
    if (s.cg) lines.push(`当前演出 CG：${s.cg}（正盖在画面上，人物被它挡住；收掉用 @cg clear）`);

    if (s.focus) lines.push(`当前聚光：${s.focus}（其余变暗）`);
    else if (s.sprites.length) lines.push('当前聚光：无（台上的人都亮着）');
    return lines.join('\n');
  }

  /** 手动展开 / 收起 */
  toggleStatus(force) {
    const el = this.el.status;
    if (!el || !el.classList.contains('is-on')) return;
    this._statusCollapsed = force === undefined ? !this._statusCollapsed : !force;
    try {
      localStorage.setItem('vn.status.collapsed', this._statusCollapsed ? '1' : '0');
    } catch {
      /* 忽略 */
    }
    el.classList.toggle('is-open', !this._statusCollapsed);
  }

  /* --------------------------------------------------------------- 素材 */

  setAssets(assets) {
    this.assets = assets || {};
    this.charCards = new Map();
    for (const card of this.assets.characters || []) {
      const id = String(card.id || card.name || '').toLowerCase();
      if (!id) continue;
      this.charCards.set(id, card);
      if (card.displayName) this.charCards.set(String(card.displayName).toLowerCase(), card);
      if (card.name) this.charCards.set(String(card.name).replace(/\.[^.]+$/, '').toLowerCase(), card);
    }

    this.bgIndex = new Map();
    for (const f of this.assets.backgrounds || []) for (const k of keyVariants(f.name)) this.bgIndex.set(k, f.url);

    this.spriteList = (this.assets.sprites || []).map((f) => f.name);
    this.spriteIndex = new Map();
    for (const f of this.assets.sprites || []) {
      for (const k of keyVariants(f.name)) if (!this.spriteIndex.has(k)) this.spriteIndex.set(k, f.url);
    }

    this.audioIndex = new Map();
    for (const f of this.assets.audio || []) for (const k of keyVariants(f.name)) this.audioIndex.set(k, f.url);
  }

  /**
   * 把一个**运行时才出现**的立绘注册进来（原创 NPC 用）。
   *
   * 它不进 assets、不进素材库、也不落盘 —— 只活在这一局的内存里。
   * 新名字优先：如果素材库里已经有同名的，这次的仍然会盖过它，
   * 因为「这场戏里的原创角色」比「素材库里碰巧同名的那张」更该被看到。
   *
   * @param {string} name 立绘名（@show 用的那个名字）
   * @param {string} url  图片地址
   */
  registerSprite(name, url) {
    const n = String(name || '').trim();
    const u = String(url || '').trim();
    if (!n || !u) return false;
    for (const k of keyVariants(n)) this.spriteIndex.set(k, u);
    if (!this.spriteList.includes(n)) this.spriteList.push(n);
    return true;
  }

  /**
   * 找说话人对应的角色卡。
   * 模型经常把立绘名当说话人写（「艾莉丝_平静：……」），这里兜一层：
   * 精确匹配不到时，去掉最后一个下划线后面的部分再试一次。
   */
  cardFor(name) {
    if (!name) return null;
    const key = String(name).toLowerCase();
    const direct = this.charCards.get(key);
    if (direct) return direct;
    const cut = key.lastIndexOf('_');
    if (cut > 0) {
      const base = this.charCards.get(key.slice(0, cut));
      if (base) return base;
    }
    return null;
  }

  /** 名字牌上真正要显示的名字：优先用角色卡的显示名 */
  displayNameFor(speaker) {
    const card = this.cardFor(speaker);
    if (card) return card.displayName || card.data?.name || card.id || speaker;
    const s = String(speaker || '');
    const cut = s.lastIndexOf('_');
    return cut > 0 ? s.slice(0, cut) : s;
  }

  resolveBackground(name) {
    const keys = keyVariants(name);
    if (!keys.length) return null;
    for (const k of keys) if (this.bgIndex.has(k)) return this.bgIndex.get(k);
    for (const [k, url] of this.bgIndex) {
      for (const query of keys) if (k.startsWith(query) || query.startsWith(k)) return url;
    }
    return null;
  }

  /**
   * 立绘库是一份扁平清单：按文件名直接取图。
   * 引擎不做任何「角色 → 立绘」的映射，角色与状态全靠文件名表达。
   */
  resolveSprite(name) {
    const keys = keyVariants(name);
    if (!keys.length) return null;
    for (const k of keys) if (this.spriteIndex.has(k)) return this.spriteIndex.get(k);

    /* 兜底：模型会照着别的角色「名字_表情」的命名规律自己加后缀。
       实测踩过 —— 槐琥只有一个立绘（槐琥.png），模型写了「槐琥_平静」，
       于是整张立绘消失。这里逐段剥掉后缀再试（槐琥_平静 → 槐琥），
       剥完不足两个字就停。 */
    const raw = String(name || '').trim();
    let stem = raw.replace(/\.[^.\\/]+$/, '');
    while (stem.includes('_')) {
      stem = stem.slice(0, stem.lastIndexOf('_')).trim();
      if (stem.length < 2) break;
      for (const k of keyVariants(stem)) if (this.spriteIndex.has(k)) return this.spriteIndex.get(k);
    }
    return null;
  }

  /** 找不到立绘时，列出库里相近的名字，方便作者和模型自我纠正 */
  suggestSprites(name, limit = 6) {
    const raw = String(name || '').trim().toLowerCase();
    if (!raw) return [];
    const head = raw.split(/[_\-\s·]/)[0];
    const scored = [];
    for (const file of this.spriteList) {
      const base = file.replace(/\.[^.]+$/, '');
      const low = base.toLowerCase();
      let score = -1;
      if (low === raw) score = 100;
      else if (low.startsWith(raw)) score = 80;
      else if (raw.startsWith(low)) score = 60;
      else if (head && low.startsWith(head)) score = 40;
      if (score >= 0) scored.push({ file: base, score });
    }
    scored.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file, 'zh-Hans-CN'));
    return scored.slice(0, limit).map((s) => s.file);
  }

  resolveAudio(name) {
    const keys = keyVariants(name);
    for (const k of keys) if (this.audioIndex.has(k)) return this.audioIndex.get(k);
    for (const [k, url] of this.audioIndex) {
      for (const q of keys) if (k.startsWith(q)) return url;
    }
    return null;
  }

  /* --------------------------------------------------------- 状态与交互 */

  setProgress(pc, total) {
    const pct = total > 0 ? Math.max(0, Math.min(100, ((pc + 1) / total) * 100)) : 0;
    if (this.el.progressBar) this.el.progressBar.firstChild.style.width = `${pct.toFixed(2)}%`;
  }

  notice(message, level = 'info') {
    this.notices.push({ message, level });
    const key = `${level}:${message}`;
    if (this._noticed.has(key)) return;
    this._noticed.add(key);
    if (level === 'info' || !this.el.toast) return;
    const item = h('div', { class: ['vn-notice', `is-${level}`] }, h('i'), h('span', null, message));
    this.el.toast.appendChild(item);
    requestAnimationFrame(() => item.classList.add('is-in'));
    setTimeout(() => {
      item.classList.remove('is-in');
      setTimeout(() => item.remove(), 300);
    }, 4200);
  }

  setSpeed(ms) {
    this.textSpeed = Math.max(0, Number(ms) || 0);
  }

  setTextbox(visible) {
    this.frame.classList.toggle('no-textbox', !visible);
  }

  toggleAuto(force) {
    this.auto = typeof force === 'boolean' ? force : !this.auto;
    if (this.el.autoBtn) {
      this.el.autoBtn.classList.toggle('is-on', this.auto);
      const label = this.el.autoBtn.querySelector('.vn-hud-label');
      if (label) label.textContent = this.auto ? '自动 ON' : '自动 OFF';
    }
    if (this.auto && this._advance) this._scheduleAuto();
    this.noticeAuto();
  }

  noticeAuto() {
    if (this.el.hud) this.el.hud.dataset.auto = this.auto ? '1' : '0';
  }

  _onAdvanceClick() {
    if (this._typing) {
      this._skipTyping = true;
      return;
    }
    if (this._advance) this._doAdvance();
  }

  _doAdvance() {
    if (this._autoTimer) {
      clearTimeout(this._autoTimer);
      this._autoTimer = null;
    }
    const resolve = this._advance;
    this._advance = null;
    this.alignNext(false);
    if (resolve) resolve('advance');
  }

  alignNext(show) {
    this.el.next?.classList.toggle('is-on', !!show);
    this.el.clickHint?.classList.toggle('is-on', !!show && this.frame.classList.contains('is-clickwait'));
  }

  _scheduleAuto() {
    if (this._autoTimer) clearTimeout(this._autoTimer);
    const chars = (this.el.text.textContent || '').length;
    const wait = Math.min(4200, Math.max(900, 700 + chars * 55));
    this._autoTimer = setTimeout(() => this._doAdvance(), wait);
  }

  _awaitAdvance({ clickWait = false } = {}) {
    if (this.fastForward) return Promise.resolve('advance');
    if (this._cancelled || this.timeline.cancelled) return Promise.resolve(CANCELLED);
    this.frame.classList.toggle('is-clickwait', clickWait);
    this.alignNext(true);
    return new Promise((resolve) => {
      this._advance = resolve;
      if (this.auto && !clickWait) this._scheduleAuto();
    });
  }

  _awaitInteraction() {
    if (this._cancelled || this.timeline.cancelled) return Promise.resolve(CANCELLED);
    return new Promise((resolve) => {
      this._pending = resolve;
    });
  }

  _resolveInteraction(value) {
    const resolve = this._pending;
    this._pending = null;
    if (resolve) resolve(value);
  }

  cancel() {
    this._cancelled = true;
    this.timeline.cancel();
    if (this._autoTimer) {
      clearTimeout(this._autoTimer);
      this._autoTimer = null;
    }
    const adv = this._advance;
    this._advance = null;
    if (adv) adv(CANCELLED);
    const pend = this._pending;
    this._pending = null;
    if (pend) pend(CANCELLED);
    this.el.hit.style.pointerEvents = 'none';
  }

  destroy() {
    this.cancel();
    document.removeEventListener('keydown', this._onKey);
    if (this._audioBgm) {
      try {
        this._audioBgm.pause();
      } catch {
        /* ignore */
      }
      this._audioBgm = null;
    }
    clear(this.root);
  }

  /* ------------------------------------------------------------- 背景 */

  /**
   * 找不到完全同名的背景时，挑一张最像的。
   *
   * 模型偶尔会**照着命名规律自己拼一个名字**（真实踩过两次：
   * 「谢拉格·圣山北坡·猎道·夜雪」和「谢拉格·圣山北坡·猎道·夜」），
   * 而素材库里根本没有 —— 于是玩家看到的要么是一块空白色块，
   * 要么（兜底生效时）一张**类型完全不对**的图。
   *
   * 判据分两级，先用标签、再用字：
   *   1. 标签集重合（主）。请求名自己也能过一遍视觉标签词表
   *      （「…猎道·夜」→ 小路·山地·夜晚），拿它去比候选的标签集。
   *   2. 共用字比例（次）。标签分不出高下时再数共用几个字。
   */
  fuzzyBackground(name) {
    const bare = (s) => String(s || '').replace(/[·・‧•∙.．\s]/g, '');
    const want = new Set(bare(name));
    if (want.size < 3) return null;
    const wantLabels = new Set(visualLabels(name, 8));

    let best = null;
    for (const f of this.assets.backgrounds || []) {
      const stem = String(f.name).replace(/\.[^.]+$/, '');
      const have = new Set(bare(stem));
      let shared = 0;
      for (const ch of want) if (have.has(ch)) shared++;
      const chars = shared / want.size;
      if (shared < 3 || chars < 0.4) continue;

      let labels = 0;
      if (wantLabels.size) {
        for (const l of visualLabels(stem, 8)) if (wantLabels.has(l)) labels++;
      }
      const score = labels * 10 + chars; // 标签优先，字面作次
      if (!best || score > best.score) best = { name: stem, url: f.url, score, labels, chars };
    }
    return best;
  }

  /**
   * 演出 CG：全屏一张图。
   *
   * 和 @bg 的区别：CG 压在**立绘之上**（立绘层与 CG 层是并列的），
   * 所以插 CG 的时候人会自然被盖住 —— 但引擎**不强制**先 @hide，
   * 那是演出习惯，交给提示词与模型判断。
   *
   * 名字可以是：
   *   · `@cg /plugins/cg-comfyui/cg/xxx.png`  ← 插件生成的图（绝对路径）
   *   · `@cg 某张素材名`                        ← assets 里已有的图
   *   · `@cg clear`                            ← 收起
   */
  async cg(ins) {
    const el = this.el.cg;
    if (!el) return;
    const name = ins && ins.name;
    const dur = this._dur(ins?.effect?.duration ?? 520);

    if (!name) {
      if (!el.classList.contains('is-open')) return;
      el.style.transition = `opacity ${dur}ms ease-in`;
      el.classList.remove('is-open');
      await this.timeline.sleep(dur);
      el.style.backgroundImage = '';
      this._cgName = null;
      return;
    }

    /* 绝对路径 / 协议 / data: 直接用；否则当素材名去库里找 */
    const direct = /^(https?:\/\/|\/|data:)/.test(name);
    const src = direct ? name : this.resolveBackground(name);
    if (!src) {
      this.notice(`找不到 CG「${name}」（第 ${ins?.line ?? '?'} 行）`, 'warn');
      return;
    }
    await this._preload(src);
    el.style.transition = `opacity ${dur}ms ease-out`;
    el.style.backgroundImage = `url("${src}")`;
    // 先无过渡地起一层，再打开，避免浏览器把「从无到有」当成无动画
    void el.offsetWidth;
    el.classList.add('is-open');
    this._cgName = name;
    await this.timeline.sleep(dur);
  }

  async setBackground(name, effect, ins) {
    if (!name) return;
    if (name === this._bgName) return;
    const dur = this._dur(effect?.duration ?? 480);
    const type = effect?.type || 'fade';

    let url = null;
    let placeholder = false;
    let used = name;
    let preloaded = null;
    if (name !== '__black__') {
      url = this.resolveBackground(name);
      if (!url) {
        const alt = this.fuzzyBackground(name);
        if (alt) {
          /* 有像的就用像的 —— 观众看到的是一张真图，不是一块白 */
          used = alt.name;
          url = alt.url;
          this.notice(`没有「${name}」这张背景，用了最接近的「${alt.name}」代替（第 ${ins?.line ?? '?'} 行）`, 'warn');
        } else if (this._bgName) {
          /* 一张都不像：**干脆不换**，保留当前这张。总比给观众看一块空白强。 */
          this.notice(`找不到背景图「${name}」，也没有相近的备用 —— 这张先不换（第 ${ins?.line ?? '?'} 行）`, 'warn');
          return;
        } else {
          placeholder = true;
          this.notice(`找不到背景图「${name}」，已用占位色块代替（第 ${ins?.line ?? '?'} 行）`, 'warn');
        }
      }
      preloaded = await this._preload(url);
    }

    /* v5「澄金」：背景图交给 CSS，舞台底部的水面用同一张图做倒影 */
    if (isTheme('v5')) this._paintWater(url, preloaded, type === 'none' || dur === 0);

    const nextIndex = 1 - this._bgActive;
    const next = this.bgLayers[nextIndex];
    const cur = this.bgLayers[this._bgActive];

    const paint = (el) => {
      /* 一律用 used（真正要显示的那张），不能用请求里的 name ——
         名字被兜底替换过之后，两者就不一样了。 */
      if (used === '__black__') {
        el.style.background = '#07080b';
        el.removeAttribute('data-ph');
      } else if (placeholder) {
        el.style.background = hashGradient(used);
        el.dataset.ph = String(used);
      } else {
        el.style.background = `#0b0d10 url("${url}") center/cover no-repeat`;
        el.removeAttribute('data-ph');
      }
      el.style.mixBlendMode = type === 'dissolve' ? 'screen' : 'normal';
    };

    if (type === 'black' || type === 'white') {
      const color = type === 'white' ? '#ffffff' : '#000000';
      const half = Math.max(60, dur / 2);
      this.el.flash.style.background = color;
      this.el.flash.style.transition = `opacity ${half}ms ease-out`;
      this.el.flash.style.opacity = '1';
      await this.timeline.sleep(half);
      paint(next);
      next.style.transition = 'none';
      next.style.opacity = '1';
      cur.style.opacity = '0';
      this._bgActive = nextIndex;
      this.el.flash.style.transition = `opacity ${half}ms ease-in`;
      this.el.flash.style.opacity = '0';
      await this.timeline.sleep(half);
    } else if (type === 'none' || dur === 0) {
      paint(cur);
      cur.style.transition = 'none';
      cur.style.opacity = '1';
      next.style.opacity = '0';
    } else {
      paint(next);
      next.style.transition = 'none';
      next.style.opacity = '0';
      void next.offsetWidth;
      next.style.transition = `opacity ${dur}ms cubic-bezier(.22,.61,.36,1)`;
      cur.style.transition = 'none';
      cur.style.opacity = '1';
      next.style.opacity = '1';
      await this.timeline.sleep(dur);
      cur.style.opacity = '0';
      next.style.mixBlendMode = 'normal';
      this._bgActive = nextIndex;
    }
    this._bgName = used;
  }

  /**
   * v5「澄金」：把当前背景图交给 CSS（--vn5-bg / --vn5-ar），
   * 舞台底部的水面用同一张图做倒影；换图时重播一圈涟漪。别的主题不调它。
   */
  _paintWater(url, img, instant = false) {
    const bg = this.el.bg;
    const ar = img && img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 0;
    if (url && ar) {
      bg.style.setProperty('--vn5-bg', `url("${url}")`);
      bg.style.setProperty('--vn5-ar', ar.toFixed(4));
      bg.classList.add('has-water');
    } else {
      bg.style.removeProperty('--vn5-bg');
      bg.style.removeProperty('--vn5-ar');
      bg.classList.remove('has-water');
    }
    bg.classList.remove('is-rippling');
    if (instant) return;
    void bg.offsetWidth;
    bg.classList.add('is-rippling');
  }

  /* 预载一张图；resolve 的是 Image 本身（失败 / 超时也 resolve，naturalWidth 为 0） */
  _preload(url) {
    if (!url) return Promise.resolve(null);
    return new Promise((resolve) => {
      const img = new Image();
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve(img);
      };
      img.onload = finish;
      img.onerror = finish;
      setTimeout(finish, 2500);
      img.src = url;
    });
  }

  /* ------------------------------------------------------------- 立绘 */
  /*
   * 立绘模型：位置槽位（slot）
   *   · 一个位置（left / center / right …）上最多只挂一张立绘
   *   · @show 就是把「某张立绘文件」放到「某个位置」上
   *   · 该位置已有别的立绘时直接顶掉：写了过渡就交叠淡出，没写就硬切
   *   · 引擎不认识「角色」，也不做任何名字与立绘的绑定 ——
   *     角色与状态的对应关系由文件名（角色_状态）承担，交给导演模型自由安排
   */

  async show(sprite, pos, ins = {}) {
    const effect = ins.effect || { type: 'none', duration: 0 };
    const current = this.slots.get(pos) || null;
    const url = this.resolveSprite(sprite);

    if (!url) {
      const hints = this.suggestSprites(sprite);
      this.notice(
        `找不到立绘「${sprite}」（第 ${ins.line ?? '?'} 行）` +
          (hints.length ? `——立绘库里相近的有：${hints.join('、')}` : '——立绘库还是空的，请先在「角色与素材」里导入'),
        'warn'
      );
    }

    /*
     * 这里**故意不做任何去重**。
     *
     * 同一张立绘当然可以同时出现在好几个位置上：三个士兵、一排平民，
     * 或者梦境 / 伪装 / 幻影里同一个人的两个分身 —— 引擎没有资格替剧本判断
     * 哪一种才算「正确」，它只负责照做。
     *
     * 防止「模型忘了她还在台上、于是又叫上台一次」靠的是另外两件事：
     *   ① 每轮请求里带上【此刻舞台上的实况】（stage.describeStage()），
     *      模型据此知道谁已经站在哪个位置；
     *   ② 提示词里那一条「她已经站在台上了 → 用 @move，不要重复 @show」。
     */

    // 同一个位置已经是同一张：只更新参数，不重新入场、也不做任何过渡
    if (current && current.name === sprite) {
      if (ins.scale) current.scale = ins.scale;
      if (ins.flip !== undefined) current.flip = ins.flip;
      current.el.style.transition = 'none';
      current.el.style.transform = this._transform(current);
      current.el.style.opacity = '1';
      return;
    }

    const rec = {
      name: sprite,
      url,
      pos,
      order: this._order++,
      scale: ins.scale || 1,
      flip: !!ins.flip,
      el: h('div', { class: 'vn-sprite', dataset: { sprite: String(sprite), pos } }),
    };
    this._setSpriteImage(rec, url, sprite);

    if (current) this._replaceSlot(current, effect);

    this.slots.set(pos, rec);
    this.el.sprites.appendChild(rec.el);
    this._place(rec);
    await this._spriteEnter(rec, effect);
  }

  /** 顶掉同一位置上的旧立绘：有过渡就让它同时退场，没过渡就直接抽走 */
  _replaceSlot(rec, effect) {
    if (this.slots.get(rec.pos) === rec) this.slots.delete(rec.pos);
    if (effect && effect.type !== 'none' && effect.duration > 0) {
      this._spriteExit(rec, effect).catch(() => {});
    } else {
      rec.el.remove();
    }
  }

  _setSpriteImage(rec, url, sprite) {
    clear(rec.el);
    rec.url = url || null;
    if (url) {
      const img = h('img', { class: 'vn-sprite-img', src: url, alt: String(sprite), draggable: 'false' });
      img.addEventListener('error', () => {
        clear(rec.el);
        rec.el.appendChild(this._spritePlaceholder(sprite));
      });
      rec.el.appendChild(img);
    } else {
      rec.el.appendChild(this._spritePlaceholder(sprite));
    }
  }

  _spritePlaceholder(sprite) {
    const parts = String(sprite).split(/[_\-\s]/);
    const who = parts[0] || String(sprite);
    const state = parts.slice(1).join(' ');
    return h('div', { class: 'vn-sprite-ph', style: { '--ph-color': hashColor(who) } },
      h('div', { class: 'vn-sprite-ph-figure' }),
      h('div', { class: 'vn-sprite-ph-name' }, who),
      state ? h('div', { class: 'vn-sprite-ph-state' }, state) : null
    );
  }

  /** 把立绘放到它该在的位置上（moveDuration > 0 时带滑动过渡） */
  _place(rec, moveDuration = 0) {
    const el = rec.el;
    el.style.transition = moveDuration > 0 ? `left ${moveDuration}ms cubic-bezier(.22,.61,.36,1)` : 'none';
    el.style.left = `${POSITION_BASE[rec.pos] ?? 50}%`;
    el.style.zIndex = String(rec.order);
    el.style.transform = this._transform(rec);
  }

  _transform(rec, extra = {}) {
    return composeTransform({
      x: extra.x || 0,
      y: extra.y || 0,
      scale: (extra.scale || 1) * (rec.scale || 1),
      flip: rec.flip,
    });
  }

  async _spriteEnter(rec, effect) {
    const el = rec.el;
    const dur = this._dur(effect?.duration ?? 0);
    const type = effect?.type || 'none';
    if (type === 'none' || dur <= 0) {
      el.style.transition = 'none';
      el.style.opacity = '1';
      el.style.transform = this._transform(rec);
      return;
    }
    const start = {
      fade: { opacity: 0 },
      rise: { opacity: 0, y: 60 },
      zoom: { opacity: 0, scale: 0.9 },
      slide: { opacity: 0, x: rec.pos.includes('left') ? -120 : rec.pos.includes('right') ? 120 : 0 },
      dissolve: { opacity: 0 },
      black: { opacity: 0 },
      white: { opacity: 0 },
    }[type] || { opacity: 0 };

    el.style.transition = 'none';
    el.style.opacity = String(start.opacity ?? 0);
    el.style.transform = this._transform(rec, { x: start.x, y: start.y, scale: start.scale });
    await nextFrame();
    el.style.transition = `opacity ${dur}ms cubic-bezier(.22,.61,.36,1), transform ${dur}ms cubic-bezier(.22,.61,.36,1)`;
    el.style.opacity = '1';
    el.style.transform = this._transform(rec);
    await this.timeline.sleep(dur);
  }

  async _spriteExit(rec, effect) {
    const el = rec.el;
    const dur = this._dur(effect?.duration ?? 0);
    const type = effect?.type || 'none';
    if (type !== 'none' && dur > 0) {
      const end = {
        fade: { opacity: 0 },
        rise: { opacity: 0, y: 60 },
        zoom: { opacity: 0, scale: 0.9 },
        slide: { opacity: 0, x: rec.pos.includes('left') ? -120 : rec.pos.includes('right') ? 120 : 0 },
      }[type] || { opacity: 0 };
      el.style.transition = `opacity ${dur}ms cubic-bezier(.22,.61,.36,1), transform ${dur}ms cubic-bezier(.22,.61,.36,1)`;
      void el.offsetWidth;
      el.style.opacity = String(end.opacity ?? 0);
      el.style.transform = this._transform(rec, { x: end.x, y: end.y, scale: end.scale });
      await this.timeline.sleep(dur);
    }
    el.remove();
  }

  /**
   * 把 @hide / @move / @focus 的目标解析成具体的槽位记录。
   * 名字匹配是「宽容」的：先精确同名，再退一步按前缀找 ——
   * 因为模型常常写角色名（罗兰），而台上那张叫「罗兰_平静」。
   */
  _resolveTargets(target) {
    if (!target || target === '*' || target.all) return [...this.slots.values()];
    if (typeof target === 'string') {
      const pos = POSITION_ALIAS_LOCAL(target);
      if (pos) return this.slots.has(pos) ? [this.slots.get(pos)] : [];
      return this._byName(target);
    }
    if (target.fromPos) return this.slots.has(target.fromPos) ? [this.slots.get(target.fromPos)] : [];
    if (target.pos) return this.slots.has(target.pos) ? [this.slots.get(target.pos)] : [];
    if (target.sprite) return this._byName(target.sprite);
    return [...this.slots.values()];
  }

  /** 按立绘名找台上的槽位：精确 → 前缀（角色名对角色_状态） */
  _byName(name) {
    const list = [...this.slots.values()];
    const exact = list.filter((r) => r.name === name);
    if (exact.length) return exact;
    const key = String(name).toLowerCase();
    const prefixed = list.filter((r) => {
      const n = String(r.name).toLowerCase();
      return n.startsWith(`${key}_`) || n.startsWith(`${key}-`) || n.startsWith(`${key} `);
    });
    return prefixed;
  }

  _describeTarget(target) {
    if (!target || target === '*' || target.all) return '任何立绘';
    if (target.fromPos || target.pos) return `位置「${target.fromPos || target.pos}」`;
    if (target.sprite) return `立绘「${target.sprite}」`;
    return '任何立绘';
  }

  async hide(target, effect) {
    const eff = effect || { type: 'none', duration: 0 };
    const recs = this._resolveTargets(target);
    if (!recs.length) {
      if (target && !target.all) this.notice(`@hide：${this._describeTarget(target)}不在台上`, 'info');
      return;
    }
    await Promise.all(recs.map((rec) => this._removeSlot(rec, eff)));
  }

  async _removeSlot(rec, effect) {
    if (this.slots.get(rec.pos) === rec) this.slots.delete(rec.pos);
    await this._spriteExit(rec, effect);
  }

  async move(target, pos, effect) {
    const eff = effect || { type: 'none', duration: 0 };
    const rec = this._resolveTargets(target)[0];
    if (!rec) {
      this.notice(`@move：${this._describeTarget(target)}不在台上`, 'info');
      return;
    }
    if (rec.pos === pos) return;
    const occupant = this.slots.get(pos);
    if (occupant && occupant !== rec) this._replaceSlot(occupant, eff);
    this.slots.delete(rec.pos);
    rec.pos = pos;
    rec.el.dataset.pos = pos;
    this.slots.set(pos, rec);
    const dur = eff.type === 'none' ? 0 : this._dur(eff.duration || 0);
    this._place(rec, dur);
    if (dur > 0) await this.timeline.sleep(dur);
  }

  async clear(effect) {
    await this.hide({ all: true }, effect || { type: 'none', duration: 0 });
    this.el.sprites.classList.remove('has-focus');
  }

  async focus(target) {
    const isSpecific = !!(target && (target.sprite || target.pos));
    const rec = isSpecific ? this._resolveTargets(target)[0] || null : null;
    for (const r of this.slots.values()) r.el.classList.toggle('is-dimmed', !!rec && r !== rec);
    this.el.sprites.classList.toggle('has-focus', !!rec);
    if (isSpecific && !rec) {
      const onStage = [...this.slots.values()].map((r) => r.name).join('、') || '（台上一个人都没有）';
      this.notice(`@focus：${this._describeTarget(target)}不在台上。台上现在是：${onStage}`, 'info');
    }
  }

  /* ------------------------------------------------------------- 特效 */

  async shake(ins) {
    if (this.fastForward) return;
    const { intensity = 9, duration = 600, axis = 'both' } = ins || {};
    if (!duration) return;
    await this.timeline.animate(this.frame, shakeKeyframes(intensity, axis, duration), {
      duration,
      easing: 'linear',
      fill: 'none',
    });
    this.frame.style.transform = '';
  }

  async flash(ins) {
    if (this.fastForward) return;
    const { color = '#ffffff', duration = 220, intensity = 0.92 } = ins || {};
    const el = this.el.flash;
    const half = Math.max(28, duration / 2);
    el.style.background = color;
    el.style.transition = 'none';
    el.style.opacity = '0';
    void el.offsetWidth;
    el.style.transition = `opacity ${half}ms ease-out`;
    el.style.opacity = String(intensity);
    await this.timeline.sleep(half);
    el.style.transition = `opacity ${half}ms ease-in`;
    el.style.opacity = '0';
    await this.timeline.sleep(half);
  }

  async blackout(ins) {
    const { mode = 'in', duration = 700 } = ins || {};
    const el = this.el.black;
    const dur = this._dur(duration);
    /* 记着黑幕是不是还盖着 —— 忘了写 @blackout out 的时候要能兜住（见 clearBlackout） */
    this._blackout = mode === 'in';
    if (mode === 'clear') {
      el.style.transition = 'none';
      el.style.opacity = '0';
      return;
    }
    const target = mode === 'in' ? '1' : '0';
    if (dur <= 0) {
      el.style.transition = 'none';
      el.style.opacity = target;
      return;
    }
    el.style.transition = `opacity ${dur}ms cubic-bezier(.22,.61,.36,1)`;
    void el.offsetWidth;
    el.style.opacity = target;
    await this.timeline.sleep(dur);
  }

  /**
   * 收掉还盖着的黑幕，返回「确实收掉了一层」。
   *
   * 黑幕不会自己回来：写了 @blackout in 忘写 out，画面就一直黑着，
   * 而且故事其实还在正常往前走 —— 玩家什么都看不见，看起来就像卡死了。
   * 所以运行时在要玩家输入之前会调这个兜一层。
   */
  clearBlackout() {
    if (!this._blackout) return false;
    this._blackout = false;
    const el = this.el.black;
    el.style.transition = 'opacity 400ms cubic-bezier(.22,.61,.36,1)';
    void el.offsetWidth;
    el.style.opacity = '0';
    return true;
  }

  async letterbox(on) {
    this.frame.classList.toggle('has-bars', !!on);
  }

  async wait(ms) {
    if (this.fastForward) return;
    await this.timeline.sleep(ms);
  }

  async click(hint) {
    if (this.fastForward) return;
    if (hint) this.notice(hint, 'info');
    await this._awaitAdvance({ clickWait: true });
    this.frame.classList.remove('is-clickwait');
  }

  /* ------------------------------------------------------------- 文本 */

  _cardInfo(speaker) {
    const card = this.cardFor(speaker);
    const fallbackName = this.displayNameFor(speaker);
    return {
      name: card?.displayName || card?.data?.name || fallbackName || speaker || '',
      /* 角色卡没写配色就不上色（留空 → 样式里的中性白），原创 NPC 才按名字取一个稳定的色相 */
      color: card?.color || card?.data?.color || (speaker && !card ? hashColor(fallbackName) : ''),
    };
  }

  async say(entry) {
    const isNarration = entry.type === 'narration' || !entry.speaker;
    const info = this._cardInfo(entry.speaker);

    this.frame.classList.toggle('is-narration', isNarration);
    clear(this.el.nameplate);
    if (isNarration) {
      this.el.nameplate.style.display = 'none';
    } else {
      this.el.nameplate.style.display = '';
      this.el.nameplate.appendChild(h('i', { class: 'vn-nameplate__bar' }));
      this.el.nameplate.appendChild(h('span', { class: 'vn-name-text' }, info.name));
      this.el.nameplate.style.setProperty('--name-color', info.color);
    }

    await this._typewrite(entry.text);
    if (this._cancelled) return;
    await this._awaitAdvance();
  }

  async _typewrite(text) {
    const nodes = parseInline(text);
    const el = this.el.text;
    clear(el);
    this._typing = true;
    this._skipTyping = false;

    const renderAll = () => {
      clear(el);
      for (const node of nodes) {
        if (node.t === 'br') el.appendChild(h('br'));
        else if (node.t === 'em') el.appendChild(h('em', { class: 'vn-em' }, node.v));
        else if (node.t === 'text') el.appendChild(document.createTextNode(node.v));
      }
    };

    const speed = this.fastForward ? 0 : this.textSpeed;
    if (speed <= 0) {
      renderAll();
      this._typing = false;
      return;
    }

    let host = el;
    for (const node of nodes) {
      if (this._skipTyping || this.timeline.cancelled) break;
      if (node.t === 'br') {
        el.appendChild(h('br'));
        host = el;
        continue;
      }
      if (node.t === 'pause') {
        await this.timeline.sleep(node.ms);
        continue;
      }
      if (node.t === 'em') {
        host = h('em', { class: 'vn-em' });
        el.appendChild(host);
      } else {
        host = el;
      }
      for (const ch of node.v) {
        if (this._skipTyping || this.timeline.cancelled) break;
        host.appendChild(document.createTextNode(ch));
        let delay = speed;
        if ('。！？…—'.includes(ch)) delay += speed * 5;
        else if ('，、；：'.includes(ch)) delay += speed * 2.5;
        await this.timeline.sleep(delay);
      }
      if (host !== el) host = el;
    }

    if (this._skipTyping && !this.timeline.cancelled) renderAll();
    this._typing = false;
    this._skipTyping = false;
  }

  /* --------------------------------------------------------- 玩家交互 */

  async choose(ins) {
    this.frame.classList.add('is-choosing');
    this.el.hit.style.pointerEvents = 'none';
    const layer = this.el.choices;
    clear(layer);

    const list = h('div', { class: 'vn-choice-list' });
    let settled = false;
    const finish = (index) => {
      if (settled) return;
      settled = true;
      layer.classList.remove('is-open');
      this.frame.classList.remove('is-choosing');
      this.el.hit.style.pointerEvents = '';
      setTimeout(() => {
        if (!layer.classList.contains('is-open')) clear(layer);
      }, 260);
      this._resolveInteraction(index);
    };

    ins.options.forEach((opt, i) => {
      const row = h('button', { class: 'vn-choice', type: 'button', 'data-index': String(i), onclick: () => finish(i) },
        h('span', { class: 'vn-choice-key' }, String(i + 1).padStart(2, '0')),
        h('span', { class: 'vn-choice-text' }, opt.text),
        opt.hint ? h('span', { class: 'vn-choice-hint' }, opt.hint) : null,
        iconEl('chevron', 'vn-choice-arrow')
      );
      list.appendChild(row);
    });

    layer.appendChild(
      h('div', { class: 'vn-choice-panel' },
        h('div', { class: 'vn-choice-head' },
          h('span', { class: 'vn-choice-en' }, 'SELECT'),
          ins.prompt ? h('div', { class: 'vn-choice-prompt' }, ins.prompt) : h('div', { class: 'vn-choice-prompt' }, '做出选择')
        ),
        list
      )
    );
    requestAnimationFrame(() => layer.classList.add('is-open'));

    const onKey = (e) => {
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= ins.options.length) {
        e.preventDefault();
        finish(n - 1);
      }
    };
    document.addEventListener('keydown', onKey);
    let result;
    try {
      result = await this._awaitInteraction();
    } finally {
      document.removeEventListener('keydown', onKey);
    }
    return result;
  }

  /**
   * 等待玩家写下自己角色的行动。
   * 输入就放在底部对话框里 —— 不再弹居中的浮层，视觉上和台词是一体的。
   */
  async ask(ins) {
    this.el.hit.style.pointerEvents = 'none';
    this.frame.classList.add('is-inputting');
    this.setTextbox(true);

    /* 名字牌位置暂时改成「你的行动」 */
    const info = ins.actor ? this._cardInfo(ins.actor) : null;
    clear(this.el.nameplate);
    this.el.nameplate.style.display = '';
    this.el.nameplate.style.setProperty('--name-color', info ? info.color : 'var(--ak-blue-hi)');
    this.el.nameplate.appendChild(h('i', { class: 'vn-nameplate__bar' }));
    this.el.nameplate.appendChild(h('span', { class: 'vn-name-text' }, info ? `${info.name} 的行动` : '你的行动'));

    const ta = h('textarea', {
      class: 'vn-input-inline',
      rows: '2',
      placeholder: ins.placeholder || '用一两句话写下你此刻的行动……',
    });
    const hint = h('div', { class: 'vn-input-inline-hint' }, 'Ctrl + Enter 提交 · 提交后交给导演续写');
    let submitting = false;
    let wrap = null;

    const autoGrow = () => {
      ta.style.height = 'auto';
      ta.style.height = `${Math.min(190, Math.max(56, ta.scrollHeight))}px`;
    };

    const finish = () => {
      if (wrap) wrap.remove();
      this.el.textbox.classList.remove('has-input');
      this.frame.classList.remove('is-inputting');
      this.el.hit.style.pointerEvents = '';
    };

    const submit = () => {
      const value = ta.value.trim();
      if (!value) {
        ta.classList.add('is-shake');
        setTimeout(() => ta.classList.remove('is-shake'), 400);
        hint.textContent = '先写下你的行动，哪怕只有一句。';
        return;
      }
      if (submitting) return;
      submitting = true;
      finish();
      this._resolveInteraction(value);
    };

    ta.addEventListener('input', autoGrow);
    ta.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
      e.stopPropagation();
    });

    /* 给插件留一格：输入框下面可以挂「这一轮要不要生成演出 CG」之类的选项 */
    const extra = h('div', { class: 'vn-input-extra' });
    try {
      if (this.hooks && typeof this.hooks.onInputUI === 'function') this.hooks.onInputUI(extra, { ins });
    } catch (err) {
      console.warn('[stage] 插件的输入区扩展出错：', err);
    }

    const submitBtn = h('button', { class: 'vn-input-inline-submit', type: 'button', onclick: submit },
      h('span', null, '提交行动'),
      iconEl('forward')
    );

    wrap = h('div', { class: 'vn-input-inline-wrap' },
      h('div', { class: 'vn-input-inline-prompt' },
        h('span', { class: 'vn-input-inline-en' }, 'ACTION'),
        h('span', null, ins.prompt || '你打算怎么做？')
      ),
      ta,
      extra,
      h('div', { class: 'vn-input-inline-foot' }, hint, submitBtn)
    );

    this.el.textbox.classList.add('has-input');
    this.el.textbox.appendChild(wrap);
    requestAnimationFrame(() => {
      autoGrow();
      ta.focus();
    });

    const result = await this._awaitInteraction();
    if (this._cancelled || this.timeline.cancelled) finish();
    return result;
  }

  async end(ins) {
    const layer = this.el.endLayer;
    clear(layer);
    this.el.hit.style.pointerEvents = 'none';
    const stats = ins && ins.__stats ? ins.__stats : null;

    layer.appendChild(
      h('div', { class: 'vn-end-card' },
        h('div', { class: 'vn-end-mark' }, iconEl('spark')),
        h('div', { class: 'vn-end-en' }, 'OPERATION END'),
        h('div', { class: 'vn-end-title' }, '本章结束'),
        ins?.text ? h('div', { class: 'vn-end-text' }, ins.text) : null,
        stats ? h('div', { class: 'vn-end-stats' }, stats) : null,
        h('div', { class: 'vn-end-actions' },
          h('button', {
            class: 'ak-btn ak-btn--primary',
            type: 'button',
            onclick: () => {
              this._resolveInteraction('restart');
              this.hooks.onRestart && this.hooks.onRestart();
            },
          }, h('span', { class: 'ak-btn__in' }, iconEl('refresh'), '再看一遍')),
          h('button', {
            class: 'ak-btn ak-btn--line',
            type: 'button',
            onclick: () => {
              this._resolveInteraction('exit');
              this.hooks.onExit && this.hooks.onExit();
            },
          }, h('span', { class: 'ak-btn__in' }, iconEl('back'), '回到故事列表'))
        )
      )
    );
    requestAnimationFrame(() => layer.classList.add('is-open'));
    await this._awaitInteraction();
  }

  /* ------------------------------------------------------- 导演接口用的浮层 */

  /** 显示「导演正在写……」的等待浮层 */
  busy(text = '导演正在写这一段……', sub = '') {
    this.busyDone();
    this._busyEl = h('div', { class: 'vn-busy' },
      h('div', { class: 'vn-busy-card' },
        h('div', { class: 'vn-busy-spinner' }, h('i'), h('i'), h('i'), h('b')),
        h('div', { class: 'vn-busy-en' }, 'DIRECTOR · WORKING'),
        h('div', { class: 'vn-busy-text' }, text),
        sub ? h('div', { class: 'vn-busy-sub' }, sub) : null
      )
    );
    this.root.appendChild(this._busyEl);
    requestAnimationFrame(() => {
      if (this._busyEl) this._busyEl.classList.add('is-in');
    });
  }

  busyText(text) {
    if (!this._busyEl) return;
    const el = this._busyEl.querySelector('.vn-busy-text');
    if (el) el.textContent = text;
  }

  busyDone() {
    const el = this._busyEl;
    if (!el) return;
    this._busyEl = null;
    el.classList.remove('is-in');
    setTimeout(() => el.remove(), 240);
  }

  /**
   * 弹一张需要玩家做决定的卡片（出错重试之类的），resolve 被点按钮的 id。
   */
  async interlude({ title = '', message = '', detail = '', actions = [] } = {}) {
    const layer = this.el.endLayer;
    clear(layer);
    this.el.hit.style.pointerEvents = 'none';
    const list = actions.length ? actions : [{ id: 'ok', label: '知道了', kind: 'primary' }];
    const isBad = /失败|出错|错误|连不上/.test(title);

    layer.appendChild(
      h('div', { class: ['vn-end-card', 'is-interlude', isBad ? 'is-bad' : ''] },
        h('div', { class: 'vn-end-mark' }, iconEl(isBad ? 'warning' : 'help')),
        h('div', { class: 'vn-end-en' }, isBad ? 'ERROR' : 'NOTICE'),
        h('div', { class: 'vn-end-title' }, title),
        message ? h('div', { class: 'vn-end-text' }, message) : null,
        detail ? h('pre', { class: 'vn-interlude-detail' }, detail) : null,
        h('div', { class: 'vn-end-actions' },
          list.map((a) =>
            h('button', {
              class: ['ak-btn', a.kind === 'primary' ? 'ak-btn--primary' : a.kind === 'danger' ? 'ak-btn--danger' : 'ak-btn--line'],
              type: 'button',
              onclick: () => {
                layer.classList.remove('is-open');
                this.el.hit.style.pointerEvents = '';
                setTimeout(() => clear(layer), 240);
                this._resolveInteraction(a.id);
              },
            }, h('span', { class: 'ak-btn__in' }, a.label))
          )
        )
      )
    );
    requestAnimationFrame(() => layer.classList.add('is-open'));
    return this._awaitInteraction();
  }

  /* --------------------------------------------------------- 音频（预留） */

  async bgm(name, fade = 800) {
    if (this._audioBgm) {
      try {
        this._audioBgm.pause();
      } catch {
        /* ignore */
      }
      this._audioBgm = null;
    }
    if (!name) return;
    const url = this.resolveAudio(name);
    if (!url) {
      this.notice(`@bgm「${name}」：assets/audio/ 里还没有这个音频，已跳过（音频为预留功能）`, 'info');
      return;
    }
    const audio = new Audio(url);
    audio.loop = true;
    audio.volume = 0;
    try {
      await audio.play();
      const steps = Math.max(1, Math.round(fade / 50));
      for (let i = 1; i <= steps; i++) {
        audio.volume = Math.min(1, i / steps);
        await this.timeline.sleep(50);
      }
    } catch {
      /* 浏览器可能拒绝自动播放 */
    }
    this._audioBgm = audio;
  }

  async se(name) {
    if (!name) return;
    const url = this.resolveAudio(name);
    if (!url) return;
    try {
      const audio = new Audio(url);
      audio.volume = 0.85;
      await audio.play();
    } catch {
      /* ignore */
    }
  }
}

/**
 * 位置别名解析（@hide 左 / @move 中 这类写法）。
 * 不直接依赖 parser.js 的 POSITION_ALIAS 表，舞台只需要认得这五个位置。
 */
function POSITION_ALIAS_LOCAL(token) {
  const t = String(token || '').trim().toLowerCase();
  const map = {
    farleft: 'farleft', '远左': 'farleft',
    left: 'left', '左': 'left',
    center: 'center', centre: 'center', '中': 'center', '中间': 'center',
    right: 'right', '右': 'right',
    farright: 'farright', '远右': 'farright',
  };
  return map[t] || null;
}

export default VNStage;
