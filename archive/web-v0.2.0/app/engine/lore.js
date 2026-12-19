/**
 * 首言 · 世界书抓取器
 * ------------------------------------------------------------
 * 世界书是一本设定集：一堆词条，每条有 标题 / 触发词 / 描述。
 * 每次要交给「导演模型」之前，不去翻整本书（token 受不了），而是：
 *
 *   1. 拿当前剧情的上下文（最近的演出记录 + 玩家的行动 + 变量）当扫描文本；
 *   2. 找出触发词在其中出现过的词条 → 命中；
 *   3. 递归：把命中词条的描述拼起来再扫一遍，看能不能牵出更多词条
 *      （「感染者」→ 描述里提到「源石」→ 牵出「源石」→ 再牵出「乌萨斯」）；
 *   4. 按常驻 / 优先级排序，按预算截断；
 *   5. 输出一段可以直接塞进提示词的设定文本。
 *
 * 本文件是纯函数，不依赖 DOM，也不依赖网络 —— 因此可以在 Node 里直接测。
 *
 * 设计上参考了 SillyTavern 的 World Info，并避开两个已知的坑：
 *   · ST 的 match_whole_words 用 \W 判断词边界，对中文会全部匹配失败 —— 这里一律用子串匹配；
 *   · ST 里 constant（常驻）条目若留着触发词，会额外牵出一堆东西 —— 这里常驻条目不参与递归。
 */

/** 世界书默认设置 */
export const DEFAULT_LORE_SETTINGS = {
  scanDepth: 12, // 扫描最近多少条演出记录（0 = 全部）
  recursionEnabled: true,
  recursionDepth: 2, // 递归层数上限
  budget: 4000, // 一次注入的字符预算
  caseSensitive: false,
  /*
   * 深度联想：**忽略词条自己的「不参与递归」**。
   *
   * 种族 / 国家 / 角色卡这类百科式条目默认不参与递归 —— 它们动辄几千字，
   * 里面提到一串相关的名字，放开就会连锁拉进半个世界（实测一句话能牵出 23 条 / 上万字）。
   * 但上下文预算充裕时，这种「冗余的联想」恰恰是好事：
   * 让模型知道整个临光家，能少一些幻觉、多一些自然引出角色的机会。
   * 所以给一个开关，由人按自己的预算决定。
   */
  deepAssociation: false,
};

/** 粗估 token 数：中日韩字符算 1，其它字符约 0.28 */
export function estimateTokens(text) {
  const s = String(text || '');
  let cjk = 0;
  for (const ch of s) {
    const code = ch.codePointAt(0);
    if (
      (code >= 0x3040 && code <= 0x30ff) || // 假名
      (code >= 0x3400 && code <= 0x9fff) || // 汉字
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff00 && code <= 0xffef) // 全角
    ) {
      cjk++;
    }
  }
  const rest = s.length - cjk;
  return Math.ceil(cjk + rest * 0.28);
}

/** 把一条原始词条补齐成规范形状（额外字段——如 kind / color——原样保留） */
export function normalizeEntry(raw = {}, index = 0) {
  const keys = []
    .concat(raw.keys || raw.trigger || raw.触发词 || [])
    .map((k) => String(k == null ? '' : k).trim())
    .filter(Boolean);
  return Object.assign({}, raw, {
    id: raw.id || `e${index + 1}_${Math.random().toString(36).slice(2, 7)}`,
    title: String(raw.title || raw.标题 || '').trim() || `未命名词条 ${index + 1}`,
    keys,
    content: String(raw.content || raw.description || raw.描述 || '').trim(),
    enabled: raw.enabled !== false,
    constant: !!raw.constant, // 常驻：无条件注入
    order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : 100, // 数字小的先注入
    recursive: raw.recursive !== false, // 是否参与递归（false 表示它不会牵出别的词条）
    comment: String(raw.comment || '').trim(),
  });
}

/** 规整一整本世界书 */
export function normalizeLorebook(raw) {
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.entries) ? raw.entries : [];
  return { entries: list.map((e, i) => normalizeEntry(e, i)) };
}

