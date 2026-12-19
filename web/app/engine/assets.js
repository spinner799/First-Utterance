/**
 * 素材的关键词触发。
 *
 * 素材库上千张，把全部名字塞进提示词有两个坏处：它占掉系统提示词的一大半
 * （泰拉大地那 1026 张 = 14,808 字），而且模型面对一长串扁平的名字，
 * 只会挑「名字里带着当前国家」的那几张 —— 哪怕画面根本不对
 * （剧情在街上，它却抓一张竞技场内部的图）。
 *
 * 这里跟世界书用同一套思路：**拿当前场景的文本去匹配，只把命中的那些列给模型。**
 * 每张图的关键词默认从文件名拆出来（地区 + 场景元素），不用手工维护。
 *
 * 打分用 IDF：命中越稀有的词分越高。
 * 「夜晚」在 127 张图里有，命中它几乎说明不了什么；
 * 「竞技场」只有 3 张有，命中就很有意义。
 */

/** 名字里可能是「地区前缀」的片段：出现得够多的首段就算。
 *  阈值跟着清单规模走 —— 12 张的小清单按 10 次算就一个地区都认不出来。 */
const REGION_MIN_COUNT = 10;
const regionThreshold = (n) => Math.max(2, Math.min(REGION_MIN_COUNT, Math.round(n / 100)));

/** 场景词 → 它在正文里可能写成的别的样子。用来做同义展开。 */
const SCENE_ALIAS = {
  夜晚: ['夜', '入夜', '深夜', '夜色', '天黑', '晚上', '夜里', '夜幕'],
  白天: ['白天', '日间', '大白天', '正午', '上午', '下午', '天亮', '天亮了', '日出'],
  黄昏: ['黄昏', '傍晚', '日落', '夕照', '暮色'],
  清晨: ['清晨', '早上', '早晨', '破晓', '天刚亮'],
  晨雾: ['雾', '雾气', '薄雾', '霾', '雾蒙蒙'],
  雨夜: ['下雨', '下过雨', '下着雨', '雨中', '雨里', '雨后', '雨幕', '雨点', '雨水', '雨声'],
  街道: ['街上', '街头', '街面', '街巷', '巷子', '巷口', '马路', '人行道', '街道'],
  街巷: ['街巷', '巷子', '巷口', '小巷', '街上', '街面', '街头'],
  广场: ['广场', '空地', '空场'],
  室内: ['屋', '房里', '室内', '屋里', '房间'],
  大厅: ['大厅', '正厅', '堂'],
  走廊: ['走廊', '过道', '通道', '楼道', '廊'],
  废墟: ['废墟', '残骸', '断壁', '瓦砾'],
  竞技场: ['竞技场', '大竞技场', '看台', '赛场'],
  酒吧: ['酒吧', '酒馆', '酒摊', '吧台'],
  餐厅: ['餐厅', '饭馆', '饭店', '食堂', '小摊', '摊子'],
  仓库: ['仓库', '库房', '货仓'],
  工厂: ['工厂', '厂房', '车间', '工业区'],
  港口: ['港口', '码头', '集装箱', '泊位'],
  车站: ['车站', '站台', '火车站'],
  森林: ['森林', '树林', '林子'],
  荒野: ['荒野', '荒地', '旷野', '野地', '荒漠'],
  雪原: ['雪原', '雪地', '冰原', '积雪', '雪'],
  沙漠: ['沙漠', '沙丘', '荒漠'],
  洞穴: ['洞穴', '洞窟', '山洞'],
  教堂: ['教堂', '礼拜堂', '大教堂'],
  庭院: ['庭院', '院子', '花园'],
  贫民区: ['贫民区', '贫民窟', '棚户'],
  天台: ['天台', '屋顶', '楼顶'],
};

/** 去掉「 (23_G08)」这类后缀与扩展名 */
export function stripAssetName(name) {
  return String(name || '')
    .replace(/\.[^.\\/]+$/, '')
    .replace(/\s*[（(][^）)]*[）)]\s*$/, '')
    .trim();
}

