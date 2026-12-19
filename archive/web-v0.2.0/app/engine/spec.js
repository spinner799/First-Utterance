/**
 * 首言 · 指令速查表（应用内手册）
 * ------------------------------------------------------------
 * 与 docs/VNScript-叙事脚本格式规范.md 保持一致。
 * 修改语法时请同时更新这两处。
 */

export const SPEC_GROUPS = [
  {
    id: 'meta',
    title: '一、元信息',
    hint: '通常写在文件最前面。列表页显示的标题就来自 @meta title。',
    items: [
      { syntax: '@meta title: 序章 · 黎明之前', desc: '故事标题（故事列表里显示的名字）' },
      { syntax: '@meta world: 泰拉', desc: '★ 这个剧情绑定的世界。每个剧情都必须有一个' },
      { syntax: '@meta author: 首言', desc: '作者署名' },
      { syntax: '@meta description: 一句话简介', desc: '简介，用于列表与未来的检索' },
      { syntax: '@meta start: start', desc: '指定从哪个标签开始播放（不写则从头开始）' },
      { syntax: '@meta version: 1', desc: '版本号，方便导演模型迭代同一份存档' },
    ],
  },
  {
    id: 'status',
    title: '二、初始状态栏',
    hint: '一条 @status 一栏。写在剧本最前面 = 开演第一秒右上角就有状态栏，不用等模型第一次回复；写在中段 = 演到那里改一格。栏目名要和世界「状态栏」里定义的一致。',
    items: [
      { syntax: '@status 时间：艾尔德兰历 312 年 4 月 8 日 07:30', desc: '★ 开局的状态栏。通常整组写在 @meta 之后、第一条演出指令之前' },
      { syntax: '@status 当前位置：王都·蔷薇街 · 自家宅邸 一楼餐室', desc: '一条一栏，可以写任意多栏' },
      { syntax: '@status 身体状态：左臂轻度擦伤', desc: '中段的 @status 用来「中途改一格」，只改那一栏，其它栏不动' },
    ],
  },
  {
    id: 'stage',
    title: '三、背景与立绘',
    hint: '立绘位置有左/中/右三个主位，另有 farleft / farright 两个可选位。立绘与角色是解绑的：@show 后面写的就是 assets/sprites 里的文件名（角色_状态）。',
    items: [
      { syntax: '@bg <背景名> [with <过渡>]', desc: '切换背景。例：@bg 教室·黄昏 with fade:800' },
      { syntax: '@bg none', desc: '把背景压成纯黑（清场、进入回忆常用）' },
      { syntax: '@show <立绘名> at <位置> [with <过渡>] [scale:1.1] [flip]', desc: '把某张立绘放到某位置上。例：@show 岚_微笑 at left。不写 with 就是无缝硬切' },
      { syntax: '★ 同一个人已经在台上时，换位置用 @move', desc: '别重复 @show —— 那会让屏幕上出现两个她。但剧情真要两个（梦境 / 伪装 / 幻影）时照直写，引擎不会拦你' },
      { syntax: '@hide <立绘名|位置|all> [with <过渡>]', desc: '让某张立绘 / 某个位置上的立绘 / 全部立绘退场' },
      { syntax: '@move <立绘名|位置> to <位置> [with fade:时长]', desc: '把台上的一张立绘挪到别处；时长决定滑动快慢' },
      { syntax: '@clear [with <过渡>]', desc: '清空所有立绘（等价 @hide all）' },
      { syntax: '@focus <立绘名|位置|none>', desc: '聚光某张立绘，其余变暗变灰；none 取消' },
    ],
  },
  {
    id: 'fx',
    title: '四、画面特效',
    hint: '特效是情绪的重音，用多了会麻木——一场戏里留一两次即可。',
    items: [
      { syntax: '@flash [颜色] [duration:220] [intensity:0.9]', desc: '闪白/闪黑/闪红。例：@flash white:180' },
      { syntax: '@blackout in:800 / out:800 / clear', desc: '黑屏进入 / 从黑屏显出 / 立刻恢复' },
      { syntax: '@shake [强度] [时长] / @shake strong', desc: '震屏。强度可用预设 light/normal/strong/quake' },
      { syntax: '@wait 800', desc: '静默等待（毫秒，支持 0.8s 写法）' },
      { syntax: '@click', desc: '等待玩家点击一次再继续（用于留白）' },
      { syntax: '@letterbox on|off', desc: '上下电影黑边' },
    ],
  },
  {
    id: 'text',
    title: '五、台词与文本',
    hint: '最简单的一行就是「角色名：台词」；没有任何冒号的整行会自动当作旁白。',
    items: [
      { syntax: '岚：这里是……什么地方？', desc: '最常用的台词写法' },
      { syntax: '岚（微笑）：早安。', desc: '括号里写表情，会尝试切换到对应的立绘' },
      { syntax: '风停了。', desc: '不含「角色：」的整行 = 旁白' },
      { syntax: '@say 岚 台词内容', desc: '台词里含冒号时用显式写法' },
      { syntax: '@narration 旁白内容', desc: '旁白里含冒号时用显式写法' },
      { syntax: '@text speed:30', desc: '设置打字机速度（毫秒/字，0 = 瞬间显示）' },
      { syntax: '@textbox off / on', desc: '隐藏 / 恢复对话框（纯演出时用）' },
    ],
  },
  {
    id: 'flow',
    title: '六、流程与玩家行动',
    hint: '@input 是「等待玩家输入」的剧情节点，也是「导演模型」接手的位置。这个系统的玩家交互只有文字输入，不要用选项分支。',
    items: [
      { syntax: '@label <名字>', desc: '定义一个跳转标签' },
      { syntax: '@jump <名字>', desc: '无条件跳转' },
      { syntax: '@input 你打算怎么做？', desc: '★ 暂停，等待玩家写下自己角色的行动' },
      { syntax: '@input prompt:"..." var:action fallback:标签', desc: '把输入存进变量；fallback 是没接模型时的降级路径' },
      { syntax: '@set 变量 = 3 / @set 变量 +1', desc: '设置或累加变量' },
      { syntax: '@if 变量 >= 3 … @else … @endif', desc: '条件分支' },
      { syntax: '@choice 提问？', desc: '传统选项分支。手写章节可用；导演模型不使用它' },
      { syntax: '@option 选项文字 -> 标签名', desc: '一个选项分支（必须紧跟 @choice）' },
      { syntax: '@end 本章结束', desc: '结束本章并显示结束卡片' },
    ],
  },
  {
    id: 'inline',
    title: '七、台词里的内联标记',
    hint: '写在台词文字中间，用来控制节奏与强调。',
    items: [
      { syntax: '**强调**', desc: '高亮强调这几个字' },
      { syntax: '{w:400}', desc: '在这里停顿 400 毫秒（不写数字默认 200）' },
      { syntax: '\\n', desc: '强制换行' },
      { syntax: '{{变量名}}', desc: '把 @set / @input 存下的变量值嵌进台词（可写 {{变量名|默认值}}）' },
    ],
  },
  {
    id: 'audio',
    title: '八、音频（预留）',
    hint: '目录 assets/audio/ 里放了音频就会播放；没有音频时引擎会安静跳过。',
    items: [
      { syntax: '@bgm <音乐名> [with fade:1200]', desc: '播放循环背景音乐' },
      { syntax: '@bgm stop', desc: '停止背景音乐' },
      { syntax: '@se <音效名>', desc: '播放一次音效' },
    ],
  },
];