/**
 * 把角色卡转成「可扫描的设定条目」。
 * 角色卡默认用 显示名 / id / 别名 作为触发词 —— 剧情里提到这个人，他的设定才会被注入。
 * 这让角色设定和世界书走同一套抓取，不必每次把所有人全发出去。
 */
export function cardsToEntries(cards = []) {
  /* 名字里带分隔点的，把各段也加成触发词。
     剧本里的说话人只写名不写姓（「恩雅：……」），而卡片名是全名
     「恩雅·希瓦艾什」—— 不加这一步，人明明在场，她的档案却永远翻不出来。
     实测：谢拉格开局跑了 12 轮，只有 1 轮命中了她。
     段至少要两个字，免得单字段落到处误触。 */
  const segments = (s) =>
    String(s == null ? '' : s)
      .split(/[·・‧•∙.．]/)
      .map((x) => x.trim())
      .filter((x) => x.length >= 2);

  return (Array.isArray(cards) ? cards : [])
    .filter((c) => c && (c.data || c.displayName || c.id || c.name))
    .map((card, i) => {
      const data = card.data || {};
      const name = card.displayName || data.name || card.id || card.name;
      /* 单字的名字（年、黑、红、阿……）不作为「普通触发词」：
         它们在中文里到处都能撞上（今年、黑色、红色、阿米娅）。
         这些角色用卡里写好的 `/正则/u` 触发词（负向断言）来命中；
         没有写正则的单字卡，只好靠它自己的别名。 */
      const baseNames = [name, data.id, card.id]
        .map((k) => String(k == null ? '' : k).trim())
        .filter((k) => k.length > 1);
      const keys = []
        .concat(data.keys || data.别名 || data.aliases || [])
        .concat(baseNames)
        .concat(baseNames.flatMap(segments));
      const content = [data.description || '', data.notes || ''].filter(Boolean).join('\n');
      return {
        id: `card:${card.name || card.id || i}`,
        title: String(name || card.name || `角色${i + 1}`),
        keys: [...new Set(keys)],
        content: content || '（这张角色卡还没有写设定）',
        enabled: data.enabled !== false,
        constant: !!data.constant, // 主角这类可以设成常驻
        order: Number.isFinite(Number(data.order)) ? Number(data.order) : 200,
        recursive: data.recursive !== false,
        kind: 'character',
        cardName: card.name || '',
        color: card.color || data.color || '',
      };
    });
}

/** 把若干段文本拼成待扫描的上下文 */
export function buildScanText(parts) {
  return parts
    .filter(Boolean)
    .map((p) => (typeof p === 'string' ? p : String(p)))
    .join('\n');
}

/** 从演出记录里取出要扫描的那一段 */
export function transcriptToText(transcript, scanDepth = DEFAULT_LORE_SETTINGS.scanDepth) {
  const list = Array.isArray(transcript) ? transcript : [];
  const slice = scanDepth > 0 ? list.slice(-scanDepth) : list;
  return slice
    .map((item) => {
      if (!item) return '';
      if (item.type === 'input') return `【玩家的行动】${item.text || ''}`;
      if (item.type === 'choice') return `【玩家的选择】${item.text || ''}`;
      return item.speaker ? `${item.speaker}：${item.text || ''}` : item.text || '';
    })
    .filter(Boolean)
    .join('\n');
}

/**
 * 扫描世界书。
 *
 * @param {{entries:Array}} lorebook
 * @param {string} text 待扫描的上下文
 * @param {object} [settings]
 * @returns {{matches:Array, dropped:Array, trace:Array, stats:object}}
 */
