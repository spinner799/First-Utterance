/**
 * 状态栏 —— 世界绑定的「剧本之外的第二块数据」。
 *
 * 设计：
 *   世界（world.json）里存一份栏目表 → 注入提示词的上下文模板 → 模型每轮在
 *   <状态栏>…</状态栏> 里输出完整状态 → 解析成 [{label, value}] → 右上角折叠面板。
 *
 * 这里全是纯函数，没有 DOM、没有网络，可以直接 node 里测。
 */

/** 世界没绑定状态栏时的空模型 */
export function emptyStatusBar() {
  return { enabled: false, title: '状态', fields: [] };
}

/** 把世界 JSON 里读出来的东西洗成干净模型 */
export function normalizeStatusBar(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const list = Array.isArray(src.fields) ? src.fields : [];
  const fields = list
    .map((f) => {
      if (typeof f === 'string') return { label: f.trim(), prompt: '' };
      if (!f || typeof f !== 'object') return null;
      return {
        label: String(f.label || f.key || f.name || '').trim(),
        prompt: String(f.prompt || f.desc || f.instruction || f.value || '').trim(),
        /* 保留用户可能自己加的字段，别吃掉 */
        ...Object.fromEntries(
          Object.entries(f).filter(([k]) => !['label', 'key', 'name', 'prompt', 'desc', 'instruction', 'value'].includes(k)),
        ),
      };
    })
    .filter((f) => f && f.label);

  const enabled = src.enabled === undefined ? fields.length > 0 : !!src.enabled;
  return { enabled, title: String(src.title || '状态').trim() || '状态', fields };
}

/** 这个世界是否需要模型输出状态栏 */
export function statusBarActive(world) {
  const sb = normalizeStatusBar(world && world.statusBar);
  return sb.enabled && sb.fields.length > 0;
}

/**
 * 渲染成提示词里的文本块（塞进 {{statusBar}}）。
 * 只列栏目名与「这一栏要写什么」，篇幅很短，不值得省。
 */
export function formatStatusBarSpec(world) {
  const sb = normalizeStatusBar(world && world.statusBar);
  if (!sb.enabled || !sb.fields.length) return '';
  const lines = sb.fields.map((f, i) => `${i + 1}. ${f.label}${f.prompt ? `：${f.prompt}` : ''}`);
  return lines.join('\n');
}

/** 把界面上的一行渲染成面板用的小对象 */
export function statusRow(label, value) {
  return { label: String(label), value: String(value == null ? '' : value) };
}

/* ------------------------------------------------------------------ *
 *  解析模型回复里的 <状态栏>
 * ------------------------------------------------------------------ */

const STATUS_TAG = /<\s*(状态栏|状态|面板|status|statusbar)\s*>([\s\S]*?)<\s*\/\s*\1\s*>/i;

/** 从回复里抠出状态栏那一段的原始文本（抠不到返回空串） */
export function extractStatusBlock(text) {
  const m = STATUS_TAG.exec(String(text || ''));
  return m ? m[2].trim() : '';
}

/** 把状态栏整段摘出去：{ status, rest }。rest 才是「小说 + 剧本」 */
export function splitStatusBlock(text) {
  const src = String(text == null ? '' : text);
  const m = STATUS_TAG.exec(src);
  if (!m) return { status: '', rest: src };
  return {
    status: m[2].trim(),
    rest: `${src.slice(0, m.index)}\n${src.slice(m.index + m[0].length)}`,
  };
}

/*  一行可能是：
 *    "姓名：张三"        "姓名: 张三"       "**姓名**：张三"
 *    "- 姓名：张三"      "1. 姓名：张三"    "· 姓名｜张三"
 *  值是空的行也算一栏（玩家就该看到空着的那一栏）。
 */
const FIELD_LINE = /^\s*(?:[-*·•]|\d+[.、)]|\(\d+\))?\s*\**\s*([^：:｜|]{1,24}?)\s*\**\s*[：:｜|]\s*([\s\S]*)$/;

/** 去掉值里残留的 markdown 强调与首尾空白 */
function cleanValue(v) {
  return String(v == null ? '' : v)
    .replace(/\*\*/g, '')
    .replace(/^\s+|\s+$/g, '')
    .trim();
}

