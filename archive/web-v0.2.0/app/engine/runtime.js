/**
 * 首言 · 叙事运行时
 * ------------------------------------------------------------
 * 按解析出来的指令逐条驱动「舞台」。运行时自己不认识 DOM：
 * 它只调用注入进来的 stage 接口，因此同一份运行时可以
 *   1) 在浏览器里驱动真正的视觉小说舞台（web/app/engine/stage.js）
 *   2) 在 Node 里用假舞台干跑整份脚本做校验（tools/verify.mjs）
 *
 * 这也是接入「导演 LLM」的接缝：@input 拿到玩家的行动后，
 * 交给 onGenerate 回调去生成下一段剧本，再追加进程序接着演。
 */

import { evalCondition, resolveStart, interpolate, parseScript } from './parser.js';

/** 被取消时舞台挂起 Promise 会收到这个哨兵值 */
export const CANCELLED = Symbol('vn-cancelled');

/** 运行时事件类型（供外部做日志 / 接 AI） */
export const RT_EVENT = {
  START: 'start',
  STEP: 'step',
  SAY: 'say',
  NARRATION: 'narration',
  INPUT: 'input',
  CHOICE: 'choice',
  STATE: 'state',
  STATUS: 'status',
  GENERATE: 'generate',
  GENERATED: 'generated',
  END: 'end',
  ABORT: 'abort',
  NOTICE: 'notice',
};

export class VNRuntime {
  /**
   * @param {object} program  parseScript() 的产物
   * @param {object} stage    舞台接口（见文件头说明）
   * @param {object} [options]
   */
  constructor(program, stage, options = {}) {
    this.program = program;
    this.stage = stage;
    this.options = options;

    /** 变量表：@set 与 @input 写入 */
    this.vars = Object.assign({}, options.vars || {});
    /** 演出记录：供「回看」面板与未来的 AI 上下文使用 */
    this.transcript = [];
    /** 运行时产生的提示（缺素材等） */
    this.notices = [];

    this.pc = resolveStart(program);
    this.aborted = false;
    this.finished = false;
    this.endedByInstruction = false;
    this.stepCount = 0;
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};