/** 「过渡效果」的取值表 */
export const EFFECT_TABLE = [
  { name: 'none', desc: '瞬间切换，无过渡' },
  { name: 'fade', desc: '淡入 / 淡出（默认）' },
  { name: 'rise', desc: '从下方浮起（立绘入场默认）' },
  { name: 'slide', desc: '从画面外侧滑入' },
  { name: 'zoom', desc: '由小放大浮现' },
  { name: 'black', desc: '先黑屏再切换（背景）' },
  { name: 'white', desc: '先闪白再切换（背景）' },
  { name: 'dissolve', desc: '亮部溶解（背景，回忆感）' },
];

/** 立绘位置表 */
export const POSITION_TABLE = [
  { name: 'farleft', desc: '远左（可选位）' },
  { name: 'left', desc: '左' },
  { name: 'center', desc: '中' },
  { name: 'right', desc: '右' },
  { name: 'farright', desc: '远右（可选位）' },
];

/** 素材命名约定：引擎按这些规则自动找文件 */
export const NAMING_RULES = [
  '立绘：assets/sprites/岚_微笑.png → 脚本里写 @show 岚_微笑 at left。引擎不做角色绑定，角色与状态全靠文件名表达',
  '一个位置只挂一张立绘：往已有立绘的位置上 @show，会直接顶掉旧的（没写 with 就是硬切，写了就交叠过渡）',
  '背景：assets/backgrounds/教室·黄昏.png → 脚本里写 @bg 教室·黄昏（扩展名可省略）',
  '角色卡：assets/characters/岚.json 只决定名字牌的显示名与配色，以及写给导演模型的备注；不参与立绘',
  '找不到素材时引擎不会崩：会用占位色块继续演出，并在「解析报告」里列出相近的名字',
];