/**
 * 把 <状态栏> 那段文本解析成 [{label, value}]。
 *
 * 多行值会挂到上一栏上（模型偶尔会把「当前位置」写成两行）。
 * 传 expected（世界栏目名数组）时，用栏目名来判断换行 —— 这样更准。
 */
export function parseStatusBlock(text, expected = []) {
  const body = extractStatusBlock(text) || String(text || '').trim();
  if (!body) return { rows: [], raw: '', missing: [], unknown: [] };

  const known = expected.map((l) => String(l).trim()).filter(Boolean);
  const knownSet = new Set(known);
  const sameLabel = (a, b) => {
    const x = String(a).trim();
    const y = String(b).trim();
    if (x === y) return true;
    /* 允许「身体状态（源石病）」这类带括号补充的写法对上「身体状态」 */
    return x.startsWith(y) || y.startsWith(x);
  };

  const rows = [];
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line.trim()) continue;

    const m = FIELD_LINE.exec(line);
    /* 有冒号，而且冒号左边的标签确实是个栏目名 —— 才算新的一栏 */
    const labelLooksKnown = m && (!known.length || known.some((k) => sameLabel(m[1], k)));
    /* 栏目表以外的短标签（模型自己加的「心情」之类）也当新的一栏，
       否则会被误判成上一栏的续行，粘成一坨 */
    const labelLooksNew = m && !known.length
      ? true
      : m && /^[\u4e00-\u9fffA-Za-z0-9_\s·（）()]{2,10}$/.test(m[1]) && !/[、，。,；;]/.test(m[1]);
    if (m && (labelLooksKnown || labelLooksNew)) {
      rows.push(statusRow(m[1], cleanValue(m[2])));
      continue;
    }
    if (!rows.length) {
      /* 第一行就没冒号：整段当成一栏「状态」 */
      rows.push(statusRow(known[0] || '状态', cleanValue(line)));
      continue;
    }
    /* 挂到上一栏（多行值） */
    const last = rows[rows.length - 1];
    last.value = (last.value ? `${last.value}\n` : '') + cleanValue(line);
  }

  /* 按世界的栏目顺序重排，并把世界列了、模型没写的栏目补成空行 */
  let ordered = rows;
  const missing = [];
  const unknown = [];
  if (known.length) {
    const taken = new Array(rows.length).fill(false);
    ordered = [];
    for (const k of known) {
      let idx = -1;
      for (let i = 0; i < rows.length; i++) {
        if (!taken[i] && sameLabel(rows[i].label, k)) { idx = i; break; }
      }
      if (idx >= 0) {
        taken[idx] = true;
        ordered.push(statusRow(k, rows[idx].value));
      } else {
        ordered.push(statusRow(k, ''));
        missing.push(k);
      }
    }
    /* 模型自己加的栏目挂在后面，不要丢 */
    rows.forEach((r, i) => { if (!taken[i]) unknown.push(r); });
    ordered = ordered.concat(unknown);
  }

  return { rows: ordered, raw: body, missing, unknown };
}

/** 一行文本（存档、请求历史里用这个存，最省） */
export function statusToText(rows) {
  if (!rows || !rows.length) return '';
  return rows.map((r) => `${r.label}：${r.value}`).join('\n');
}

/** 面板上「这一栏有没有内容」 */
export function statusIsEmpty(rows) {
  return !rows || !rows.some((r) => String(r.value || '').trim());
}

/**
 * 造一个示例世界用的默认栏目（新建世界时给个骨架，用户随便改）
 */
export function sampleStatusFields() {
  return [
    { label: '时间', prompt: '某年某月某日 + 24 小时制的 XX:XX，必须比上一轮晚' },
    { label: '当前位置', prompt: '大地点 → 小地点；具体到某个房间或门前' },
    { label: '身体状态', prompt: '伤势、疾病、疲劳，没有就写「正常」' },
    { label: '随身物品', prompt: '身上带着的东西与数量' },
  ];
}

