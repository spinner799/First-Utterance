'use strict';

/**
 * 首言 · First Utterance —— 本地服务器
 * ------------------------------------------------------------
 * 零依赖：只使用 Node 内置模块（node:http / fs / path）。
 * 职责：
 *   1. 静态托管 web/ 目录（前端界面）
 *   2. 静态托管 assets/ 目录（立绘 / 角色卡 / 背景图 / 音频）
 *   3. 提供存档与素材的读写 API，数据以【纯文本文件】形式落盘，
 *      方便后续让「导演 LLM」直接读写。
 *
 * 启动： node server/server.js   （或双击项目根目录的 启动.cmd）
 */

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { PluginHost } = require('./plugins.js');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(ROOT, 'web');
const ASSETS_DIR = path.join(ROOT, 'assets');
const SAVES_DIR = path.join(ROOT, 'saves');
const WORLDS_DIR = path.join(ROOT, 'worlds');
const CONFIG_DIR = path.join(ROOT, 'config');
const CONFIG_FILE = path.join(CONFIG_DIR, 'director.json');

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const AUTO_OPEN = process.argv.includes('--open');
const MAX_UPLOAD = 64 * 1024 * 1024; // 64MB

/** 素材分类：目录 + 中文名 + 允许的扩展名（null = 不限） */
const ASSET_TYPES = {
  sprites: { dir: path.join(ASSETS_DIR, 'sprites'), label: '立绘', ext: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif'] },
  characters: { dir: path.join(ASSETS_DIR, 'characters'), label: '角色卡', ext: null },
  backgrounds: { dir: path.join(ASSETS_DIR, 'backgrounds'), label: '背景图', ext: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif'] },
  audio: { dir: path.join(ASSETS_DIR, 'audio'), label: '音频', ext: ['.mp3', '.ogg', '.wav', '.m4a', '.flac'] },
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.vns': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.woff2': 'font/woff2',
};

// ---------------------------------------------------------------- 工具函数

function ensureDirs() {
  const dirs = [WEB_DIR, SAVES_DIR, WORLDS_DIR, CONFIG_DIR, ...Object.values(ASSET_TYPES).map((t) => t.dir)];
  for (const d of dirs) fs.mkdirSync(d, { recursive: true });
}

/** 把用户提供的名字清理成安全的文件名（保留中文），空则返回 null */
function safeName(input) {
  let name = String(input == null ? '' : input).trim();
  if (!name) return null;
  name = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_'); // 非法字符
  name = name.replace(/^\.+/, '');                        // 防隐藏文件 / 上级目录
  name = name.replace(/\s+/g, ' ').trim();
  if (!name) return null;
  if (name.length > 120) {
    const ext = path.extname(name);
    name = name.slice(0, 120 - ext.length) + ext;
  }
  return name;
}

/** 存档文件名：<名字>.vns */
function saveFileName(input) {
  const name = safeName(input);
  if (!name) return null;
  return name.toLowerCase().endsWith('.vns') ? name : `${name}.vns`;
}

function mimeOf(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

function send(res, code, body, headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  res.writeHead(code, {
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(buf);
}

function sendJSON(res, code, obj) {
  send(res, code, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8' });
}

function readBody(req, limit = MAX_UPLOAD) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJSON(req) {
  const buf = await readBody(req, 32 * 1024 * 1024);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch (err) {
    throw Object.assign(new Error('JSON 解析失败：' + err.message), { status: 400 });
  }
}

/** 把相对路径安全地解析到 base 目录内，越界返回 null */
function resolveInside(base, relPath) {
  let rel;
  try {
    rel = decodeURIComponent(relPath);
  } catch {
    rel = relPath;
  }
  const abs = path.resolve(base, rel.replace(/^[/\\]+/, ''));
  const baseWithSep = base.endsWith(path.sep) ? base : base + path.sep;
  if (abs !== base && !abs.startsWith(baseWithSep)) return null;
  return abs;
}

async function statSafe(file) {
  try {
    return await fsp.stat(file);
  } catch {
    return null;
  }
}

// ------------------------------------------------------- 存档摘要（轻量解析）

/**
 * 从脚本文本里抽取元信息与统计数据。
 * 这里故意保持"轻量"：真正的解析由前端 engine/parser.js 负责，
 * 服务器只做列表展示需要的少量信息。
 */
function summarizeScript(text) {
  const meta = {};
  let commands = 0;
  let dialogues = 0;
  let inputs = 0;
  let choices = 0;
  const lines = String(text).split(/\r\n|\r|\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    if (line.startsWith('@')) {
      commands++;
      let m = /^@(?:meta|元信息)\s+([A-Za-z_]+)\s*[:：]\s*(.*)$/.exec(line);
      if (m) {
        meta[m[1].toLowerCase()] = m[2].trim();
        continue;
      }
      m = /^@(title|标题|author|作者|desc|description|简介)\s+(.*)$/.exec(line);
      if (m) {
        const key = { 标题: 'title', 作者: 'author', 简介: 'description' }[m[1]] || m[1].toLowerCase();
        meta[key] = (m[2] || '').trim().replace(/^["'“「]|["'”」]$/g, '');
        continue;
      }
      if (/^@(input|输入|玩家输入)\b/.test(line)) inputs++;
      if (/^@(choice|选择|选项)\b/.test(line)) choices++;
    } else {
      dialogues++;
    }
  }
  return { meta, commands, dialogues, inputs, choices, lines: lines.length };
}

// ------------------------------------------------------------------ 存档 API

async function listSaves() {
  const out = [];
  let entries = [];
  try {
    entries = await fsp.readdir(SAVES_DIR, { withFileTypes: true });
  } catch {
    entries = [];
  }
  for (const ent of entries) {
    if (!ent.isFile()) continue;
    if (ent.name.startsWith('.')) continue;
    if (path.extname(ent.name).toLowerCase() !== '.vns') continue;
    const full = path.join(SAVES_DIR, ent.name);
    const st = await statSafe(full);
    if (!st) continue;
    let summary = { meta: {}, commands: 0, dialogues: 0, inputs: 0, choices: 0, lines: 0 };
    try {
      const text = await fsp.readFile(full, 'utf8');
      summary = summarizeScript(text);
      summary.preview = text
        .split(/\r\n|\r|\n/)
        .find((l) => l.trim() && !l.trim().startsWith('@') && !l.trim().startsWith('#')) || '';
    } catch {
      /* 读不出来就只给文件信息 */
    }
    out.push({
      id: ent.name,
      file: ent.name,
      title: summary.meta.title || path.basename(ent.name, '.vns'),
      author: summary.meta.author || '',
      world: summary.meta.world || '',
      description: summary.meta.description || summary.meta.desc || '',
      size: st.size,
      mtime: st.mtimeMs,
      lines: summary.lines,
      commands: summary.commands,
      dialogues: summary.dialogues,
      inputs: summary.inputs,
      choices: summary.choices,
      preview: (summary.preview || '').slice(0, 60),
    });
  }
  out.sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'));
  return out;
}

async function handleSaves(req, res, url) {
  if (req.method === 'GET') {
    const id = url.searchParams.get('id');
    if (!id) return sendJSON(res, 200, { ok: true, saves: await listSaves() });
    const file = saveFileName(id);
    if (!file) return sendJSON(res, 400, { ok: false, error: '非法的存档名' });
    const full = resolveInside(SAVES_DIR, file);
    if (!full) return sendJSON(res, 400, { ok: false, error: '非法的存档名' });
    const st = await statSafe(full);
    if (!st) return sendJSON(res, 404, { ok: false, error: '存档不存在：' + file });
    const content = await fsp.readFile(full, 'utf8');
    return sendJSON(res, 200, { ok: true, id: file, content, mtime: st.mtimeMs, size: st.size });
  }

  if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: '不支持的请求方法' });

  const body = await readJSON(req);
  const op = body.op || 'write';

  if (op === 'delete') {
    const file = saveFileName(body.id);
    if (!file) return sendJSON(res, 400, { ok: false, error: '非法的存档名' });
    const full = resolveInside(SAVES_DIR, file);
    if (!full) return sendJSON(res, 400, { ok: false, error: '非法的存档名' });
    // 连着它的剧情记录与全部存档一起删掉，免得留下孤儿文件
    await fsp.rm(full, { force: true });
    await fsp.rm(resolveInside(SAVES_DIR, `${file}.story.json`), { force: true });
    await fsp.rm(resolveInside(SAVES_DIR, `${file}.chats.json`), { force: true });
    await fsp.rm(resolveInside(SAVES_DIR, `${file}.slots.json`), { force: true });
    return sendJSON(res, 200, { ok: true, deleted: file });
  }

  if (op === 'rename') {
    const from = saveFileName(body.id);
    const to = saveFileName(body.to || body.title);
    if (!from || !to) return sendJSON(res, 400, { ok: false, error: '非法的存档名' });
    const src = resolveInside(SAVES_DIR, from);
    const dst = resolveInside(SAVES_DIR, to);
    if (!src || !dst) return sendJSON(res, 400, { ok: false, error: '非法的存档名' });
    if (src === dst) return sendJSON(res, 200, { ok: true, id: to });
    if (await statSafe(dst)) return sendJSON(res, 409, { ok: false, error: '同名存档已存在：' + to });
    await fsp.rename(src, dst);
    return sendJSON(res, 200, { ok: true, id: to });
  }

  // create / write
  const file = saveFileName(body.id || body.title);
  if (!file) return sendJSON(res, 400, { ok: false, error: '请提供存档名' });
  const full = resolveInside(SAVES_DIR, file);
  if (!full) return sendJSON(res, 400, { ok: false, error: '非法的存档名' });
  const exists = !!(await statSafe(full));
  if (op === 'create' && exists && !body.overwrite) {
    return sendJSON(res, 409, { ok: false, error: '同名存档已存在：' + file });
  }
  const content = typeof body.content === 'string' ? body.content : '';
  await fsp.writeFile(full, content, 'utf8');
  return sendJSON(res, 200, { ok: true, id: file, created: !exists, size: Buffer.byteLength(content, 'utf8') });
}

// ------------------------------------------------------------------ 世界 API

/**
 * 一个「世界」= worlds/<名字>/ 目录，里面两个文件：
 *   world.json     世界定义：名称、简介、上下文设置、可用素材与角色清单、状态栏栏目
 *   lorebook.json  世界书：一堆词条（标题 / 触发词 / 描述）
 */
const WORLD_FILES = { world: 'world.json', lorebook: 'lorebook.json' };

function emptyWorld(name) {
  return {
    id: name,
    name,
    description: '',
    settings: {
      scanDepth: 12,          // 扫描最近多少条演出记录
      recursionEnabled: true, // 是否允许「词条描述里出现的关键词」再触发别的词条
      recursionDepth: 2,      // 递归层数上限
      budget: 4000,           // 一次注入的字符预算（粗估 token 用）
      caseSensitive: false,
    },
    resources: { mode: 'all', backgrounds: [], sprites: [], audio: [] },
    characters: { mode: 'all', cards: [] },
    /* 状态栏：模型每轮必须完整输出的那几栏 */
    statusBar: { enabled: false, title: '状态', fields: [] },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function emptyLorebook() {
  return { entries: [] };
}

async function readJSONFile(file, fallback) {
  try {
    const text = await fsp.readFile(file, 'utf8');
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

async function worldDir(id) {
  const safe = safeName(id);
  if (!safe) return null;
  const dir = resolveInside(WORLDS_DIR, safe);
  if (!dir) return null;
  return { safe, dir };
}

async function listWorlds() {
  let entries = [];
  try {
    entries = await fsp.readdir(WORLDS_DIR, { withFileTypes: true });
  } catch {
    entries = [];
  }
  const out = [];
  for (const ent of entries) {
    if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
    const dir = path.join(WORLDS_DIR, ent.name);
    const world = await readJSONFile(path.join(dir, WORLD_FILES.world), null);
    if (!world) continue;
    const lorebook = await readJSONFile(path.join(dir, WORLD_FILES.lorebook), emptyLorebook());
    const st = await statSafe(path.join(dir, WORLD_FILES.world));
    const res = world.resources || {};
    const cast = world.characters || {};
    out.push({
      id: ent.name,
      name: world.name || ent.name,
      description: world.description || '',
      updatedAt: Math.round(world.updatedAt || (st ? st.mtimeMs : 0)),
      entries: Array.isArray(lorebook.entries) ? lorebook.entries.length : 0,
      enabledEntries: Array.isArray(lorebook.entries) ? lorebook.entries.filter((e) => e.enabled !== false).length : 0,
      resources:
        res.mode === 'list'
          ? (res.backgrounds || []).length + (res.sprites || []).length + (res.audio || []).length
          : -1, // -1 = 全库可用
      cast: cast.mode === 'list' ? (cast.cards || []).length : -1,
    });
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
  return out;
}

async function handleWorlds(req, res, url) {
  if (req.method === 'GET') {
    const id = url.searchParams.get('id');
    if (!id) return sendJSON(res, 200, { ok: true, worlds: await listWorlds() });

    const target = await worldDir(id);
    if (!target) return sendJSON(res, 400, { ok: false, error: '非法的世界名' });
    const st = await statSafe(target.dir);
    if (!st) return sendJSON(res, 404, { ok: false, error: '世界不存在：' + target.safe });

    const world = (await readJSONFile(path.join(target.dir, WORLD_FILES.world), null)) || emptyWorld(target.safe);
    const lorebook = (await readJSONFile(path.join(target.dir, WORLD_FILES.lorebook), emptyLorebook())) || emptyLorebook();
    return sendJSON(res, 200, { ok: true, id: target.safe, world, lorebook });
  }

  if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: '不支持的请求方法' });
  const body = await readJSON(req);
  const op = body.op || 'save';

  if (op === 'create') {
    const target = await worldDir(body.name || body.id);
    if (!target) return sendJSON(res, 400, { ok: false, error: '请提供世界名' });
    if (await statSafe(target.dir)) return sendJSON(res, 409, { ok: false, error: '同名世界已存在：' + target.safe });
    await fsp.mkdir(target.dir, { recursive: true });
    const world = Object.assign(emptyWorld(target.safe), body.world || {});
    world.id = target.safe;
    world.name = world.name || target.safe;
    world.createdAt = Date.now();
    world.updatedAt = Date.now();
    await fsp.writeFile(path.join(target.dir, WORLD_FILES.world), JSON.stringify(world, null, 2), 'utf8');
    await fsp.writeFile(
      path.join(target.dir, WORLD_FILES.lorebook),
      JSON.stringify(body.lorebook || emptyLorebook(), null, 2),
      'utf8'
    );
    return sendJSON(res, 200, { ok: true, id: target.safe, world });
  }

  if (op === 'delete') {
    const target = await worldDir(body.id);
    if (!target) return sendJSON(res, 400, { ok: false, error: '非法的世界名' });
    await fsp.rm(target.dir, { recursive: true, force: true });
    return sendJSON(res, 200, { ok: true, deleted: target.safe });
  }

  if (op === 'save') {
    const target = await worldDir(body.id);
    if (!target) return sendJSON(res, 400, { ok: false, error: '非法的世界名' });
    if (!(await statSafe(target.dir))) return sendJSON(res, 404, { ok: false, error: '世界不存在：' + target.safe });
    const world = Object.assign({}, body.world || {});
    world.id = target.safe;
    world.name = world.name || target.safe;
    world.updatedAt = Date.now();
    await fsp.writeFile(path.join(target.dir, WORLD_FILES.world), JSON.stringify(world, null, 2), 'utf8');
    if (body.lorebook) {
      await fsp.writeFile(path.join(target.dir, WORLD_FILES.lorebook), JSON.stringify(body.lorebook, null, 2), 'utf8');
    }
    return sendJSON(res, 200, { ok: true, id: target.safe });
  }

  if (op === 'rename') {
    const from = await worldDir(body.id);
    const to = await worldDir(body.to || body.name);
    if (!from || !to) return sendJSON(res, 400, { ok: false, error: '非法的世界名' });
    if (from.dir === to.dir) return sendJSON(res, 200, { ok: true, id: to.safe });
    if (await statSafe(to.dir)) return sendJSON(res, 409, { ok: false, error: '同名世界已存在：' + to.safe });
    await fsp.rename(from.dir, to.dir);
    const world = (await readJSONFile(path.join(to.dir, WORLD_FILES.world), null)) || emptyWorld(to.safe);
    world.id = to.safe;
    world.name = body.name || to.safe;
    world.updatedAt = Date.now();
    await fsp.writeFile(path.join(to.dir, WORLD_FILES.world), JSON.stringify(world, null, 2), 'utf8');
    return sendJSON(res, 200, { ok: true, id: to.safe });
  }

  return sendJSON(res, 400, { ok: false, error: '未知的操作：' + op });
}

// ------------------------------------------------------- 导演接口（LLM 代理）

/**
 * 配置存在 config/director.json。
 * API Key 只在服务器端出现，永远不会回传给浏览器。
 *
 * 默认值对齐 DeepSeek 当前公开规格（上下文 1M / 输出最大 384K）。
 */
const DEEPSEEK_LIMITS = {
  contextLimit: 1000000, // 1M
  maxOutput: 393216, // 384K
};

const DEFAULT_CONFIG = {
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com',
  apiKey: '',
  model: 'deepseek-flash',
  temperature: 1.0,
  maxTokens: 16384, // 单次输出上限（注意：开启思考模式时，推理过程也占用这个额度）
  contextLimit: DEEPSEEK_LIMITS.contextLimit, // 请求体量守卫用的上下文上限
  historyLimit: 6, // 保留最近几轮完整对话，更早的折叠成梗概
  reasoningEffort: '', // '' = 用服务端默认；none / low / high / max
  mock: false,
  prompts: { system: '', behavior: '', outputFormat: '', statusBar: '', cheatsheet: '', stage: '', contextTemplate: '' },
};

const REASONING_EFFORTS = ['', 'none', 'low', 'high', 'max'];

async function readConfig() {
  const stored = await readJSONFile(CONFIG_FILE, null);
  return Object.assign({}, DEFAULT_CONFIG, stored || {}, {
    prompts: Object.assign({}, DEFAULT_CONFIG.prompts, (stored && stored.prompts) || {}),
  });
}

function publicConfig(cfg) {
  const key = String(cfg.apiKey || '');
  return {
    provider: cfg.provider,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    temperature: cfg.temperature,
    maxTokens: cfg.maxTokens,
    contextLimit: cfg.contextLimit,
    historyLimit: cfg.historyLimit,
    reasoningEffort: cfg.reasoningEffort || '',
    mock: !!cfg.mock,
    apiKeySet: key.length > 0,
    apiKeyTail: key ? key.slice(-4) : '',
    limits: DEEPSEEK_LIMITS,
    prompts: cfg.prompts,
  };
}

async function handleConfig(req, res) {
  if (req.method === 'GET') {
    const cfg = await readConfig();
    return sendJSON(res, 200, { ok: true, config: publicConfig(cfg) });
  }
  if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: '不支持的请求方法' });

  const body = await readJSON(req);
  const cfg = await readConfig();

  for (const key of ['provider', 'baseUrl', 'model']) {
    if (typeof body[key] === 'string' && body[key].trim()) cfg[key] = body[key].trim();
  }
  if (Number.isFinite(Number(body.temperature))) cfg.temperature = Math.max(0, Math.min(2, Number(body.temperature)));
  // 输出长度：对齐模型上限（DeepSeek 当前 384K）
  if (Number.isFinite(Number(body.maxTokens))) {
    cfg.maxTokens = Math.max(1, Math.min(DEEPSEEK_LIMITS.maxOutput, Math.round(Number(body.maxTokens))));
  }
  // 上下文上限：请求体量守卫用
  if (Number.isFinite(Number(body.contextLimit))) {
    cfg.contextLimit = Math.max(4096, Math.min(2000000, Math.round(Number(body.contextLimit))));
  }
  if (Number.isFinite(Number(body.historyLimit))) {
    cfg.historyLimit = Math.max(0, Math.min(200, Math.round(Number(body.historyLimit))));
  }
  if (typeof body.reasoningEffort === 'string' && REASONING_EFFORTS.includes(body.reasoningEffort)) {
    cfg.reasoningEffort = body.reasoningEffort;
  }
  if (typeof body.mock === 'boolean') cfg.mock = body.mock;
  if (body.prompts && typeof body.prompts === 'object') {
    cfg.prompts = Object.assign({}, cfg.prompts, body.prompts);
  }
  // apiKey：不传 = 不动；传空字符串 = 清除；传内容 = 更新
  if (typeof body.apiKey === 'string') cfg.apiKey = body.apiKey.trim();

  await fsp.writeFile(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
  return sendJSON(res, 200, { ok: true, config: publicConfig(cfg) });
}

/** 没有 API Key 时用的本地模拟导演：把整条链路跑通，方便先试流程 */
function mockDirector(body) {
  const hints = body.mockHints || {};
  const speakers = Array.isArray(hints.speakers) && hints.speakers.length ? hints.speakers : ['旁白'];
  const sprites = Array.isArray(hints.sprites) ? hints.sprites : [];
  const who = speakers[0];
  const round = Math.max(1, Number(hints.round) || 1);
  const lastUser = [...(body.messages || [])].reverse().find((m) => m.role === 'user');
  const action = (lastUser && lastUser.content ? String(lastUser.content) : '').slice(0, 60);
  const spriteLine = sprites.length ? `@show ${sprites[0]} at center\n` : '';

  // 每一段的措辞都不同，并且带序号 —— 免得看起来像「卡住了」
  const beats = [
    '风从窗缝里挤进来，把桌角的一张纸吹到地上。他弯腰把它捡起来，看了一眼，又放回原处。',
    '外面有人跑过走廊，脚步声由远及近，又远了。屋子里安静了一拍。',
    '光线挪了半寸，落在桌面上，把两个人都照了进去。',
    '远处传来一声钟响，谁也没有立刻说话。',
    '杯子里的水面轻轻晃了一下，又平了。',
  ];
  const beat = beats[(round - 1) % beats.length];

  const narration = [
    `（这是本地模拟生成的示例，第 ${round} 段 —— 没有真的调用模型。）`,
    '',
    `对方听完了那句「${action}」，没有立刻回答。`,
    beat,
    '「……我知道了。」他说。这句话说得比想象中轻。',
    '',
    '接下来该你决定了。',
  ].join('\n');

  const script = [spriteLine + `${who}：……我知道了。（模拟 · 第 ${round} 段）`, '@wait 400', `旁白：${beat}`, '@wait 300', '@input 你打算怎么做？ var:行动']
    .filter(Boolean)
    .join('\n');

  /* 模拟模式也要给状态栏 —— 否则绑了状态栏的世界在模拟下永远是空的 */
  const status = [
    '时间：模拟历 1 年 1 月 1 日 08:00',
    `当前位置：模拟场景 · 第 ${round} 处`,
    '身体状态：正常',
    '随身金钱：0',
  ].join('\n');

  return `<自然文本>\n${narration}\n</自然文本>\n<剧本文本>\n${script}\n</剧本文本>\n<状态栏>\n${status}\n</状态栏>`;
}

async function handleDirectorChat(req, res) {
  if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: '请使用 POST' });
  const body = await readJSON(req);
  const cfg = await readConfig();

  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (!messages.length) return sendJSON(res, 400, { ok: false, error: '缺少 messages' });

  const started = Date.now();

  // 模拟模式，或者干脆还没配 Key
  if (cfg.mock || !cfg.apiKey) {
    if (!cfg.mock && !cfg.apiKey) {
      return sendJSON(res, 400, {
        ok: false,
        error: '还没有配置 API Key。到「导演接口」里填一个 DeepSeek 的 Key，或者打开「模拟模式」先把流程跑通。',
        code: 'NO_API_KEY',
      });
    }
    const raw = mockDirector(body);
    return sendJSON(res, 200, {
      ok: true,
      mock: true,
      raw,
      model: 'mock-director',
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      elapsed: Date.now() - started,
    });
  }

  const baseUrl = String(cfg.baseUrl || '').replace(/\/+$/, '');
  const url = `${baseUrl}/chat/completions`;
  const reasoningEffort =
    typeof body.reasoningEffort === 'string' && REASONING_EFFORTS.includes(body.reasoningEffort)
      ? body.reasoningEffort
      : cfg.reasoningEffort || '';
  const payload = {
    model: body.model || cfg.model,
    messages,
    temperature: Number.isFinite(Number(body.temperature)) ? Number(body.temperature) : cfg.temperature,
    max_tokens: Number.isFinite(Number(body.maxTokens)) ? Number(body.maxTokens) : cfg.maxTokens,
    stream: false,
  };
  // 思考模式：none 关掉推理，low/high/max 逐级加大（不传则用服务端默认）
  if (reasoningEffort) payload.reasoning_effort = reasoningEffort;

  let upstream;
  try {
    upstream = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(180000),
    });
  } catch (err) {
    return sendJSON(res, 502, {
      ok: false,
      error: `连不上模型接口（${url}）：${err.message}`,
      code: 'UPSTREAM_UNREACHABLE',
    });
  }

  const text = await upstream.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* 保持 null */
  }

  if (!upstream.ok || !data) {
    const msg = (data && (data.error?.message || data.message)) || text.slice(0, 400) || `HTTP ${upstream.status}`;
    return sendJSON(res, 502, { ok: false, error: `模型接口返回错误：${msg}`, code: 'UPSTREAM_ERROR', status: upstream.status });
  }

  const choice = (data.choices || [])[0] || {};
  const raw = (choice.message && choice.message.content) || '';
  return sendJSON(res, 200, {
    ok: true,
    mock: false,
    raw,
    reasoning: (choice.message && choice.message.reasoning_content) || '',
    finishReason: choice.finish_reason || '',
    model: data.model || payload.model,
    usage: data.usage || null,
    elapsed: Date.now() - started,
  });
}

// ----------------------------------------------------- 剧情存档（多存档位）

/**
 * 一个剧情可以有多个存档，就像一张角色卡可以开很多个对话。
 * 存在 saves/<存档名>.vns.chats.json：
 *   { activeId, chats: [{ id, name, at, summary, rounds, vars }] }
 *
 * 「当前正在玩的那一条」= activeId 指向的那个存档。
 * 老的单线文件 <存档名>.vns.story.json 会在第一次读取时自动迁移成一个存档。
 */
async function chatsPath(id) {
  const file = saveFileName(id);
  if (!file) return null;
  return resolveInside(SAVES_DIR, `${file}.chats.json`);
}

function newChatId() {
  return `chat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

async function readChats(id) {
  const full = await chatsPath(id);
  if (!full) return null;
  let data = await readJSONFile(full, null);
  if (!data || !Array.isArray(data.chats)) {
    // 迁移：把老的单线剧情记录收成一个存档
    const legacy = await readJSONFile(await storyPath(id), null);
    data = { activeId: null, chats: [] };
    if (legacy && Array.isArray(legacy.rounds) && legacy.rounds.length) {
      const chat = {
        id: newChatId(),
        name: '存档 1',
        at: Date.now(),
        summary: legacy.summary || '',
        rounds: legacy.rounds,
        vars: {},
      };
      data.chats.push(chat);
      data.activeId = chat.id;
    }
    await fsp.writeFile(full, JSON.stringify(data, null, 2), 'utf8');
  }
  if (!data.activeId && data.chats.length) data.activeId = data.chats[0].id;
  return { path: full, data };
}

async function writeChats(full, data) {
  await fsp.writeFile(full, JSON.stringify(data, null, 2), 'utf8');
}

function findChat(data, chatId) {
  if (!chatId) return data.chats.find((c) => c.id === data.activeId) || null;
  return data.chats.find((c) => c.id === chatId) || null;
}

/** 列表用的轻量视图：不带 rounds */
function chatBrief(chat) {
  return {
    id: chat.id,
    name: chat.name,
    at: chat.at,
    roundCount: Array.isArray(chat.rounds) ? chat.rounds.length : 0,
    summaryTail: String(chat.summary || '').slice(-80),
    vars: chat.vars || {},
  };
}

async function handleChats(req, res, url) {
  const id = req.method === 'GET' ? url.searchParams.get('id') : null;
  if (req.method === 'GET') {
    const loaded = await readChats(id);
    if (!loaded) return sendJSON(res, 400, { ok: false, error: '非法的存档名' });
    const { data } = loaded;
    const chatId = url.searchParams.get('chatId');
    if (chatId) {
      const chat = findChat(data, chatId);
      if (!chat) return sendJSON(res, 404, { ok: false, error: '找不到这个存档' });
      return sendJSON(res, 200, { ok: true, chat });
    }
    return sendJSON(res, 200, { ok: true, activeId: data.activeId, chats: data.chats.map(chatBrief) });
  }

  if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: '不支持的请求方法' });
  const body = await readJSON(req);
  const loaded = await readChats(body.id);
  if (!loaded) return sendJSON(res, 400, { ok: false, error: '非法的存档名' });
  const { path: full, data } = loaded;
  const op = body.op || 'update';

  if (op === 'new') {
    const chat = {
      id: newChatId(),
      name: (body.name && String(body.name).trim()) || `存档 ${data.chats.length + 1}`,
      at: Date.now(),
      summary: '',
      rounds: [],
      vars: {},
    };
    data.chats.push(chat);
    data.activeId = chat.id;
    await writeChats(full, data);
    return sendJSON(res, 200, { ok: true, chat: chatBrief(chat), chats: data.chats.map(chatBrief) });
  }

  if (op === 'update') {
    const chat = findChat(data, body.chatId);
    if (!chat) return sendJSON(res, 404, { ok: false, error: '找不到这个存档' });
    if (Array.isArray(body.rounds)) chat.rounds = body.rounds;
    if (typeof body.summary === 'string') chat.summary = body.summary;
    if (body.vars && typeof body.vars === 'object') chat.vars = body.vars;
    if (typeof body.name === 'string' && body.name.trim()) chat.name = body.name.trim();
    chat.at = Date.now();
    data.activeId = chat.id;
    await writeChats(full, data);
    return sendJSON(res, 200, { ok: true, chat: chatBrief(chat) });
  }

  if (op === 'branch') {
    const src = findChat(data, body.chatId);
    if (!src) return sendJSON(res, 404, { ok: false, error: '找不到要分叉的存档' });
    const chat = {
      id: newChatId(),
      name: (body.name && String(body.name).trim()) || `${src.name} · 分支`,
      at: Date.now(),
      summary: src.summary || '',
      rounds: JSON.parse(JSON.stringify(src.rounds || [])),
      vars: Object.assign({}, src.vars || {}),
    };
    data.chats.push(chat);
    data.activeId = chat.id;
    await writeChats(full, data);
    return sendJSON(res, 200, { ok: true, chat: chatBrief(chat), chats: data.chats.map(chatBrief) });
  }

  if (op === 'activate') {
    const chat = findChat(data, body.chatId);
    if (!chat) return sendJSON(res, 404, { ok: false, error: '找不到这个存档' });
    data.activeId = chat.id;
    await writeChats(full, data);
    return sendJSON(res, 200, { ok: true, activeId: data.activeId });
  }

  if (op === 'rename') {
    const chat = findChat(data, body.chatId);
    if (!chat) return sendJSON(res, 404, { ok: false, error: '找不到这个存档' });
    chat.name = String(body.name || chat.name).trim() || chat.name;
    await writeChats(full, data);
    return sendJSON(res, 200, { ok: true, chats: data.chats.map(chatBrief) });
  }

  if (op === 'delete') {
    data.chats = data.chats.filter((c) => c.id !== body.chatId);
    if (!data.chats.some((c) => c.id === data.activeId)) data.activeId = data.chats[0] ? data.chats[0].id : null;
    await writeChats(full, data);
    return sendJSON(res, 200, { ok: true, activeId: data.activeId, chats: data.chats.map(chatBrief) });
  }

  return sendJSON(res, 400, { ok: false, error: '未知的操作：' + op });
}

// ------------------------------------------------------- 剧情日志（梗概 + 轮次）

/**
 * /api/story 现在读写的是「当前激活的那个存档」。
 * 这样播放器原有的 append 流程一行都不用改。
 */
async function readStoryData(id) {
  const loaded = await readChats(id);
  if (!loaded) return { data: null, chat: null };
  const chat = findChat(loaded.data, null);
  return { data: loaded, chat };
}

async function handleStory(req, res, url) {
  if (req.method === 'GET') {
    const id = url.searchParams.get('id');
    const { data, chat } = await readStoryData(id);
    if (!data) return sendJSON(res, 400, { ok: false, error: '非法的存档名' });
    return sendJSON(res, 200, {
      ok: true,
      id,
      chatId: chat ? chat.id : null,
      story: chat ? { summary: chat.summary || '', rounds: chat.rounds || [] } : { summary: '', rounds: [] },
    });
  }
  if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: '不支持的请求方法' });

  const body = await readJSON(req);
  const loaded = await readChats(body.id);
  if (!loaded) return sendJSON(res, 400, { ok: false, error: '非法的存档名' });
  const { path: full, data } = loaded;
  let chat = findChat(data, body.chatId);
  if (!chat) {
    chat = { id: newChatId(), name: `存档 ${data.chats.length + 1}`, at: Date.now(), summary: '', rounds: [], vars: {} };
    data.chats.push(chat);
  }
  data.activeId = chat.id;

  const op = body.op || 'save';
  if (op === 'append') {
    const round = Object.assign({ at: Date.now() }, body.round || {});
    round.n = (chat.rounds || []).length + 1;
    chat.rounds = chat.rounds || [];
    chat.rounds.push(round);
    if (typeof body.summary === 'string') chat.summary = body.summary;
  } else if (op === 'save') {
    const next = Object.assign({ summary: '', rounds: [] }, body.story || {});
    chat.summary = next.summary;
    chat.rounds = next.rounds;
  } else if (op === 'clear') {
    chat.summary = '';
    chat.rounds = [];
  } else {
    return sendJSON(res, 400, { ok: false, error: '未知的操作：' + op });
  }
  chat.at = Date.now();
  await writeChats(full, data);
  return sendJSON(res, 200, {
    ok: true,
    chatId: chat.id,
    story: { summary: chat.summary, rounds: chat.rounds },
  });
}

/** 老的单线剧情文件。现在只用于一次性迁移进 chats.json。 */
async function storyPath(id) {
  const file = saveFileName(id);
  if (!file) return null;
  return resolveInside(SAVES_DIR, `${file}.story.json`);
}

// ------------------------------------------------------------------ 素材 API

async function listAssets(type) {
  const conf = ASSET_TYPES[type];
  if (!conf) return null;
  let entries = [];
  try {
    entries = await fsp.readdir(conf.dir, { withFileTypes: true });
  } catch {
    entries = [];
  }
  const out = [];
  for (const ent of entries) {
    if (!ent.isFile() || ent.name.startsWith('.')) continue;
    const st = await statSafe(path.join(conf.dir, ent.name));
    if (!st) continue;
    out.push({
      name: ent.name,
      ext: path.extname(ent.name).toLowerCase(),
      size: st.size,
      mtime: st.mtimeMs,
      url: `/assets/${type}/${encodeURIComponent(ent.name)}`,
    });
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
  return out;
}

async function listCharactersWithData() {
  const files = (await listAssets('characters')) || [];
  const cards = [];
  for (const f of files) {
    const card = { name: f.name, ext: f.ext, size: f.size, mtime: f.mtime, url: f.url };
    if (f.ext === '.json') {
      try {
        const raw = await fsp.readFile(path.join(ASSET_TYPES.characters.dir, f.name), 'utf8');
        const data = JSON.parse(raw);
        card.data = data;
        card.id = data.id || path.basename(f.name, '.json');
        card.displayName = data.name || card.id;
        card.color = data.color || '';
        card.tags = Array.isArray(data.tags) ? data.tags : [];
        card.description = data.description || data.desc || '';
        card.emotions = data.sprites && typeof data.sprites === 'object' ? Object.keys(data.sprites) : [];
      } catch (err) {
        card.error = 'JSON 解析失败：' + err.message;
      }
    }
    cards.push(card);
  }
  return cards;
}

async function handleAssets(req, res, url) {
  if (req.method === 'GET') {
    const type = url.searchParams.get('type') || 'all';
    if (type === 'all') {
      const all = {};
      for (const key of Object.keys(ASSET_TYPES)) all[key] = await listAssets(key);
      all.characters = await listCharactersWithData();
      return sendJSON(res, 200, { ok: true, assets: all });
    }
    if (type === 'characters') {
      return sendJSON(res, 200, { ok: true, assets: await listCharactersWithData() });
    }
    const list = await listAssets(type);
    if (!list) return sendJSON(res, 400, { ok: false, error: '未知的素材分类：' + type });
    return sendJSON(res, 200, { ok: true, assets: list });
  }

  if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: '不支持的请求方法' });
  const body = await readJSON(req);
  const op = body.op || 'delete';

  if (op === 'delete') {
    const conf = ASSET_TYPES[body.type];
    if (!conf) return sendJSON(res, 400, { ok: false, error: '未知的素材分类' });
    const name = safeName(body.name);
    if (!name) return sendJSON(res, 400, { ok: false, error: '非法文件名' });
    const full = resolveInside(conf.dir, name);
    if (!full) return sendJSON(res, 400, { ok: false, error: '非法文件名' });
    await fsp.rm(full, { force: true });
    return sendJSON(res, 200, { ok: true, deleted: name });
  }

  if (op === 'writeText' || op === 'writeJSON') {
    const conf = ASSET_TYPES[body.type];
    if (!conf) return sendJSON(res, 400, { ok: false, error: '未知的素材分类' });
    let name = safeName(body.name);
    if (!name) return sendJSON(res, 400, { ok: false, error: '请提供文件名' });
    if (op === 'writeJSON' && !name.toLowerCase().endsWith('.json')) name += '.json';
    const full = resolveInside(conf.dir, name);
    if (!full) return sendJSON(res, 400, { ok: false, error: '非法文件名' });
    if (op === 'writeJSON' && (await statSafe(full)) && !body.overwrite) {
      return sendJSON(res, 409, { ok: false, error: '同名角色卡已存在：' + name });
    }
    const content = op === 'writeJSON' ? JSON.stringify(body.data || {}, null, 2) : String(body.content || '');
    await fsp.writeFile(full, content, 'utf8');
    return sendJSON(res, 200, { ok: true, name, url: `/assets/${body.type}/${encodeURIComponent(name)}` });
  }

  return sendJSON(res, 400, { ok: false, error: '未知的操作：' + op });
}

/** 二进制上传：POST /api/assets/upload?type=sprites&name=xxx.png，body 为原始文件内容 */
async function handleUpload(req, res, url) {
  const type = url.searchParams.get('type');
  const conf = ASSET_TYPES[type];
  if (!conf) return sendJSON(res, 400, { ok: false, error: '未知的素材分类：' + type });
  let name = safeName(url.searchParams.get('name'));
  if (!name) return sendJSON(res, 400, { ok: false, error: '请提供文件名（?name=）' });
  if (conf.ext && conf.ext.length) {
    const ext = path.extname(name).toLowerCase();
    if (!ext) return sendJSON(res, 400, { ok: false, error: '文件名缺少扩展名' });
    if (!conf.ext.includes(ext)) {
      return sendJSON(res, 400, { ok: false, error: `${conf.label}不支持 ${ext} 格式` });
    }
  }
  const full = resolveInside(conf.dir, name);
  if (!full) return sendJSON(res, 400, { ok: false, error: '非法文件名' });
  const buf = await readBody(req);
  if (!buf.length) return sendJSON(res, 400, { ok: false, error: '文件内容为空' });
  const overwrite = url.searchParams.get('overwrite') === '1';
  if ((await statSafe(full)) && !overwrite) {
    // 自动重命名： name(2).png
    const ext = path.extname(name);
    const stem = path.basename(name, ext);
    let i = 2;
    let candidate = `${stem}(${i})${ext}`;
    while (await statSafe(path.join(conf.dir, candidate))) {
      i++;
      candidate = `${stem}(${i})${ext}`;
    }
    name = candidate;
  }
  await fsp.writeFile(path.join(conf.dir, name), buf);
  return sendJSON(res, 200, {
    ok: true,
    name,
    size: buf.length,
    url: `/assets/${type}/${encodeURIComponent(name)}`,
  });
}

// ---------------------------------------------------------------- 静态文件

async function serveStatic(res, absPath, { spa = false } = {}) {
  let st = await statSafe(absPath);
  if (st && st.isDirectory()) {
    absPath = path.join(absPath, 'index.html');
    st = await statSafe(absPath);
  }
  if (!st || !st.isFile()) {
    if (spa) return serveStatic(res, path.join(WEB_DIR, 'index.html'));
    return send(res, 404, '404 Not Found: ' + absPath, { 'Content-Type': 'text/plain; charset=utf-8' });
  }
  const stream = fs.createReadStream(absPath);
  res.writeHead(200, {
    'Content-Type': mimeOf(absPath),
    'Content-Length': st.size,
    'Cache-Control': 'no-store',
  });
  stream.pipe(res);
}

// ------------------------------------------------------------------- 服务器

/* 插件宿主：扫 plugins/ 目录、按 config/plugins.json 决定启用哪些。
   把主服务的一批工具递进去，插件就不用各写一套 IO。 */
const pluginHost = new PluginHost({
  root: ROOT,
  helpers: { sendJSON, send, readBody, readJSON, serveStatic, resolveInside, ROOT, root: ROOT },
});
/* 插件是异步加载的（动态 import）：加载完再开监听，免得界面首屏问 /api/plugins 时还没就绪 */

const server = http.createServer(async (req, res) => {
  {
    const url = new URL(req.url, `http://${req.headers.host || HOST}`);
    if (url.pathname === '/api/plugins') {
      if (req.method === 'POST') {
        const body = await readJSON(req);
        pluginHost.writeEnabled(Array.isArray(body.enabled) ? body.enabled : []);
        await pluginHost.load();
        return sendJSON(res, 200, { ok: true, plugins: pluginHost.list() });
      }
      return sendJSON(res, 200, { ok: true, plugins: pluginHost.list() });
    }
    if (url.pathname.startsWith('/api/plugin/') || url.pathname.startsWith('/plugins/')) {
      const handled = await pluginHost.handle(req, res, url);
      if (handled) return;
    }

    /*
     * 存档自己的生成物（原创立绘）。
     *
     * /saves-asset/<存档标题>.sprites/... 里只允许读 `.png` 之类的图片，
     * 而且只能读**这个存档自己的**那一个目录 —— 不让它退化成
     * 「能读整个 saves/」的洞（那里有 .vns 和 .chats.json，是玩家的东西）。
     */
    if (url.pathname.startsWith('/saves-asset/')) {
      const rest = decodeURIComponent(url.pathname.slice('/saves-asset/'.length));
      const slash = rest.indexOf('/');
      if (slash < 0) return send(res, 404, 'not found');
      const saveName = rest.slice(0, slash);
      const fileName = rest.slice(slash + 1);
      if (!/\.sprites$/.test(saveName) || /[\\/]|\.\./.test(fileName)) return send(res, 404, 'not found');
      if (!/\.(png|webp|jpe?g|svg)$/i.test(fileName)) return send(res, 404, 'not found');
      const abs = path.resolve(SAVES_DIR, saveName, fileName);
      const base = path.resolve(SAVES_DIR, saveName);
      if (!abs.startsWith(base + path.sep)) return send(res, 404, 'not found');
      if (!fs.existsSync(abs)) return send(res, 404, 'not found');
      const type = fileName.toLowerCase().endsWith('.png') ? 'image/png'
        : fileName.toLowerCase().endsWith('.webp') ? 'image/webp'
          : fileName.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : 'image/jpeg';
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      return fs.createReadStream(abs).pipe(res);
    }
  }
  const url = new URL(req.url, `http://${req.headers.host || HOST}`);
  const pathname = url.pathname;
  try {
    // ---- API
    if (pathname === '/api/status') {
      return sendJSON(res, 200, {
        ok: true,
        app: '首言 · First Utterance',
        version: '0.1.0',
        root: ROOT,
        dirs: { saves: SAVES_DIR, assets: ASSETS_DIR },
        time: Date.now(),
      });
    }
    if (pathname === '/api/index') {
      const assets = {};
      for (const key of Object.keys(ASSET_TYPES)) assets[key] = await listAssets(key);
      assets.characters = await listCharactersWithData();
      return sendJSON(res, 200, { ok: true, saves: await listSaves(), assets, worlds: await listWorlds() });
    }
    if (pathname === '/api/saves') return await handleSaves(req, res, url);
    if (pathname === '/api/worlds') return await handleWorlds(req, res, url);
    if (pathname === '/api/config') return await handleConfig(req, res);
    if (pathname === '/api/director/chat') return await handleDirectorChat(req, res);
    if (pathname === '/api/story') return await handleStory(req, res, url);
    if (pathname === '/api/chats') return await handleChats(req, res, url);
    if (pathname === '/api/assets/upload') {
      if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, error: '请使用 POST' });
      return await handleUpload(req, res, url);
    }
    if (pathname === '/api/assets') return await handleAssets(req, res, url);
    if (pathname.startsWith('/api/')) {
      return sendJSON(res, 404, { ok: false, error: '未知接口：' + pathname });
    }

    // ---- 素材静态文件
    if (pathname.startsWith('/assets/')) {
      const abs = resolveInside(ASSETS_DIR, pathname.slice('/assets/'.length));
      if (!abs) return send(res, 403, '403 Forbidden');
      return await serveStatic(res, abs);
    }

    // ---- 前端静态文件（带 SPA 兜底）
    const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
    const abs = resolveInside(WEB_DIR, rel);
    if (!abs) return send(res, 403, '403 Forbidden');
    return await serveStatic(res, abs, { spa: !path.extname(rel) });
  } catch (err) {
    const status = err && err.status ? err.status : 500;
    if (status >= 500) console.error('[500]', pathname, err);
    return sendJSON(res, status, { ok: false, error: (err && err.message) || '服务器内部错误' });
  }
});

