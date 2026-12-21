/**
 * 首言 · 后端接口封装
 * 本地服务器（server/server.js）提供的最小 API。URL 前缀与字段是冻结契约。
 */

async function req(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new Error('无法连接到本地服务器，请确认「启动.cmd」还在运行。');
  }
  const text = await res.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`服务器返回了非 JSON 内容（${res.status}）：${text.slice(0, 120)}`);
    }
  }
  if (!res.ok || data.ok === false) throw new Error(data.error || `请求失败（HTTP ${res.status}）`);
  return data;
}

const postJSON = (url, body) =>
  req(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

export const api = {
  status: () => req('/api/status'),

  /** 一次性拿到存档列表 + 全部素材索引 */
  index: () => req('/api/index'),

  /* ------------------------------------------------------------ 故事存档 */
  listSaves: () => req('/api/saves').then((d) => d.saves),
  readSave: (id) => req(`/api/saves?id=${encodeURIComponent(id)}`),
  writeSave: (id, content, { create = false, overwrite = true } = {}) =>
    postJSON('/api/saves', { op: create ? 'create' : 'write', id, content, overwrite }),
  deleteSave: (id) => postJSON('/api/saves', { op: 'delete', id }),
  renameSave: (id, to) => postJSON('/api/saves', { op: 'rename', id, to }),

  /* -------------------------------------------------------------- 世界 */
  listWorlds: () => req('/api/worlds').then((d) => d.worlds),
  readWorld: (id) => req(`/api/worlds?id=${encodeURIComponent(id)}`),
  createWorld: (name, extra = {}) => postJSON('/api/worlds', { op: 'create', name, ...extra }),
  saveWorld: (id, world, lorebook) => postJSON('/api/worlds', { op: 'save', id, world, lorebook }),
  deleteWorld: (id) => postJSON('/api/worlds', { op: 'delete', id }),
  renameWorld: (id, to) => postJSON('/api/worlds', { op: 'rename', id, to }),

  /* -------------------------------------------------------------- 导演接口 */
  getConfig: () => req('/api/config').then((d) => d.config),
  saveConfig: (patch) => postJSON('/api/config', patch).then((d) => d.config),
  listModels: () => req('/api/models').then((d) => d.models || []),

  /** 把整包消息交给服务器，由服务器带着 API Key 去调模型 */
  chat: (payload) => postJSON('/api/director/chat', payload),

  /* ------------------------------------------------------------ 剧情日志 */
  readStory: (id) => req(`/api/story?id=${encodeURIComponent(id)}`).then((d) => d.story),
  appendRound: (id, round, summary, chatId) => postJSON('/api/story', { op: 'append', id, round, summary, chatId }),
  saveStory: (id, story) => postJSON('/api/story', { op: 'save', id, story }),
  clearStory: (id) => postJSON('/api/story', { op: 'clear', id }),

  /* ------------------------------------------------------- 剧情存档（多个） */
  listChats: (id) => req(`/api/chats?id=${encodeURIComponent(id)}`),
  readChat: (id, chatId) => req(`/api/chats?id=${encodeURIComponent(id)}&chatId=${encodeURIComponent(chatId)}`).then((d) => d.chat),
  newChat: (id, name) => postJSON('/api/chats', { op: 'new', id, name }),
  updateChat: (id, chatId, patch) => postJSON('/api/chats', { op: 'update', id, chatId, ...patch }),
  branchChat: (id, chatId, name) => postJSON('/api/chats', { op: 'branch', id, chatId, name }),
  activateChat: (id, chatId) => postJSON('/api/chats', { op: 'activate', id, chatId }),
  renameChat: (id, chatId, name) => postJSON('/api/chats', { op: 'rename', id, chatId, name }),
  deleteChat: (id, chatId) => postJSON('/api/chats', { op: 'delete', id, chatId }),

  /* -------------------------------------------------------------- 素材 */
  listAssets: (type = 'all') => req(`/api/assets?type=${encodeURIComponent(type)}`).then((d) => d.assets),
  deleteAsset: (type, name) => postJSON('/api/assets', { op: 'delete', type, name }),
  writeCard: (data, name, { overwrite = false } = {}) =>
    postJSON('/api/assets', { op: 'writeJSON', type: 'characters', name, data, overwrite }),
  writeText: (type, name, content, { overwrite = true } = {}) =>
    postJSON('/api/assets', { op: 'writeText', type, name, content, overwrite }),

  /** 上传一个文件（原始二进制），返回服务器最终使用的文件名 */
  async uploadAsset(type, file) {
    const url = `/api/assets/upload?type=${encodeURIComponent(type)}&name=${encodeURIComponent(file.name)}`;
    const res = await fetch(url, { method: 'POST', body: file });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`上传失败：${text.slice(0, 120)}`);
    }
    if (!res.ok || data.ok === false) throw new Error(data.error || `上传失败（HTTP ${res.status}）`);
    return data;
  },

  /* -------------------------------------------------------------- 插件 */
  listPlugins: () => req('/api/plugins').then((d) => d.plugins || []),
  setPlugins: (enabled) => postJSON('/api/plugins', { enabled }).then((d) => d.plugins || []),
};

export default api;