/* ------------------------------------------------------------------ *
 *  剧本里的初始状态栏
 *  ---------------------------------------------------------------
 *  开局不能是一片空白 —— 状态栏应该在开演第一秒就出现。
 *  所以剧本里可以直接写：
 *
 *      @status 时间：艾尔德兰历 312 年 4 月 8 日 07:30
 *      @status 当前位置：王都·蔷薇街 · 自家宅邸 一楼餐室
 *
 *  第一组**连续**的 @status 行就是「初始状态栏」，编辑器里的那个面板改的就是它们。
 *  写在剧情中段的 @status 是「中途改一格」，不会被编辑器动。
 * ------------------------------------------------------------------ */

const STATUS_LINE = /^\s*@(?:status|状态栏|状态|panel|面板)\s+([^:：]{1,24}?)\s*[:：]\s*([\s\S]*)$/;

/** 这是不是一行 @status */
export function isStatusLine(line) {
  return STATUS_LINE.test(String(line == null ? '' : line));
}

/**
 * 读剧本里的初始状态栏。
 * @returns {{fields:Array<{label:string,value:string}>, start:number, end:number}}
 *          start/end 是它在行数组里的位置（-1 = 没有）；end 含紧随其后的一个空行。
 */
export function readInitialStatus(content) {
  const lines = String(content == null ? '' : content).split(/\r?\n/);
  const fields = [];
  let start = -1;
  let end = -1;

  for (let i = 0; i < lines.length; i++) {
    const m = STATUS_LINE.exec(lines[i]);
    if (m) {
      if (start < 0) start = i;
      end = i;
      fields.push({ label: m[1].trim(), value: m[2].trim() });
      continue;
    }
    if (start >= 0) {
      /* 组内允许空行与注释，遇到别的指令就收工 */
      if (lines[i].trim() === '' || /^\s*#/.test(lines[i])) continue;
      break;
    }
  }

  /* 把紧跟其后的一个空行也算进这一段 —— 这样「原样替换」是稳定的，
     改十次也不会一次多一个空行、一次少一个空行 */
  if (end >= 0 && end + 1 < lines.length && lines[end + 1].trim() === '') end += 1;

  return { fields, start, end };
}

/**
 * 把初始状态栏写回剧本。
 * 已经有那一组 @status → 原位替换；没有 → 插在开头 @meta 之后（都没有就放最前面）。
 * 传空数组 = 把整块删掉。
 */
export function writeInitialStatus(content, fields) {
  const src = String(content == null ? '' : content);
  const list = (Array.isArray(fields) ? fields : []).filter((f) => f && String(f.label || '').trim());
  const lines = src.split(/\r?\n/);
  const run = readInitialStatus(src);

  if (!list.length) {
    if (run.start < 0) return src;
    lines.splice(run.start, run.end - run.start + 1);
    return lines.join('\n');
  }

  const block = list.map((f) => `@status ${String(f.label).trim()}：${String(f.value == null ? '' : f.value).trim()}`);
  block.push(''); // 末尾留一个空行，和后面的正文隔开

  if (run.start >= 0) {
    lines.splice(run.start, run.end - run.start + 1, ...block);
    return lines.join('\n');
  }

  let at = 0;
  while (at < lines.length && (lines[at].trim() === '' || /^\s*#/.test(lines[at]))) at++;
  while (at < lines.length && /^\s*@(?:meta|元信息|title|标题|author|作者|desc|简介|描述|version|版本|tags)\b/i.test(lines[at])) at++;
  lines.splice(at, 0, ...block);
  return lines.join('\n');
}

/** 把初始状态栏合并成面板要的行（世界栏目顺序优先，剧本自己加的排后面） */
export function mergeInitialStatus(labels, existing) {
  const list = (Array.isArray(labels) ? labels : []).map((l) => String(l).trim()).filter(Boolean);
  const got = Array.isArray(existing) ? existing : [];
  const same = (a, b) => a === b || a.startsWith(b) || b.startsWith(a);
  const taken = new Array(got.length).fill(false);

  const rows = list.map((label) => {
    let idx = -1;
    for (let i = 0; i < got.length; i++) {
      if (!taken[i] && same(String(got[i].label), label)) { idx = i; break; }
    }
    if (idx >= 0) { taken[idx] = true; return { label, value: got[idx].value }; }
    return { label, value: '' };
  });

  got.forEach((f, i) => { if (!taken[i]) rows.push({ label: f.label, value: f.value }); });
  return rows;
}