ensureDirs();

function openBrowser(url) {
  try {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  } catch {
    /* 打不开浏览器不影响服务器 */
  }
}

/** 探测这个端口上是不是已经在跑我们自己（返回 status 对象或 null） */
function probeExisting(port, host = HOST) {
  return new Promise((resolve) => {
    const req = http.get({ host, port, path: '/api/status', timeout: 1500 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        try {
          const data = JSON.parse(body);
          resolve(data && data.ok ? data : null);
        } catch {
          resolve(null);
        }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
  });
}

function banner(title, lines) {
  console.log('');
  console.log('  ═══════════════════════════════════════════════');
  console.log(`   ${title}`);
  console.log('  ═══════════════════════════════════════════════');
  console.log('');
  for (const line of lines) console.log('   ' + line);
  console.log('');
}

server.on('error', async (err) => {
  const url = `http://${HOST}:${PORT}`;

  if (err.code === 'EADDRINUSE') {
    const existing = await probeExisting(PORT);
    if (existing) {
      // 已经在跑的是我们自己 —— 不报错，直接把浏览器叫起来
      banner('首言已经在运行了', [
        `界面地址 : ${url}`,
        '',
        '刚才双击「启动.cmd」的话，浏览器应该已经打开了。',
        '如果想重启服务：先关掉原来那个黑色的命令行窗口，再运行一次本文件。',
      ]);
      if (AUTO_OPEN) openBrowser(url);
      process.exit(0);
      return;
    }
    console.error(`\n  [启动失败] 端口 ${PORT} 被别的程序占用了（而且不是首言）。`);
    console.error(`  换一个端口启动：  set PORT=8788 然后 node server\\server.js\n`);
    process.exit(1);
    return;
  }

  console.error('\n  [启动失败]', err);
  process.exit(1);
});

pluginHost.load().catch((e) => console.error('  插件加载失败：', e)).finally(() => server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}`;
  banner('首言 · First Utterance   本地叙事引擎 v0.1', [
    `界面地址 : ${url}`,
    `存档目录 : ${SAVES_DIR}`,
    `素材目录 : ${ASSETS_DIR}`,
    '',
    '按 Ctrl+C 停止服务器。修改前端文件后刷新浏览器即可生效。',
  ]);

  if (AUTO_OPEN) openBrowser(url);

  // 模拟模式开着的时候，服务器自己要吭一声 —— 免得玩半天才发现没调真模型
  readConfig().then((cfg) => {
    if (cfg.mock) {
      console.log('  ⚠ 模拟模式是开着的：导演的回复会是本地生成的示例，不会调用真实模型。');
      console.log('     到界面右上角「导演接口 → 模型接口」里关掉它。');
      console.log('');
    }
  });
}));

process.on('SIGINT', () => {
  console.log('\n  服务器已停止。\n');
  process.exit(0);
});
