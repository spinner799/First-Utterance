/**
 * 首言 · 「导演接口」设置
 * ------------------------------------------------------------
 * 存在 config/director.json。API Key 只在服务器端，浏览器永远拿不到明文，
 * 只能看到「已配置 · 末四位」。
 *
 * 三个分页：接口 / 提示词 / 插件。
 */

import { h, clear, toast, modal, confirmDialog } from '../core/dom.js';
import { iconEl } from '../core/icons.js';
import { btn, tag, empty, notice, field, checkRow, subtabs } from '../core/kit.js';
import { api } from '../core/api.js';
import { listPlugins, setEnabled, settingsSections } from '../core/plugins.js';
import { defaultPrompts, mergePrompts, TEMPLATE_PLACEHOLDERS } from '../engine/prompts.js';

const PROMPT_BLOCKS = [
  { key: 'system', label: '① 身份与文风', desc: '导演是谁、怎么写。' },
  { key: 'behavior', label: '② 这一刻要做的事', desc: '推进多少、停在哪里、不能替玩家做什么。' },
  { key: 'outputFormat', label: '③ 输出格式', desc: '模型每轮必须给出的三段标签。' },
  { key: 'statusBar', label: '④ 状态栏约束', desc: '状态栏是硬约束这一段的全部说明。' },
  { key: 'cheatsheet', label: '⑤ VNScript 速查', desc: '告诉模型演出文本怎么写。' },
  { key: 'stage', label: '⑥ 舞台调度', desc: '放最后，离上下文最近。' },
  { key: 'contextTemplate', label: '⑦ 上下文模板', desc: '每轮拼进去的「当前剧情」块，支持 {{变量}} 与 {{#if x}}…{{/if}}。' },
];

const TABS = [
  { id: 'api', label: '接口', icon: 'terminal' },
  { id: 'prompts', label: '提示词', icon: 'script' },
  { id: 'plugins', label: '插件', icon: 'branch' },
];

