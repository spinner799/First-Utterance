/**
 * 首言 · 特效与时间线工具
 * ------------------------------------------------------------
 * 所有「会等待」的演出（等待、震动、闪白、转场）都注册在同一条
 * Timeline 上。这样玩家中途退出 / 重播时，只要 cancel() 一次，
 * 所有挂起的 Promise 都会被释放，不会留下悬空的状态。
 */

export class Timeline {
  constructor() {
    this._timers = new Set();
    this._anims = new Set();
    this.cancelled = false;
  }

  /** 可被打断的等待 */
  sleep(ms) {
    if (this.cancelled) return Promise.resolve('cancelled');
    if (!ms || ms <= 0) return Promise.resolve('done');
    return new Promise((resolve) => {
      const entry = { timer: null, resolve };
      entry.timer = setTimeout(() => {
        this._timers.delete(entry);
        resolve('done');
      }, ms);
      this._timers.add(entry);
    });
  }

  /** 可被打断的 Web Animations 动画 */
  animate(el, keyframes, options) {
    if (this.cancelled || !el || typeof el.animate !== 'function') {
      return this.sleep((options && options.duration) || 0);
    }
    let anim;
    try {
      anim = el.animate(keyframes, options);
    } catch {
      return this.sleep((options && options.duration) || 0);
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        this._anims.delete(anim);
        resolve(v);
      };
      anim.addEventListener('finish', () => finish('done'));
      anim.addEventListener('cancel', () => finish('cancelled'));
      this._anims.add(anim);
    });
  }

  cancel() {
    if (this.cancelled) return;
    this.cancelled = true;
    for (const e of this._timers) {
      clearTimeout(e.timer);
      e.resolve('cancelled');
    }
    this._timers.clear();
    for (const a of this._anims) {
      try {
        a.cancel();
      } catch {
        /* ignore */
      }
    }
    this._anims.clear();
  }

  reset() {
    this.cancel();
    this.cancelled = false;
  }
}

/** 组合立绘的 transform（锚点在底部中心） */
export function composeTransform({ x = 0, y = 0, scale = 1, flip = false } = {}) {
  return `translate(-50%, 0) translate(${x}px, ${y}px) scale(${scale})${flip ? ' scaleX(-1)' : ''}`;
}

/** 生成震屏关键帧：强度随时间衰减，末端归零 */
export function shakeKeyframes(intensity = 9, axis = 'both', duration = 600) {
  const steps = Math.max(6, Math.min(40, Math.round(duration / 42)));
  const frames = [];
  for (let i = 0; i <= steps; i++) {
    const k = Math.pow(1 - i / steps, 1.5);
    const rx = axis === 'y' ? 0 : (Math.random() * 2 - 1) * intensity * k;
    const ry = axis === 'x' ? 0 : (Math.random() * 2 - 1) * intensity * k;
    const rot = (Math.random() * 2 - 1) * intensity * k * 0.05;
    frames.push({
      transform: `translate(${rx.toFixed(2)}px, ${ry.toFixed(2)}px) rotate(${rot.toFixed(3)}deg)`,
      offset: i / steps,
    });
  }
  frames[frames.length - 1] = { transform: 'translate(0px, 0px) rotate(0deg)', offset: 1 };
  return frames;
}

/** 从字符串生成一个稳定的柔和颜色（用于没有角色卡时的名字配色） */
export function hashColor(str) {
  const s = String(str || '');
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) % 360;
  return `hsl(${hash}, 42%, 40%)`;
}

/** 从字符串生成一组柔和的渐变色（缺素材时给背景占位） */
export function hashGradient(str) {
  const s = String(str || '');
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 37 + s.charCodeAt(i)) % 360;
  const h2 = (hash + 42) % 360;
  return `linear-gradient(150deg, hsl(${hash}, 22%, 74%), hsl(${h2}, 26%, 52%))`;
}

/** 由时间与强度驱动的闪白 / 闪黑 */
export async function flashOverlay(timeline, el, { color = '#ffffff', duration = 220, intensity = 0.92 } = {}) {
  if (!el) return;
  el.style.background = color;
  const half = Math.max(28, duration / 2);
  el.style.opacity = '0';
  el.style.transition = `opacity ${half}ms ease-out`;
  // 强制一次重排，确保起始状态生效
  void el.offsetWidth;
  el.style.opacity = String(intensity);
  await timeline.sleep(half);
  el.style.transition = `opacity ${half}ms ease-in`;
  el.style.opacity = '0';
  await timeline.sleep(half);
}

/** 固定时长的淡入 / 淡出（用 CSS 过渡实现，返回一个可打断的等待） */
export async function transitionStyle(timeline, el, styles, duration) {
  if (!el) return;
  const dur = Math.max(0, Number(duration) || 0);
  if (dur === 0) {
    el.style.transition = 'none';
    Object.assign(el.style, styles);
    return;
  }
  el.style.transition = `all ${dur}ms cubic-bezier(.22,.61,.36,1)`;
  void el.offsetWidth;
  Object.assign(el.style, styles);
  await timeline.sleep(dur);
}
