/**
 * 首言 · 导演接口设置
 * ------------------------------------------------------------
 * 两件事：
 *   1. 模型接口 —— DeepSeek 的地址、Key、模型、温度、最大长度（Key 只存在服务器上）
 *   2. 提示词   —— 发给导演模型的系统提示词与格式速查，可看、可改、可恢复默认
 */

import { h, clear, toast, modal, confirmDialog } from '../dom.js';
import { iconEl } from '../icons.js';
import { api } from '../api.js';
import { defaultPrompts, mergePrompts, checkOutputFormat, TEMPLATE_PLACEHOLDERS } from '../engine/prompts.js';
import { estimateRequest } from '../engine/director.js';

const TABS = [
  { id: 'api', label: '模型接口', icon: 'terminal' },
  { id: 'prompt', label: '提示词', icon: 'script' },
  { id: 'about', label: '数据流', icon: 'help' },
];

export async function openDirectorPanel(ctx) {
  let config;
  try {
    config = await api.getConfig();
  } catch (err) {
    toast('读不到配置：' + err.message, 'error');
    return null;
  }

  const state = { tab: 'api', config, prompts: mergePrompts(config.prompts), dirty: false };
  const body = h('div', { class: 'director-panel' });
  const tabBar = h('div', { class: 'subtabs subtabs-wide' });
  const indicator = h('div', { class: 'subtab-indicator', style: { width: `calc((100% - 12px) / ${TABS.length})` } });
  tabBar.appendChild(indicator);
  TABS.forEach((t) => {
    tabBar.appendChild(
      h('button', {
        class: ['subtab', state.tab === t.id ? 'is-active' : ''],
        onclick: () => {
          state.tab = t.id;
          render();
        },
      }, h('span', { class: 'subtab-ic' }, iconEl(t.icon)), t.label)
    );
  });

  const host = h('div', { class: 'director-body' });
  body.appendChild(tabBar);
  body.appendChild(host);
  render();

  function render() {
    const idx = TABS.findIndex((t) => t.id === state.tab);
    indicator.style.transform = `translateX(${idx * 100}%)`;
    [...tabBar.querySelectorAll('.subtab')].forEach((b, i) => b.classList.toggle('is-active', i === idx));
    clear(host);
    if (state.tab === 'api') renderApi(host);
    else if (state.tab === 'prompt') renderPrompt(host);
    else renderAbout(host);
  }

  /* ------------------------------------------------------------ 模型接口 */

  function renderApi(target) {
    const cfg = state.config;
    const limits = cfg.limits || { contextLimit: 1000000, maxOutput: 393216 };
    const field = (label, input, hint) =>
      h('label', { class: 'dir-field' }, h('span', { class: 'dir-label' }, label), input, hint ? h('span', { class: 'dir-hint' }, hint) : null);

    const keyInput = h('input', {
      class: 'input',
      type: 'password',
      placeholder: cfg.apiKeySet ? `已配置（尾号 ${cfg.apiKeyTail}）——留空表示不改动` : 'sk-...',
      autocomplete: 'off',
    });
    const baseInput = h('input', { class: 'input', value: cfg.baseUrl, placeholder: 'https://api.deepseek.com' });
    const modelInput = h('input', { class: 'input', value: cfg.model, list: 'model-suggest', placeholder: 'deepseek-flash' });
    const effortSelect = h('select', { class: 'input' },
      [
        ['', '服务端默认（推荐）'],
        ['none', '关闭思考（最快最省）'],
        ['low', '低'],
        ['high', '高'],
        ['max', '最大（最慢最贵）'],
      ].map(([v, label]) => h('option', { value: v }, label)));
    effortSelect.value = cfg.reasoningEffort || '';
    const tempInput = h('input', { class: 'input input-sm', type: 'number', min: '0', max: '2', step: '0.1', value: String(cfg.temperature) });
    const maxInput = h('input', { class: 'input input-sm', type: 'number', min: '1', max: String(limits.maxOutput), step: '1024', value: String(cfg.maxTokens) });
    const ctxInput = h('input', { class: 'input input-sm', type: 'number', min: '4096', max: '2000000', step: '8192', value: String(cfg.contextLimit) });
    const histInput = h('input', { class: 'input input-sm', type: 'number', min: '0', max: '200', step: '1', value: String(cfg.historyLimit) });
    const mockInput = h('input', { type: 'checkbox', checked: !!cfg.mock });

    target.appendChild(
      h('div', { class: 'dir-card' },
        h('h4', null, '模型接口'),
        h('p', { class: 'dir-note' }, '目前支持 DeepSeek（OpenAI 兼容格式）。API Key 只写在本地服务器的 config/director.json 里，浏览器拿不到它。'),
        field('API 地址', baseInput),
        field('API Key', h('div', { class: 'dir-key-row' }, keyInput,
          h('button', { class: 'btn btn-sm', onclick: () => clearKey() }, '清除')),
          cfg.apiKeySet ? '已配置，Key 不会回传给浏览器' : '还没有配置'),
        field('模型', h('div', null, modelInput,
          h('datalist', { id: 'model-suggest' },
            h('option', { value: 'deepseek-flash' }),
            h('option', { value: 'deepseek-v4-pro' }),
            h('option', { value: 'deepseek-chat' }),
            h('option', { value: 'deepseek-reasoner' })
          )),
          'deepseek-flash 快而省；deepseek-v4-pro 更强更贵。deepseek-chat / deepseek-reasoner 是旧名，仍可调用'),
        field('思考模式', effortSelect, '开启思考会让模型先推理再落笔，剧情连贯性更好但更慢更贵；写故事一般用默认或「关闭」')
      )
    );

    target.appendChild(
      h('div', { class: 'dir-card' },
        h('h4', null, '上下文与长度'),
        h('p', { class: 'dir-note' },
          `已按 DeepSeek 当前公开规格放开上限：上下文 ${(limits.contextLimit / 1000).toLocaleString()}K，单次输出最大 ${(limits.maxOutput / 1000).toLocaleString()}K。下面这几个值会直接影响每轮请求的大小。`),
        h('div', { class: 'dir-row' },
          field('上下文上限', ctxInput, '超过它就从最老的一轮开始丢，防止请求被服务端拒绝'),
          field('单次输出上限', maxInput, `token；最大 ${(limits.maxOutput / 1000).toLocaleString()}K。开启思考时推理也占这个额度，建议 16K 以上`)
        ),
        h('div', { class: 'dir-row' },
          field('保留完整轮数', histInput, '更早的轮次折叠成一句梗概，不再全发'),
          field('采样温度', tempInput, '0.8 ~ 1.2 比较适合写故事')
        ),
        h('label', { class: 'check-row dir-check' }, mockInput,
          h('span', null, '模拟模式 —— 不调用真实模型，用一段本地生成的示例回复把整条链路跑通（没有 Key 时也能试流程）'))
      )
    );

    const testOut = h('div', { class: 'dir-test-out' });
    target.appendChild(
      h('div', { class: 'dir-actions' },
        h('button', { class: 'btn btn-primary', onclick: () => save(true) }, iconEl('check'), '保存'),
        h('button', { class: 'btn', onclick: () => testConnection(testOut) }, iconEl('spark'), '测试连接'),
        h('button', { class: 'btn', onclick: () => showPayloadPreview() }, iconEl('eye'), '看一次真实请求')
      )
    );
    target.appendChild(testOut);

    function clearKey() {
      keyInput.value = '';
      confirmDialog({ title: '清除 API Key', message: '确定把服务器上保存的 Key 删掉吗？', okLabel: '清除', danger: true }).then((yes) => {
        if (!yes) return;
        api.saveConfig({ apiKey: '' }).then((next) => {
          state.config = next;
          toast('Key 已清除。', 'ok');
          render();
        });
      });
    }

    async function save(notify) {
      const patch = {
        baseUrl: baseInput.value.trim(),
        model: modelInput.value.trim(),
        temperature: Number(tempInput.value),
        maxTokens: Number(maxInput.value),
        contextLimit: Number(ctxInput.value),
        historyLimit: Number(histInput.value),
        reasoningEffort: effortSelect.value,
        mock: mockInput.checked,
      };
      if (keyInput.value.trim()) patch.apiKey = keyInput.value.trim();
      try {
        state.config = await api.saveConfig(patch);
        keyInput.value = '';
        if (notify) toast('已保存。', 'ok');
        render();
      } catch (err) {
        toast('保存失败：' + err.message, 'error');
      }
    }
  }

  async function testConnection(out) {
    clear(out);
    out.appendChild(h('div', { class: 'dir-test is-running' }, '正在请求……'));
    const started = Date.now();
    try {
      const res = await api.chat({
        messages: [
          { role: 'system', content: '你是一个测试用的助手，只回复四个字。' },
          { role: 'user', content: '请回复：连接正常' },
        ],
        maxTokens: 32,
      });
      clear(out);
      out.appendChild(
        h('div', { class: ['dir-test', 'is-ok'] },
          h('b', null, res.mock ? '模拟模式连接正常' : '连接正常'),
          h('span', null, `${res.model} · ${Date.now() - started} ms`),
          h('pre', null, (res.raw || '').slice(0, 300))
        )
      );
    } catch (err) {
      clear(out);
      out.appendChild(h('div', { class: ['dir-test', 'is-error'] }, h('b', null, '连接失败'), h('span', null, err.message)));
    }
  }

  /** 展示一次真实请求的结构，方便判断上下文是否过大 */
  function showPayloadPreview() {
    const sample = [
      { role: 'system', content: fixedPrompt() },
      { role: 'user', content: '（玩家写下的行动）' },
    ];
    const est = estimateRequest(sample);
    modal({
      title: '一次请求里有什么',
      subtitle: '按当前设置，每轮会把这个结构发给模型',
      width: '860px',
      content: h('div', { class: 'dir-preview' },
        h('div', { class: 'dir-preview-stats' },
          h('span', { class: 'chip' }, `固定提示词 ${fixedPrompt().length} 字（不含上下文模板的渲染结果）`),
          h('span', { class: 'chip' }, `示例请求约 ${est.tokens} tokens`)
        ),
        h('ol', { class: 'dir-flow' },
          h('li', null, h('b', null, '【固定 ①】'), '  身份与写作要求'),
          h('li', null, h('b', null, '【固定 ②】'), '  每一轮的行为约束'),
          h('li', null, h('b', null, '【固定 ③】'), '  输出格式契约'),
          h('li', null, h('b', null, '【固定 ④】'), '  格式速查'),
          h('li', null, h('b', null, '【固定 ⑤】'), '  上下文模板 —— 渲染出下面这些动态内容：'),
          h('li', { class: 'dir-flow-sub' }, '  当前剧情（标题 / 世界 / 此前梗概）'),
          h('li', { class: 'dir-flow-sub' }, '  世界书扫描结果 —— 只有被触发词命中的词条'),
          h('li', { class: 'dir-flow-sub' }, '  本次可用角色 —— 同样靠扫描命中，不是全发'),
          h('li', { class: 'dir-flow-sub' }, '  本次可用立绘 / 背景清单'),
          h('li', null, h('b', null, '【对话历史】'), ' 最近几轮的「玩家输入 ↔ 上一段模型回复」'),
          h('li', null, h('b', null, '【用户】'), '  玩家这一次写下的行动')
        ),
        h('p', { class: 'dir-note' }, '下面是前四块固定的原文（第五块见「上下文模板」）：'),
        h('pre', { class: 'dir-preview-pre' }, fixedPrompt())
      ),
    });
  }

  /* -------------------------------------------------------------- 提示词 */

  function fixedPrompt() {
    return [state.prompts.system, state.prompts.behavior, state.prompts.outputFormat, state.prompts.statusBar, state.prompts.cheatsheet, state.prompts.stage]
      .filter(Boolean)
      .join('\n\n');
  }

  function renderPrompt(target) {
    const PREVIEW = '（这里放的是随剧情变动的部分，界面上按占位符替换）';
    const BLOCKS = [
      { key: 'system', label: '① 身份与写作要求', hint: '最该按自己口味调的一块：你是谁、文风、纪律', rows: 14 },
      { key: 'behavior', label: '② 每一轮的行为约束', hint: '玩家写完行动之后、模型动笔之前读到的规则', rows: 10 },
      { key: 'outputFormat', label: '③ 输出格式契约', hint: '解析器按它拆回复 —— 改了要保证标签还在，下面会实时检查', rows: 18, check: true },
      { key: 'statusBar', label: '④ 状态栏规则', hint: '要求模型每一轮完整重写状态栏、时间必须往后推。世界没绑状态栏时这一块等于空转', rows: 12 },
      { key: 'cheatsheet', label: '⑤ 格式速查', hint: '告诉模型 VNScript 怎么写；写不下可以精简，但别删掉 @input', rows: 22 },
      { key: 'stage', label: '⑥ 舞台调度', hint: '立绘明暗怎么跟着说话的人走 —— 放在最后，离上下文最近', rows: 16 },
      { key: 'contextTemplate', label: '⑦ 上下文模板', hint: '随剧情变动的内容往哪儿放。整行只写一个占位符时，值为空就整行消失', rows: 22, placeholders: true },
    ];

    const card = h('div', { class: 'dir-card' },
      h('h4', null, '固定提示词'),
      h('p', { class: 'dir-note' },
        '下面六块就是每次发给模型的**全部固定内容**，按顺序拼接。除了它们，剩下的只有随剧情变动的部分（上下文模板渲染出来的那些）。留空表示使用内置默认值。')
    );

    const textareas = {};

    for (const block of BLOCKS) {
      const ta = h('textarea', { class: ['input', 'dir-textarea'], rows: String(block.rows) });
      ta.value = state.prompts[block.key];
      ta.addEventListener('input', () => {
        state.prompts[block.key] = ta.value;
        state.dirty = true;
        if (block.check) check();
        if (block.placeholders) syncCount();
      });
      textareas[block.key] = ta;

      const actions = h('div', { class: 'dir-prompt-actions' },
        h('button', {
          class: 'btn btn-sm',
          onclick: () => {
            state.prompts[block.key] = defaultPrompts()[block.key];
            ta.value = state.prompts[block.key];
            state.dirty = true;
            if (block.check) check();
            if (block.placeholders) syncCount();
          },
        }, iconEl('refresh'), '恢复默认')
      );

      card.appendChild(
        h('div', { class: 'dir-prompt-block' },
          h('div', { class: 'dir-prompt-head' }, h('b', null, block.label), h('span', null, block.hint)),
          ta,
          actions,
          block.check ? h('div', { class: 'dir-check-line' }) : null,
          block.placeholders
            ? h('div', { class: 'dir-placeholders' },
                h('span', { class: 'dir-ph-label' }, '可用占位符：'),
                TEMPLATE_PLACEHOLDERS.map((ph) => h('code', { class: 'dir-ph' }, `{{${ph.key}}}`)),
                h('span', { class: 'dir-ph-count' })
              )
            : null
        )
      );

      if (block.check) {
        const line = card.querySelector('.dir-check-line');
        const run = () => {
          const r = checkOutputFormat(ta.value);
          line.textContent = `${r.ok ? '✔' : '✖'} ${r.message}`;
          line.classList.toggle('is-ok', r.ok);
          line.classList.toggle('is-bad', !r.ok);
        };
        var check = run;
        run();
      }
      if (block.placeholders) {
        const counter = card.querySelector('.dir-ph-count');
        var syncCount = () => {
          const used = [...String(ta.value).matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]);
          const unknown = [...new Set(used)].filter((k) => !TEMPLATE_PLACEHOLDERS.some((p) => p.key === k));
          counter.textContent = unknown.length ? `未识别的占位符：${unknown.join('、')}（会被替换成空）` : '';
          counter.classList.toggle('is-bad', unknown.length > 0);
        };
        syncCount();
      }
    }

    target.appendChild(card);

    target.appendChild(
      h('div', { class: 'dir-actions' },
        h('button', {
          class: 'btn btn-primary',
          onclick: async () => {
            try {
              state.config = await api.saveConfig({ prompts: state.prompts });
              state.dirty = false;
              toast('提示词已保存。', 'ok');
            } catch (err) {
              toast('保存失败：' + err.message, 'error');
            }
          },
        }, iconEl('check'), '保存提示词'),
        h('button', {
          class: 'btn',
          onclick: async () => {
            const yes = await confirmDialog({ title: '恢复全部默认', message: '五块提示词都会回到内置默认值。', okLabel: '恢复' });
            if (!yes) return;
            state.prompts = defaultPrompts();
            state.config = await api.saveConfig({ prompts: state.prompts });
            toast('已恢复默认。', 'ok');
            render();
          },
        }, iconEl('refresh'), '全部恢复默认')
      )
    );

    target.appendChild(
      h('div', { class: 'dir-card' },
        h('h4', null, '想确认改动生效了？'),
        h('p', { class: 'dir-note' },
          '进入任意剧情，点右上角「解析」——「世界预设」一节里有「完整提示词预览」，显示的就是这一刻会发给模型的 system 原文（含真实的世界书抓取结果与角色）。')
      )
    );
  }

  /* -------------------------------------------------------------- 数据流 */

  function renderAbout(target) {
    target.appendChild(
      h('div', { class: 'dir-card' },
        h('h4', null, '一次往返长什么样'),
        h('pre', { class: 'dir-flow-diagram' },
`玩家写下自己角色的行动
      ↓
本地组装请求
      ① 前文：往前的自然文本 + 演出文本
      ② 玩家的输入
      ③ 世界书扫描到的词条
      ④ 扫描到的角色（不再是全发）
      ↓
导演模型返回两段：
  <自然文本> 小说风格的剧情 —— 进「剧情梗概」，给玩家看
  <剧本文本> VNScript 演出文本 —— 交给解析器演出
      ↓
引擎演出这一段，停在下一个 @input，再次等待玩家`)
      ),
      h('div', { class: 'dir-card' },
        h('h4', null, '为什么角色也要扫描'),
        h('p', { class: 'dir-note' }, '角色卡定义（简介 + 给模型的备注）如果每轮全发，几十个角色的世界观会瞬间吃掉上下文。所以角色卡现在和世界书词条走同一套抓取：剧情里提到谁，才把谁的设定注入；角色的描述里提到另一个角色，还会递归牵出那一个。想让人物常驻，在角色卡里打开「常驻」。')
      ),
      h('div', { class: 'dir-card' },
        h('h4', null, '剧情记在哪'),
        h('p', { class: 'dir-note' }, '生成的段落不会改动你的 .vns 剧本本体，而是记在同目录的 <存档名>.vns.story.json 里：梗概 + 每一轮的「玩家输入 / 剧情 / 剧本」。所以可以重放、可以接着玩、也可以整个删掉重来。')
      )
    );
  }

  return modal({
    title: '导演接口',
    subtitle: '接入大语言模型，让它接着写剧情',
    width: '920px',
    content: body,
    actions: [{ label: '关闭' }],
  });
}

export default openDirectorPanel;