export function scanLorebook(lorebook, text, settings = {}) {
  const cfg = Object.assign({}, DEFAULT_LORE_SETTINGS, settings || {});
  const entries = normalizeLorebook(lorebook).entries;
  const haystackRaw = String(text || '');
  const haystack = cfg.caseSensitive ? haystackRaw : haystackRaw.toLowerCase();

  const matches = [];
  const seen = new Set();
  const trace = [];

  const contains = (hay, key) => {
    const needle = cfg.caseSensitive ? String(key) : String(key).toLowerCase();
    return needle.length > 0 && hay.includes(needle);
  };
  const firstHit = (hay, entry) => entry.keys.find((k) => contains(hay, k)) || null;

  /**
   * 触发词可以是普通子串，也可以是 `/正则/flags`（与 SillyTavern 同样的写法）。
   * 单字名字（年、黑、红……）在中文里到处都能撞上，用负向断言只让「真的在叫这个人」时命中：
   *   `/(?<![今去明那这])年(?![份代纪龄])/u`
   * 正则直接对**原文**测试（不做 caseSensitive=false 的转小写），flags 由写的人负责。
   * 解析失败的（例如 `/` 不配对）当作普通子串处理，不让一条坏触发词拖垮整次抓取。
   */
  const parseKeyRegex = (key) => {
    const m = /^\/([\s\S]+)\/([gimsuy]*)$/.exec(String(key));
    if (!m) return null;
    if (/(^|[^\\])\//.test(m[1])) return null;
    try { return new RegExp(m[1].replace('\\/', '/'), m[2]); } catch { return null; }
  };

  /**
   * 找出所有触发词在文本里的命中位置。
   * 中文子串匹配没有词边界，所以位置信息很要紧 —— 见 pickHits。
   */
  const findHits = (rawHay, pool) => {
    const out = [];
    const hay = cfg.caseSensitive ? rawHay : rawHay.toLowerCase();
    for (const entry of pool) {
      for (const key of entry.keys) {
        const re = parseKeyRegex(key);
        if (re) {
          const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
          let mm;
          while ((mm = g.exec(rawHay)) !== null) {
            out.push({ entry, key, start: mm.index, end: mm.index + mm[0].length, len: mm[0].length });
            if (mm[0].length === 0) g.lastIndex++;
          }
          continue;
        }
        const needle = cfg.caseSensitive ? String(key) : String(key).toLowerCase();
        if (!needle) continue;
        let from = 0;
        for (;;) {
          const at = hay.indexOf(needle, from);
          if (at < 0) break;
          out.push({ entry, key, start: at, end: at + needle.length, len: needle.length });
          from = at + 1;
        }
      }
    }
    return out;
  };

  /**
   * 最长匹配优先：**一段文字里被更长的触发词包住的短触发词，让位。**
   *
   * 中文没有词边界，一条短触发词会把所有含它的长名字全带出来：
   *   「玛恩纳·临光」里含「临光」 → 提玛恩纳会连玛嘉烈一起拉进来（+4837 字）
   *   「龙门」里含「龙」           → 提龙门会拉进龙族那一页
   *
   * 注意分寸：只有**严格被包住**（更短、且落在别人的区间之内）才让位。
   * 两条词条恰好用了同一个触发词、命中同一处文字时，两条都要算 ——
   * 那是「同名不同条」，不是子串误命中。
   */
  const pickHits = (hits) => {
    const taken = [];
    const byEntry = new Map();
    for (const h of hits.slice().sort((a, b) => b.len - a.len || a.start - b.start)) {
      const swallowed = taken.some(
        (t) => h.len < t.len && h.start >= t.start && h.end <= t.end
      );
      if (swallowed) continue;
      taken.push({ start: h.start, end: h.end, len: h.len });
      if (!byEntry.has(h.entry.id)) byEntry.set(h.entry.id, h);
    }
    return byEntry;
  };

  /* ── 1. 常驻词条：无条件注入（且不参与递归，避免牵出一堆东西） ── */
  for (const entry of entries) {
    if (!entry.enabled || !entry.constant) continue;
    seen.add(entry.id);
    matches.push({ entry, level: 0, key: null, via: '常驻', parentTitles: [] });
  }
  if (matches.length) {
    trace.push({
      level: 0,
      label: '常驻词条',
      note: '无条件注入',
      text: '',
      hits: matches.map((m) => m.entry.title),
    });
  }

  /* ── 2. 第一层：直接扫剧情上下文 ── */
  const level0 = [];
  {
    const pool = entries.filter((e) => e.enabled && !seen.has(e.id));
    const picked = pickHits(findHits(haystackRaw, pool));
    for (const entry of pool) {
      const hit = picked.get(entry.id);
      if (!hit) continue;
      seen.add(entry.id);
      const record = { entry, level: 1, key: hit.key, via: `触发词「${hit.key}」出现在剧情里`, parentTitles: [] };
      matches.push(record);
      level0.push(record);
    }
  }
  if (level0.length || haystack.trim()) {
    trace.push({
      level: 1,
      label: '扫描剧情上下文',
      note: `${haystackRaw.length} 字`,
      text: haystackRaw,
      hits: level0.map((m) => m.entry.title),
    });
  }

  /* ── 3. 递归：拿上一层命中词条的内容继续扫 ── */
  /* 谁可以被继续展开：常驻条目不参与（它永远都在）；其余看它自己的开关，
     除非开了「深度联想」——那时一律展开，宁可多给一些。 */
  const canExpand = (entry) => !entry.constant && (cfg.deepAssociation ? true : entry.recursive);
  let frontier = cfg.recursionEnabled ? level0.filter((m) => canExpand(m.entry)) : [];
  let depth = 1;
  while (frontier.length && depth < Math.max(1, cfg.recursionDepth)) {
    depth++;
    /*
     * 递归扫的是**描述**，不含标题 —— 与界面上写的规则一致。
     * 把标题也塞进来会凭空多出一类误命中：
     *   词条「龙门」的标题里含「龙」→ 递归牵出龙族那一页（明明只是提了个地名）。
     */
    const scanText = buildScanText(frontier.map((m) => String(m.entry.content || '')));
    const hay = cfg.caseSensitive ? scanText : scanText.toLowerCase();
    const next = [];
    /* 只允许「上一层的词条」被继续展开：目标条目本身没有被禁止递归 */
    const pool = entries.filter((e) => e.enabled && !seen.has(e.id) && !e.constant);
    const picked = pickHits(findHits(scanText, pool));
    for (const entry of pool) {
      const hit = picked.get(entry.id);
      if (!hit) continue;
      seen.add(entry.id);
      const record = {
        entry,
        level: depth,
        key: hit.key,
        via: `由上一层词条引出（触发词「${hit.key}」）`,
        parentTitles: frontier.map((m) => m.entry.title),
      };
      matches.push(record);
      next.push(record);
    }
    trace.push({
      level: depth,
      label: `递归第 ${depth - 1} 层`,
      note: `扫描 ${frontier.length} 条词条的描述`,
      text: scanText,
      hits: next.map((m) => m.entry.title),
    });
    frontier = next.filter((m) => canExpand(m.entry));
  }

  /* ── 4. 排序：常驻优先 → 优先级 → 命中层级 ── */
  matches.sort((a, b) => {
    if (a.entry.constant !== b.entry.constant) return a.entry.constant ? -1 : 1;
    if (a.entry.order !== b.entry.order) return a.entry.order - b.entry.order;
    return a.level - b.level;
  });

  /* ── 5. 预算截断 ── */
  const budget = Number.isFinite(Number(cfg.budget)) && Number(cfg.budget) > 0 ? Number(cfg.budget) : Infinity;
  const kept = [];
  const dropped = [];
  let used = 0;
  for (const m of matches) {
    const cost = m.entry.title.length + m.entry.content.length + 8;
    if (used + cost > budget) {
      dropped.push({ entry: m.entry, reason: `超出预算（${budget} 字）` });
      continue;
    }
    used += cost;
    kept.push(m);
  }

  return {
    matches: kept,
    dropped,
    trace,
    stats: {
      entriesTotal: entries.length,
      matched: kept.length,
      matchedBeforeBudget: matches.length,
      levels: depth,
      chars: used,
      tokens: estimateTokens(kept.map((m) => `${m.entry.title}\n${m.entry.content}`).join('\n')),
      scannedChars: haystackRaw.length,
      budget,
    },
  };
}

/** 只拼词条块（不含标题）—— 标题由提示词的上下文模板负责 */
export function formatEntriesBody(matches, filter) {
  const list = (matches || []).filter(filter || (() => true));
  return list.map((m) => `▌${m.entry.title}\n${m.entry.content}`).join('\n\n');
}

/** 把抓取结果拼成一段带标题的设定文本（面板展示、旧接口用） */
export function formatLoreForPrompt(result, worldName = '') {
  const body = formatEntriesBody((result && result.matches) || [], (m) => m.entry.kind !== 'character');
  if (!body) return '';
  return `【世界设定${worldName ? ` · ${worldName}` : ''}】\n以下条目由当前剧情自动抓取，请把它们当作既定事实。\n\n${body}`;
}

/** 只取抓到的角色，拼成「本次可用角色」（带标题，面板展示用） */
export function formatCastForPrompt(result) {
  const body = formatEntriesBody((result && result.matches) || [], (m) => m.entry.kind === 'character');
  if (!body) return '';
  return `【本次可用角色】\n只有出现在这里的角色可以说话或行动；他们的设定是硬设定。\n\n${body}`;
}

/**
 * 打包一份「导演上下文」—— 这就是交给 LLM 的东西。
 *
 * 世界书词条与角色卡走**同一套抓取**：剧情里提到谁、提到什么概念，
 * 才把谁和什么注入进去，不必每次把所有人全发出去。
 *
 * @param {Array} cards 本世界允许使用的角色卡（已按世界清单过滤）
 */
export function buildDirectorContext({
  world = null,
  lorebook = null,
  cards = [],
  program = null,
  transcript = [],
  vars = {},
  playerAction = '',
  extraText = '',
} = {}) {
  const settings = Object.assign({}, DEFAULT_LORE_SETTINGS, (world && world.settings) || {});
  const contextText = buildScanText([
    extraText,
    transcriptToText(transcript, settings.scanDepth),
    playerAction ? `【玩家刚刚的行动】${playerAction}` : '',
    vars && Object.keys(vars).length ? `【已知变量】${JSON.stringify(vars)}` : '',
  ]);

  // 世界书词条 + 角色卡 → 同一个池子，同一次扫描
  const cardEntries = cardsToEntries(cards);
  const pool = { entries: [...normalizeLorebook(lorebook).entries, ...cardEntries] };
  const scan = scanLorebook(pool, contextText, settings);

  const loreMatches = scan.matches.filter((m) => m.entry.kind !== 'character');
  const castMatches = scan.matches.filter((m) => m.entry.kind === 'character');
  const loreScan = Object.assign({}, scan, { matches: loreMatches });
  const castScan = Object.assign({}, scan, { matches: castMatches });

  const resources = (world && world.resources) || { mode: 'all' };
  const sprites = resources.mode === 'list' ? resources.sprites || [] : null;
  const backgrounds = resources.mode === 'list' ? resources.backgrounds || [] : null;

  return {
    world: world ? { id: world.id, name: world.name, description: world.description } : null,
    settings,
    contextText,
    scan,
    loreMatches,
    castMatches,
    loreText: formatLoreForPrompt(loreScan, world ? world.name : ''),
    castText: formatCastForPrompt(castScan),
    // 只有词条块、没有标题 —— 上下文模板会自己加标题
    loreBody: formatEntriesBody(loreMatches),
    castBody: formatEntriesBody(castMatches),
    loreScan,
    castScan,
    cards: cardEntries,
    allowed: {
      sprites, // null = 全库可用
      backgrounds,
      characters: (world && world.characters && world.characters.mode === 'list' ? world.characters.cards : null) || null,
    },
    script: program
      ? {
          title: program.meta.title || '',
          description: program.meta.description || '',
          start: program.meta.start || '',
          world: program.meta.world || '',
        }
      : null,
  };
}

export default scanLorebook;