    /** 玩家输入处理器：async (ins, runtime) => string | {text, jump} | undefined
     *  返回 undefined 表示「我不处理」，会继续走界面上的输入框（重放剧情时就用这个） */
    this.onInput = typeof options.onInput === 'function' ? options.onInput : null;
    /** 续写处理器（导演模型）：async ({ins, answer, runtime}) => {script, narration} | null */
    this.onGenerate = typeof options.onGenerate === 'function' ? options.onGenerate : null;
    this._genCount = 0;
    /** 本次演出里由 AI 生成的段落 */
    this.generated = [];
  }

  /** 发一个事件给外部（宿主 / 日志 / 未来的 AI 层） */
  emit(type, payload) {
    try {
      this.onEvent({ type, payload, runtime: this });
    } catch (err) {
      console.warn('[runtime] onEvent 回调出错：', err);
    }
  }

  notice(message, level = 'info') {
    const entry = { message, level, at: this.pc, line: this.program.instructions[this.pc]?.line };
    this.notices.push(entry);
    this.emit(RT_EVENT.NOTICE, entry);
    if (this.stage && typeof this.stage.notice === 'function') this.stage.notice(message, level);
    return entry;
  }

  /** 当前指令 */
  current() {
    return this.program.instructions[this.pc] || null;
  }

  /** 从指定位置（或当前位置）开始演出，直到结束或被中断 */
  async run(startIndex) {
    let pc = Number.isInteger(startIndex) ? startIndex : this.pc;
    this.aborted = false;
    this.finished = false;
    this.emit(RT_EVENT.START, { pc });

    let guard = 0;

    // 注意：指令总数要在循环里现取 —— 导演生成的段落是追加进来的，
    // 若在循环外固定住总数，生成的内容就永远演不到。
    while (pc >= 0 && pc < this.program.instructions.length) {
      if (this.aborted) break;
      if (++guard > 200000) {
        this.notice('脚本疑似存在死循环（已执行 20 万步后强行停止），请检查 @jump 是否成环', 'error');
        break;
      }
      const ins = this.program.instructions[pc];
      this.pc = pc;
      this.stepCount++;
      this.emit(RT_EVENT.STEP, { instruction: ins, pc });

      const next = await this.execute(ins, pc);
      if (this.aborted) break;
      if (next === null) {
        // 指令内部要求结束（@end）
        this.finished = true;
        break;
      }
      pc = next;
    }

    if (!this.finished && !this.aborted && pc >= this.program.instructions.length) this.finished = true;

    /* 脚本**自然跑完**（没写 @end）时也补一张结束卡片。
       否则画面会停在最后一句上，玩家手里没有任何出口 —— 既没有可点的下一步，
       也没有按钮。放在运行时里而不是各个调用方，这样谁都漏不掉：
       以前这条只在 playerView 里补，裸用 VNRuntime 的地方（测试、以后的复用）就没有。 */
    if (this.finished && !this.aborted && !this.endedByInstruction && this.stage && typeof this.stage.end === 'function') {
      this.endedByInstruction = true; // 标记「已处理过」，避免重复弹
      const s = this.program.stats || {};
      await this.stage.end({ text: '', __stats: `${s.instructions || 0} 条指令 · ${s.dialogues || 0} 句台词` });
    }

    this.emit(this.aborted ? RT_EVENT.ABORT : RT_EVENT.END, { pc: this.pc, finished: this.finished });
    return { finished: this.finished, aborted: this.aborted, pc: this.pc };
  }

  /**
   * 执行一条指令。
   * @returns {number|null} 下一条指令的索引；null 表示结束播放
   */
  async execute(ins, pc) {
    const stage = this.stage;
    const labelIndex = (name) => {
      const idx = this.program.labels.get(name);
      if (idx === undefined) {
        this.notice(`找不到标签「${name}」，演出到此结束`, 'error');
        return null;
      }
      return idx;
    };

    switch (ins.op) {
      /* ---------------------------------------------------------- 画面 */
      case 'cg':
        await stage.cg(ins);
        return pc + 1;

      case 'bg':
        await stage.setBackground(ins.name, ins.effect, ins);
        break;

      case 'show':
        await stage.show(ins.sprite, ins.pos, ins);
        break;

      case 'hide':
        await stage.hide(ins, ins.effect, ins);
        break;

      case 'move':
        await stage.move(ins, ins.pos, ins.effect, ins);
        break;

      case 'clear':
        await stage.clear(ins.effect, ins);
        break;

      case 'focus':
        await stage.focus(ins, ins);
        break;

      /* ---------------------------------------------------------- 特效 */
      case 'shake':
        await stage.shake(ins);
        break;
      case 'flash':
        await stage.flash(ins);
        break;
      case 'blackout':
        await stage.blackout(ins);
        break;
      case 'wait':
        await stage.wait(ins.duration);
        break;
      case 'click':
        await stage.click(ins.hint || '');
        break;
      case 'letterbox':
        await stage.letterbox(ins.on, ins);
        break;

      /* ---------------------------------------------------------- 文本 */
      case 'say': {
        const entry = {
          type: 'say',
          speaker: ins.speaker,
          emotion: ins.emotion || null,
          text: interpolate(ins.text, this.vars),
          line: ins.line,
          pc,
        };
        this.transcript.push(entry);
        this.emit(RT_EVENT.SAY, entry);
        await stage.say(entry);
        break;
      }

      case 'narration': {
        const entry = { type: 'narration', speaker: null, text: interpolate(ins.text, this.vars), line: ins.line, pc };
        this.transcript.push(entry);
        this.emit(RT_EVENT.NARRATION, entry);
        await stage.say(entry);
        break;
      }

      case 'text':
        await stage.setSpeed(ins.speed);
        break;

      case 'textbox':
        await stage.setTextbox(ins.visible);
        break;

      /* 状态栏：一条指令一栏。剧本开头的几条 = 开局的初始状态。 */
      case 'status':
        await stage.setStatusField(ins.label, ins.value);
        this.emit(RT_EVENT.STATUS, { label: ins.label, value: ins.value });
        break;

      /* ---------------------------------------------------------- 流程 */
      case 'label':
      case 'note':
        break;

      case 'jump': {
        const idx = labelIndex(ins.target);
        if (idx === null) return null;
        return idx;
      }

      case 'if': {
        const pass = evalCondition(ins.expr, this.vars);
        this.emit(RT_EVENT.STATE, { vars: { ...this.vars }, condition: ins.expr, pass });
        if (pass) break;
        if (ins.elseTarget !== null && ins.elseTarget !== undefined) return ins.elseTarget + 1;
        if (ins.endTarget !== null && ins.endTarget !== undefined) return ins.endTarget;
        return null;
      }

      case 'else': {
        if (ins.endTarget !== null && ins.endTarget !== undefined) return ins.endTarget;
        return null;
      }

      case 'set': {
        const raw = String(ins.value == null ? '' : ins.value);
        if (/^[+-]\d+(\.\d+)?$/.test(raw.trim())) {
          const cur = Number(this.vars[ins.name]) || 0;
          this.vars[ins.name] = cur + Number(raw.trim());
        } else if (raw !== '' && !Number.isNaN(Number(raw))) {
          this.vars[ins.name] = Number(raw);
        } else if (raw === 'true' || raw === 'false') {
          this.vars[ins.name] = raw === 'true';
        } else {
          this.vars[ins.name] = raw;
        }
        this.emit(RT_EVENT.STATE, { vars: { ...this.vars }, set: ins.name });
        break;
      }

      case 'choice': {
        if (!ins.options.length) {
          this.notice('遇到一个没有任何选项的 @choice，已跳过', 'error');
          break;
        }
        this.emit(RT_EVENT.CHOICE, { prompt: ins.prompt, options: ins.options.map((o) => o.text) });
        const picked = await stage.choose(ins);
        if (picked === CANCELLED || this.aborted) return null;
        const option = ins.options[picked] || ins.options[0];
        if (option.set) {
          this.vars[option.set.name] = option.set.value;
          this.emit(RT_EVENT.STATE, { vars: { ...this.vars }, set: option.set.name });
        }
        this.transcript.push({ type: 'choice', text: option.text, pc, line: ins.line });
        const idx = labelIndex(option.target);
        if (idx === null) return null;
        return idx;
      }

      case 'input': {
        /* 黑幕还盖着的时候不能要玩家输入 —— 那样他什么都看不见。
           写了 @blackout in 忘写 out 是很常见的错（手写和 AI 续写都会犯），
           而症状是「画面一直黑着、点什么都没反应」，很难查。这里兜一层。 */
        if (typeof stage.clearBlackout === 'function' && stage.clearBlackout()) {
          this.notice('画面还黑着（上一段少了 @blackout out），已自动亮回来。', 'warn');
        }
        this.emit(RT_EVENT.INPUT, { prompt: ins.prompt, varName: ins.varName, actor: ins.actor });

        /* 1) 先拿玩家的行动：优先问 onInput（重放时用它跳过输入框） */
        let answer = null;
        let forcedJump = null;
        if (this.onInput) {
          const handled = await this.onInput(ins, this);
          if (handled === CANCELLED || this.aborted) return null;
          if (typeof handled === 'string') answer = handled;
          else if (handled && typeof handled === 'object') {
            answer = String(handled.text ?? '');
            if (handled.jump) forcedJump = handled.jump;
          }
        }
        if (answer === null) {
          const res = await stage.ask(ins, this.transcript);
          if (res === CANCELLED || this.aborted) return null;
          answer = String(res == null ? '' : res);
        }

        this.vars[ins.varName] = answer;
        this.transcript.push({ type: 'input', text: answer, pc, line: ins.line });
        this.emit(RT_EVENT.STATE, { vars: { ...this.vars }, set: ins.varName });

        if (forcedJump) {
          const idx = labelIndex(forcedJump);
          if (idx === null) return null;
          return idx;
        }

        /* 2) 有导演就让它接着写一段，追加到程序尾部然后跳过去 */
        if (this.onGenerate) {
          this.emit(RT_EVENT.GENERATE, { prompt: ins.prompt, answer, varName: ins.varName });
          let gen = null;
          try {
            gen = await this.onGenerate({ ins, answer, runtime: this });
          } catch (err) {
            this.notice('导演接口出错：' + (err && err.message ? err.message : err), 'error');
            gen = null;
          }
          if (this.aborted) return null;
          if (gen && gen.script) {
            const entry = this.appendScript(gen.script, { narration: gen.narration });
            if (entry !== null) {
              this.emit(RT_EVENT.GENERATED, {
                narration: gen.narration || '',
                script: gen.script,
                replayed: !!gen.replayed,
                round: this.generated.length,
              });
              return entry;
            }
          }
        }

        if (ins.fallback) {
          const idx = labelIndex(ins.fallback);
          if (idx === null) return null;
          return idx;
        }
        break;
      }

      case 'end': {
        this.endedByInstruction = true;
        await stage.end(ins);
        return null;
      }

      /* ------------------------------------------------------ 音频（预留） */
      case 'bgm':
        if (typeof stage.bgm === 'function') await stage.bgm(ins.name, ins.fade);
        break;
      case 'se':
        if (typeof stage.se === 'function') await stage.se(ins.name);
        break;

      default:
        this.notice(`运行时还不认识指令「${ins.op}」（第 ${ins.line} 行）`, 'warn');
    }
    return pc + 1;
  }

  /**
   * 把一段新生成的脚本文本追加到程序尾部，返回它的入口索引。
   *
   * 为什么是「追加」而不是「插入」：插入会打乱后面所有指令的索引，
   * 连带 @if/@else 记下的目标位置一起失效；追加则完全不影响已有结构。
   * 段落内部的标签会被改名（加 __gN 后缀），避免与已有标签撞车。
   */
  appendScript(text, { narration = '' } = {}) {
    let sub;
    try {
      sub = parseScript(text);
    } catch (err) {
      this.notice('生成的剧本无法解析：' + err.message, 'error');
      return null;
    }
    const instrs = sub.instructions || [];
    if (!instrs.length) {
      this.notice('生成的剧本里没有任何可演出的内容，已跳过这一段', 'error');
      return null;
    }
    for (const w of sub.warnings.slice(0, 8)) {
      this.notice(`生成段落第 ${w.line} 行：${w.message}`, 'warn');
    }

    const genId = ++this._genCount;
    const suffix = `__g${genId}`;
    for (const ins of instrs) {
      if (ins.op === 'label') ins.name = String(ins.name) + suffix;
      else if (ins.op === 'jump') ins.target = String(ins.target) + suffix;
      else if (ins.op === 'choice') for (const o of ins.options) o.target = String(o.target) + suffix;
      else if (ins.op === 'input' && ins.fallback) ins.fallback = String(ins.fallback) + suffix;
      ins.generated = true;
    }

    const entryName = `__gen${genId}`;
    const base = this.program.instructions.length;
    this.program.instructions.push({ op: 'label', name: entryName, line: 0, source: '（AI 生成段落的入口）', generated: true });

    for (const ins of instrs) {
      // 段落内部 @if/@else 记的是段内相对索引，加上偏移才是全局位置
      if (ins.op === 'if') {
        if (ins.elseTarget !== null && ins.elseTarget !== undefined) ins.elseTarget += base + 1;
        if (ins.endTarget !== null && ins.endTarget !== undefined) ins.endTarget += base + 1;
      } else if (ins.op === 'else' && ins.endTarget !== null && ins.endTarget !== undefined) {
        ins.endTarget += base + 1;
      }
      this.program.instructions.push(ins);
    }

    // 段落里既没有 @input 也没有 @end，就补一个行动节点，免得剧情直接断掉
    if (!instrs.some((i) => i.op === 'input') && !instrs.some((i) => i.op === 'end')) {
      this.program.instructions.push({
        op: 'input',
        prompt: '你打算怎么做？',
        varName: '行动',
        placeholder: '用一两句话写下你此刻的行动……',
        fallback: null,
        line: 0,
        source: '（引擎补的行动节点）',
        generated: true,
      });
    }

    // 重建索引与标签表
    this.program.instructions.forEach((ins, i) => {
      ins.index = i;
    });
    for (const ins of this.program.instructions) {
      if (ins.op === 'label') this.program.labels.set(ins.name, ins.index);
    }
    this.program.stats.instructions = this.program.instructions.length;

    // 段落里指向不存在标签的跳转，就地丢掉（模型偶尔会写错）
    for (const ins of instrs) {
      if (ins.op === 'jump' && !this.program.labels.has(ins.target)) {
        ins.op = 'note';
        ins.text = `（已忽略无效跳转：${ins.target}）`;
      }
    }

    const entryIndex = this.program.labels.get(entryName);
    this.generated.push({ n: genId, narration, script: text, entry: entryIndex });
    return entryIndex;
  }

  /** 打断演出：舞台会立刻释放所有正在等待的交互 */
  abort() {    this.aborted = true;
    this.emit(RT_EVENT.ABORT, { pc: this.pc });
    if (this.stage && typeof this.stage.cancel === 'function') this.stage.cancel();
  }

  /** 当前状态快照（未来做「剧情进度存档」直接序列化这个） */
  snapshot() {
    return {
      pc: this.pc,
      vars: { ...this.vars },
      transcript: this.transcript.slice(),
      stepCount: this.stepCount,
      finished: this.finished,
    };
  }

  /** 从快照恢复 */
  restore(snap) {
    if (!snap) return;
    if (Number.isInteger(snap.pc)) this.pc = snap.pc;
    if (snap.vars) this.vars = { ...snap.vars };
    if (Array.isArray(snap.transcript)) this.transcript = snap.transcript.slice();
    if (Number.isInteger(snap.stepCount)) this.stepCount = snap.stepCount;
    this.finished = !!snap.finished;
    this.aborted = false;
  }
}

export default VNRuntime;
