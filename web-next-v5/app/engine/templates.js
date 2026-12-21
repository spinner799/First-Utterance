/**
 * 首言 · 新建故事时的起始模板
 * 每个模板本身就是一份可运行的示例，顺便当语法示范。
 */

export const TEMPLATES = [
  {
    id: 'prologue',
    label: '序章模板',
    desc: '带元信息、背景、两张立绘与一个玩家行动节点',
    build: (title = '未命名', world = '') => `# ============================================================
#  ${title}
#  由「序章模板」生成。语法速查见 docs/VNScript-叙事脚本格式规范.md
# ============================================================

@meta title: ${title}
@meta world: ${world}
@meta author: 你
@meta description: 一句话写下这段故事的核心。
@meta start: start

@label start

@bg 教室·黄昏 with fade:900
旁白：把这一行改成你想要的旁白。不含「角色：」的整行都会当作旁白。

# 立绘与角色是解绑的：@show 后面写的就是 assets/sprites 里的文件名
@show 岚_平静 at left with rise:520
岚：这里是……什么地方？

@show 澪_微笑 at right with rise:520
澪：你醒啦。\\n我们已经等你很久了。

@flash white:160
@shake normal:400
@show 岚_震惊 at left
岚：喂，别突然闪我一下。

@clear with fade:400
@bg none
夜晚。风声从很远的地方传过来。

@input 你打算怎么做？ var:行动 fallback:after_input

@label after_input
旁白：你选择了——「{{行动}}」。

@bg 天台·夜 with fade:800
@show 澪_平静 at center with rise:600
澪：那就这么定了。明天见。

@end 序章结束
`,
  },
  {
    id: 'opening',
    label: '手写开场',
    desc: '由你写开局，停在第一个行动节点，之后交给导演模型续写',
    build: (title = '未命名', world = '') => `# ───────────────────────────────────────────────────────────
#  这个系统的玩法：你手写「开局」，一路演到第一个 @input，
#  玩家在那里写下自己角色的行动，之后由导演模型接着写。
#  所以手写的部分**不需要**写后续剧情，写到 @input 就可以收手。
# ───────────────────────────────────────────────────────────

@meta title: ${title}
@meta world: ${world}
@meta author: 你

@label start

@bg 教室·黄昏 with fade:1200
@show 岚_平静 at center with rise:700

旁白：把这里换成你想要的登场方式。

岚：……

@move 岚_平静 to left with fade:600
@show 澪_平静 at right with rise:520
澪：你终于醒了。

@show 澪_微笑 at right
澪：先别问这是哪儿。\\n先说说你自己吧。

@wait 400

# 演到这里就停下，把选择权交给玩家。
# 不要写 @choice 选项分支 —— 这个系统的玩家交互只有文字输入。
@input prompt:"你要怎么介绍自己？" var:行动

# 下面这段只在「没有接入导演模型」时才会演到。
# 接上模型之后，玩家提交的下一步会由模型生成的剧情接走。
@wait 300
旁白：你写下了——「{{行动}}」。
@wait 300
旁白：（还没有接入导演模型。到界面右上角的「导演接口」里配置一下，故事就会自己往下走了。）
@end 开场结束
`,
  },
  {
    id: 'blank',
    label: '空白',
    desc: '只有元信息和一个起点标签',
    build: (title = '未命名', world = '') => `@meta title: ${title}
@meta world: ${world}
@meta author: 你
@meta start: start

@label start

@bg none
在这里开始写第一句。

@input 你打算怎么做？ var:行动

@label after_input
@end 结束
`,
  },
];