export async function openDirectorSettings({ onSaved } = {}) {
  let cfg;
  try {
    cfg = await api.getConfig();
  } catch (err) {
    toast(err.message, 'error', 4200);
    return;
  }

  const draft = {
    provider: cfg.provider || '',
    baseUrl: cfg.baseUrl || '',
    model: cfg.model || '',
    apiKey: '',
    temperature: cfg.temperature ?? 1,
    maxTokens: cfg.maxTokens ?? 16384,
    contextLimit: cfg.contextLimit ?? 1000000,
    historyLimit: cfg.historyLimit ?? 6,
    reasoningEffort: cfg.reasoningEffort || '',
    mock: !!cfg.mock,
    prompts: { ...(cfg.prompts || {}) },
  };

  /* 上次保存时的样子；和现在不一样就算「没保存」 */
  let snapshot = JSON.stringify(draft);
  const isDirty = () => JSON.stringify(draft) !== snapshot;

  let tab = 'api';
  const pane = h('div', { class: 'ak-dset-pane' });
  const tabsBar = h('div', { class: 'ak-tabs' });

  const paintTabs = () => clear(tabsBar).appendChild(subtabs(TABS, tab, (id) => { tab = id; paintTabs(); paintPane(); }));

  /* ------------------------------------------------------------ 接口 */

  function paneApi() {
    const modelList = h('datalist', { id: 'ak-model-list' });
    const model = h('input', {
      class: 'ak-input',
      value: draft.model,
      list: 'ak-model-list',
      placeholder: 'deepseek-flash',
      oninput: (e) => (draft.model = e.target.value),
    });
    const fetchModelsBtn = btn({
      label: '拉取模型列表',
      icon: 'refresh',
      size: 'sm',
      onClick: async () => {
        fetchModelsBtn.disabled = true;
        try {
          const models = await api.listModels();
          clear(modelList);
          for (const id of models) modelList.appendChild(h('option', { value: id }));
          if (!models.length) {
            toast('接口返回的模型列表为空', 'error', 3600);
          } else {
            if (!draft.model.trim()) {
              draft.model = models[0];
              model.value = models[0];
            }
            toast(`已获取 ${models.length} 个模型，点模型框即可从下拉选择`, 'ok', 3600);
          }
        } catch (err) {
          toast(err.message, 'error', 5200);
        } finally {
          fetchModelsBtn.disabled = false;
        }
      },
    });
    /* ak-input-row：让输入框吃掉剩余宽度、按钮不被压扁也不溢出到右边一列（见 base.css） */
    const modelControl = h(
      'div',
      { class: 'ak-input-row', style: { display: 'flex', gap: '6px', alignItems: 'center' } },
      model,
      fetchModelsBtn,
      modelList
    );
    const provider = h('input', { class: 'ak-input', value: draft.provider, oninput: (e) => (draft.provider = e.target.value) });
    const baseUrl = h('input', { class: 'ak-input', value: draft.baseUrl, placeholder: 'https://api.deepseek.com', oninput: (e) => (draft.baseUrl = e.target.value) });
    const apiKey = h('input', { class: 'ak-input', type: 'password', value: '', placeholder: cfg.apiKeySet ? `已配置（末四位 ${cfg.apiKeyTail}）—— 留空则不改` : '填入 API Key', oninput: (e) => (draft.apiKey = e.target.value) });
    const temperature = h('input', { class: 'ak-input', type: 'number', step: '0.05', min: '0', max: '2', value: String(draft.temperature), oninput: (e) => (draft.temperature = Number(e.target.value)) });
    const maxTokens = h('input', { class: 'ak-input', type: 'number', step: '256', min: '1', value: String(draft.maxTokens), oninput: (e) => (draft.maxTokens = Number(e.target.value)) });
    const contextLimit = h('input', { class: 'ak-input', type: 'number', step: '1000', min: '4096', value: String(draft.contextLimit), oninput: (e) => (draft.contextLimit = Number(e.target.value)) });
    const historyLimit = h('input', { class: 'ak-input', type: 'number', step: '1', min: '0', max: '200', value: String(draft.historyLimit), oninput: (e) => (draft.historyLimit = Number(e.target.value)) });
    const effort = h('select', { class: 'ak-select', onchange: (e) => (draft.reasoningEffort = e.target.value) },
      [
        ['', '用服务端默认'],
        ['none', '不思考'],
        ['low', '低'],
        ['high', '高'],
        ['max', '最高'],
      ].map(([v, l]) => h('option', { value: v, selected: draft.reasoningEffort === v ? true : null }, l))
    );
    const mockBox = h('input', { type: 'checkbox', checked: draft.mock ? true : null, onchange: (e) => (draft.mock = e.target.checked) });

    return h('div', { class: 'ak-form' },
      notice({
        icon: cfg.apiKeySet ? 'check' : 'warning',
        kind: cfg.apiKeySet ? 'info' : 'warn',
        title: cfg.apiKeySet ? `API Key 已配置（末四位 ${cfg.apiKeyTail}）` : '还没有配置 API Key',
        text: cfg.apiKeySet
          ? 'Key 只存在服务器的 config/director.json 里，浏览器拿不到明文。'
          : '没有 Key 时可以把下面的「模拟导演」打开，先把整条流程跑通。',
      }),
      h('div', { class: 'ak-form__row' }, field('服务商', provider), field('接口地址', baseUrl)),
      h('div', { class: 'ak-form__row' },
        field('模型名', modelControl, '下拉列表由已保存的「接口地址 + API Key」实时拉取；改了地址或 Key 请先保存再拉取'),
        field('API Key', apiKey)
      ),
      h('div', { class: 'ak-form__row' },
        field('温度', temperature, '0 最稳，2 最飘'),
        field('单次输出上限', maxTokens, '开启思考模式时推理过程也占这个额度'),
        field('思考强度', effort)
      ),
      h('div', { class: 'ak-form__row' },
        field('上下文上限', contextLimit, '请求体量守卫用'),
        field('保留最近几轮完整对话', historyLimit, '更早的会折叠进梗概')
      ),
      checkRow(mockBox, '模拟导演（不调用任何模型，本地生成一段示例剧情）')
    );
  }

  /* ------------------------------------------------------------ 提示词 */

  function panePrompts() {
    const merged = mergePrompts(draft.prompts);
    const box = h('div', { class: 'ak-form' },
      notice({
        icon: 'help',
        text: '留空 = 用内置默认。改过的块会标上「自定义」，点「恢复默认」清空即可。',
      })
    );

    for (const block of PROMPT_BLOCKS) {
      const custom = !!(draft.prompts[block.key] && String(draft.prompts[block.key]).trim());
      const ta = h('textarea', {
        class: 'ak-textarea ak-textarea--mono',
        rows: '10',
        spellcheck: 'false',
        oninput: (e) => {
          draft.prompts[block.key] = e.target.value;
        },
      }, custom ? draft.prompts[block.key] : merged[block.key]);

      const details = h('details', { class: 'ak-details' },
        h('summary', null,
          block.label,
          custom ? tag('自定义', 'accent') : tag('默认'),
          h('span', { class: 'ak-muted' }, block.desc)
        ),
        h('div', { class: 'ak-details__body' },
          ta,
          h('div', { class: 'ak-rowflex', style: { 'margin-top': '8px' } },
            btn({
              label: '恢复默认',
              icon: 'refresh',
              kind: 'line',
              size: 'sm',
              onClick: () => {
                draft.prompts[block.key] = '';
                ta.value = defaultPrompts()[block.key];
              },
            })
          )
        )
      );
      box.appendChild(details);
    }

    box.appendChild(
      h('div', { class: 'ak-field' },
        h('span', { class: 'ak-field__label' }, '上下文模板里可用的变量'),
        h('div', { class: 'ak-kv' }, TEMPLATE_PLACEHOLDERS.map((p) => [p.key, p.desc]))
      )
    );
    return box;
  }

  /* ------------------------------------------------------------ 插件 */

  async function panePlugins() {
    const box = h('div', { class: 'ak-form' });
    const list = await listPlugins();
    const enabled = new Set(list.filter((p) => p.enabled).map((p) => p.id));

    if (!list.length) {
      box.appendChild(empty({ icon: 'branch', title: '还没有插件', text: '把插件放进 plugins/<id>/ 目录（里面有 plugin.json），刷新页面就能在这里看到。' }));
      return box;
    }

    box.appendChild(notice({ icon: 'help', text: '改动开关后刷新页面才会真正装载 / 卸载。' }));
    const rows = h('div', { class: 'ak-list' });
    for (const p of list) {
      const box2 = h('input', {
        type: 'checkbox',
        checked: enabled.has(p.id) ? true : null,
        onchange: async (e) => {
          if (e.target.checked) enabled.add(p.id);
          else enabled.delete(p.id);
          try {
            await setEnabled([...enabled]);
            toast('已保存，刷新页面后生效', 'ok');
          } catch (err) {
            toast(err.message, 'error', 4200);
          }
        },
      });
      rows.appendChild(
        h('div', { class: 'ak-row' },
          h('div', { class: 'ak-row__ic' }, iconEl('branch')),
          h('div', { class: 'ak-row__main' },
            h('div', { class: 'ak-row__title' }, p.name || p.id, p.version ? tag(`v${p.version}`, 'cyan') : null, p.hasClient ? tag('有前端') : null),
            h('div', { class: 'ak-row__sub' }, p.description || '（没有描述）')
          ),
          h('div', { class: 'ak-row__actions' }, h('label', { class: 'ak-check' }, box2, h('span', null, '启用')))
        )
      );
    }
    box.appendChild(rows);

    for (const { api: pluginApi, fn } of settingsSections()) {
      const holder = h('div', { class: 'ak-panel__body' });
      try {
        fn(holder, pluginApi);
        box.appendChild(h('section', { class: 'ak-panel' }, h('div', { class: 'ak-panel__head' }, h('div', { class: 'ak-panel__title' }, `${pluginApi.base?.name || pluginApi.base?.id} 的设置`)), holder));
      } catch (err) {
        console.warn('[plugin] 设置区渲染失败：', err);
      }
    }
    return box;
  }

  function paintPane() {
    clear(pane);
    if (tab === 'api') pane.appendChild(paneApi());
    else if (tab === 'prompts') pane.appendChild(panePrompts());
    else panePlugins().then((n) => { if (tab === 'plugins') clear(pane).appendChild(n); });
  }

  paintTabs();
  paintPane();

  modal({
    title: '导演接口',
    subtitle: '模型配置、提示词与插件',
    width: '820px',
    content: h('div', { class: 'ak-dset' }, tabsBar, pane),
    beforeClose: () =>
      isDirty()
        ? confirmDialog({
            title: '没保存的改动',
            message: '导演接口的设置有改动还没保存，关掉就丢了。',
            okLabel: '放弃改动',
            cancelLabel: '继续编辑',
            danger: true,
          })
        : true,
    actions: [
      { label: '关闭', kind: 'line' },
      {
        label: '保存',
        kind: 'primary',
        icon: 'save',
        onClick: async (close) => {
          const patch = {
            provider: draft.provider,
            baseUrl: draft.baseUrl,
            model: draft.model,
            temperature: draft.temperature,
            maxTokens: draft.maxTokens,
            contextLimit: draft.contextLimit,
            historyLimit: draft.historyLimit,
            reasoningEffort: draft.reasoningEffort,
            mock: draft.mock,
            prompts: draft.prompts,
          };
          if (draft.apiKey.trim()) patch.apiKey = draft.apiKey.trim();
          try {
            const next = await api.saveConfig(patch);
            snapshot = JSON.stringify(draft);
            toast('配置已保存', 'ok');
            if (onSaved) onSaved(next);
            close();
          } catch (err) {
            toast(err.message, 'error', 4200);
          }
        },
      },
    ],
  });
}

export default openDirectorSettings;