/** 按 · / ・ 切段 */
function segmentsOf(name) {  return stripAssetName(name)
    .split(/[·・]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * 从整份清单里推断哪些首段算「地区」。
 * 不硬编码国家表 —— 换个世界（比如校园题材）它会自己认出「教学楼」「操场」。
 */
export function deriveRegions(files) {
  const first = new Map();
  for (const f of files) {
    const segs = segmentsOf(f);
    if (!segs.length) continue;
    first.set(segs[0], (first.get(segs[0]) || 0) + 1);
  }
  const regions = [...first.entries()].filter(([, n]) => n >= regionThreshold(files.length)).map(([s]) => s);
  /* 长名优先，这样「黑钢国际」不会被「黑钢」抢先匹到 */
  return regions.sort((a, b) => b.length - a.length);
}

/** 一张图的触发词 */
export function assetKeys(name, regions = []) {
  const keys = new Set();
  for (const seg of segmentsOf(name)) {
    keys.add(seg);
    for (const r of regions) {
      if (seg.startsWith(r) && seg.length > r.length) {
        keys.add(r);
        keys.add(seg.slice(r.length));
        break;
      }
    }
  }
  return [...keys];
}

/** 词 → 它在正文里的全部写法 */
function formsOf(key) {
  const alias = SCENE_ALIAS[key];
  const forms = alias ? [key, ...alias] : [key];
  /* 单字写法一律不用：太容易误伤。
     「室内」的别名里有「屋」，正文写「看了一眼屋『顶』的方向」就会命中。
     两字起才稳（夜里 / 街面 / 下雨）。 */
  return forms.filter((f) => f.length >= 2);
}

/**
 * 按当前场景文本挑出相关素材。
 *
 * @param {string[]} files 候选文件名
 * @param {string}   scanText 与抓取世界书用的同一段文本
 * @param {object}   opts  { cap, minHits, keep }
 * @returns {{ picked: string[], scored: object[], regions: string[], total: number, fellBack: boolean }}
 */
export function pickAssetsByKeywords(files, scanText, opts = {}) {
  const list = (files || []).filter(Boolean);
  const cap = Number(opts.cap) > 0 ? Number(opts.cap) : 30;
  const minHits = Number(opts.minHits) > 0 ? Number(opts.minHits) : 5;
  const text = String(scanText || '');

  if (!list.length) return { picked: [], scored: [], regions: [], total: 0, fellBack: false };

  const regions = deriveRegions(list);
  /* 触发词分两档：
       named  —— 从名字拆出来的，**硬证据**；
       soft   —— 从视觉标签推出来的，是**软证据，只算一半分**。
     只按名字匹的话，一段写「猎道、山根、夜雪」的正文在全库里一张都匹不到
     （没有哪张图的名字含「猎道」），模型只好自己编一个名字 —— 玩家看到一块空白。
     补上标签之后，「猎道」能匹到所有标着「小路」的图，也就是真正像的那些。
     但标签很宽（「商业」会把酒吧、餐厅、街边摊全拉进来），所以不能和名字等权 ——
     不然「酒吧」这场戏里，名字就叫「酒吧·夜晚」的那张会被「餐厅厨房」压过去。
     标签词只取两字以上，单字太吵。 */
  const labelKeysOf = (name) => {
    const out = new Set();
    for (const label of visualLabels(name)) {
      for (const w of VISUAL_LEXICON[label] || []) if (w.length >= 2) out.add(w);
    }
    return out;
  };
  const LABEL_WEIGHT = 0.5;
  const keymap = new Map();
  const softMap = new Map();
  for (const f of list) {
    const named = new Set(assetKeys(f, regions));
    const soft = labelKeysOf(f);
    for (const k of named) soft.delete(k); // 名字里已经有的，不再当软证据重复计分
    keymap.set(f, [...named]);
    softMap.set(f, [...soft]);
  }

  const freq = new Map();
  for (const keys of keymap.values()) for (const k of keys) freq.set(k, (freq.get(k) || 0) + 1);
  for (const keys of softMap.values()) for (const k of keys) if (!freq.has(k)) freq.set(k, 1);

  const scored = [];
  if (text) {
    for (const [name, keys] of keymap) {
      const hit = [];
      for (const k of keys) {
        /* 单字键太泛（「夜」），不参与打分；它只帮别的键兜底 */
        if (k.length < 2) continue;
        const forms = formsOf(k).filter((f) => text.includes(f));
        if (!forms.length) continue;
        hit.push({ key: k, via: forms.sort((a, b) => b.length - a.length)[0], idf: Math.log(list.length / (freq.get(k) || 1)), soft: false });
      }
      /* 视觉标签的命中算半分（见上面的 LABEL_WEIGHT） */
      for (const k of softMap.get(name) || []) {
        const forms = formsOf(k).filter((f) => text.includes(f));
        if (!forms.length) continue;
        hit.push({ key: k, via: forms.sort((a, b) => b.length - a.length)[0], idf: Math.log(list.length / (freq.get(k) || 1)) * LABEL_WEIGHT, soft: true });
      }
      if (!hit.length) continue;
      scored.push({ name, hit, score: hit.reduce((n, h) => n + h.idf, 0) });
    }
    scored.sort((a, b) => b.score - a.score);

    /* 相对门槛：默认只保留得分达到榜首 30% 的，把尾巴上那些只命中
       「街道」这种到处都有的词的图剪掉（比如深海街道之于卡西米尔的夜街）。
       传 floor: 0 可以关掉 —— 调用方想让模型看到**所有命中的**就关掉它，
       反正列表是按相关度排的，不像的都在后面。 */
    const floorRatio = opts.floor === undefined ? 0.3 : Number(opts.floor);
    if (scored.length && floorRatio > 0) {
      const floor = scored[0].score * floorRatio;
      const keep = scored.filter((s) => s.score >= floor);
      scored.length = 0;
      scored.push(...keep);
    }
  }

  /* 命中太少，通常不是「关键词失灵」，而是**这个场景本来就只需要那几张**
     （酒吧戏只需要两张酒吧图）。这时候退回完整清单反而是错的：
     模型会在上千个名字里重新瞎挑。所以只保留命中的，加上此刻正挂着的背景
     —— 让它有「不换背景」这个选项就够了。
     真正一张都没命中（纯心理描写、抽象转场）才退回完整清单。

     ⚠️ 这里原来有个错误假设：「只给它当前这一张就够了」——
     那**只在场景没动时成立**。实测：角色从十七层走到十二层、再走进一间
     空办公室，四轮 @bg 全是同一张，因为有一轮它手上只有一张牌。

     但补法**不能按「名字第一段即地区」去硬凑**：那假定了素材名必须以地区
     开头。玩家自己导入的素材未必守这个规矩，世界卡也不一定分地区。
     通用的解在**抓取文本**那一侧 —— playerView 把状态栏也并进了关键词
     文本，而状态栏的「当前位置」往往写着「哥伦比亚 · 特里蒙 · 九区 · 停用园区」，
     地区与场景词都在那一句里，匹配自然就落在同一地区。
     所以这里保持原样：不做任何与地区有关的补白。 */
  const sparse = scored.length < minHits;
  const fellBack = scored.length === 0 && !(opts.keep || []).some((k) => k && list.includes(k));
  const picked = fellBack ? list.slice() : scored.slice(0, cap).map((s) => s.name);

  /* keep 里的（比如此刻正挂着的背景）永远保留在最前面 */
  if (!fellBack && Array.isArray(opts.keep)) {
    for (const k of opts.keep) {
      if (k && list.includes(k) && !picked.includes(k)) picked.unshift(k);
    }
  }

  return { picked, scored, regions, total: list.length, fellBack, sparse };
}

/* ------------------------------------------------------------ 视觉标签 */

/**
 * 视觉标签：这张图**看起来像什么**。
 *
 * 起因：素材名只说了「这是哪儿的」，没说「画面是什么样」。
 * 真实踩过 —— 模型需要一条夜色下的山间窄道，库里明明有
 * 「谢拉格·雪山步道·雾雪」「谢拉格·雪山小径·雪后」，
 * 它却在那三十个名字里没看出哪张像，于是自己编了一个不存在的名字，
 * 玩家看到的是一块空白色块。
 *
 * 标签从名字里的**画面词**归一化而来（雪山 / 小路 / 室外 / 夜晚 / 昏暗……），
 * 与地区无关：卡西米尔的「石砌街道」和维多利亚的「石砌街道」，
 * 标签都是「街道·石砌·室外」，模型照着画面挑就行。
 *
 * 表格是「标签 → 名字里可能出现的词」，一个词可以命中多个标签。
 */
export const VISUAL_LEXICON = {
  /* 场景类型 */
  室内: ['室内', '内部', '屋内', '舱内', '客厅', '卧室', '客房', '书房', '厨房', '办公室', '议事厅', '大厅', '走廊', '通道', '过道', '厅堂', '客房'],
  室外: ['室外', '阳台', '天台', '屋顶', '甲板', '旷野', '荒野', '荒原', '原野', '户外'],
  街道: ['街道', '街', '马路', '大道', '街景', '巷'],
  小路: ['小径', '步道', '石径', '小路', '山道', '猎道', '山径', '路径'],
  广场: ['广场', '空场', '集市'],
  村落: ['村落', '村庄', '山村', '小镇', '市镇', '农舍', '聚落', '营地', '牧场'],
  城市: ['都市', '城市', '高楼', '楼群', '商业街', '街区'],
  废墟: ['废墟', '遗迹', '残骸', '破败', '荒废', '断壁'],
  洞穴: ['洞穴', '洞窟', '冰洞', '石窟', '坑道', '矿场', '矿区', '地下'],
  森林: ['森林', '树林', '林地', '林子', '丛林', '竹林', '寒林', '林间'],
  山地: ['雪山', '山', '高原', '崖', '峰', '坡', '峡谷', '山谷'],
  水域: ['湖', '河', '海', '水面', '海岸', '沙滩', '港', '码头'],
  雪境: ['雪', '冰', '霜', '冻'],
  荒漠: ['沙漠', '沙丘', '荒漠', '沙地', '戈壁'],
  /* 建筑与风格 */
  石砌: ['石砌', '石造', '石质', '石板', '石阶', '石墙'],
  木构: ['木屋', '木构', '木质', '木板', '木制'],
  工业: ['金属', '钢铁', '机械', '工业', '厂房', '车间', '仓库', '列车', '铁道', '轨道'],
  现代: ['玻璃', '穹顶', '现代', '全息', '未来', '霓虹', '广告牌'],
  宗教: ['教堂', '礼拜堂', '圣', '祭坛', '神居', '修士', '修道'],
  中式: ['中式', '江南', '雕花', '庭院', '茶馆', '牌楼'],
  和式: ['日式', '和室', '榻榻米', '神社', '鸟居'],
  殿堂: ['殿堂', '殿', '宫殿', '王座', '议事'],
  军事: ['军营', '兵营', '军械', '要塞', '指挥室', '战舰', '舰', '哨'],
  医疗: ['医院', '诊所', '病房', '疗养'],
  学校: ['学堂', '学校', '教室', '学院'],
  商业: ['酒吧', '餐厅', '酒馆', '店铺', '摊', '市场', '商'],
  竞技: ['竞技场', '赛场', '看台', '斗技', '擂台'],
  田野: ['麦田', '农田', '田野', '田地', '种植园', '农场', '葡萄园'],
  天空: ['天空', '云层', '高空', '星空', '夜空', '极光', '宇宙', '深空', '星环'],
  /* 时间与天气 */
  夜晚: ['夜晚', '夜', '深夜', '月夜', '夜景'],
  白昼: ['白昼', '白天', '日间', '正午', '晴'],
  黄昏: ['黄昏', '傍晚', '日落', '余晖', '暮色'],
  清晨: ['清晨', '晨', '黎明', '日出'],
  雾雨: ['雾', '雨', '阴', '云', '风', '沙尘', '暴风'],
  /* 氛围 */
  昏暗: ['昏暗', '幽暗', '幽光', '暗淡', '阴影', '背光'],
  明亮: ['明亮', '日光', '阳光', '晨光', '暖光', '火光', '烛光', '灯火'],
  空旷: ['空旷', '荒芜', '寂', '孤'],
  庄严: ['庄严', '肃穆', '圣光', '辉煌'],
};

/**
 * 一张图的视觉标签（按词表命中，去重，最多 max 个）。
 * @param {string} name 素材名
 * @param {number} max  最多给几个（默认 6）
 */
export function visualLabels(name, max = 6) {
  const stem = stripAssetName(name);
  const out = [];
  for (const [label, words] of Object.entries(VISUAL_LEXICON)) {
    if (words.some((w) => stem.includes(w))) out.push(label);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * 「名字 ｜ 标签1·标签2」—— 给模型看的写法。
 * **名字保持原样、一个字都不改**，模型写 @bg 时必须照抄名字那一段。
 */
export function labelAsset(name, max = 6) {
  const stem = stripAssetName(name);
  const labels = visualLabels(name, max);
  return labels.length ? `${stem} ｜ ${labels.join('·')}` : stem;
}
