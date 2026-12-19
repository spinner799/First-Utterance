/**
 * 最小插件机制
 * ------------------------------------------------------------
 * 本项目是零依赖的静态前端 + 一个 node http 服务，原本没有插件概念。
 * 这一层只做三件事，够用即可：
 *
 *   1. 扫 `plugins/<id>/plugin.json`，读清单；
 *   2. 按 `config/plugins.json` 里记录的启用列表，决定哪些生效；
 *   3. 把 `/api/plugin/<id>/*` 交给插件自己的 `server.mjs`，
 *      把 `/plugins/<id>/*` 当静态目录（生成的 CG 就从这儿取）。
 *
 * 约定（插件的 server.mjs）：
 *
 *     export const id = 'cg-comfyui';
 *     export async function handle({ req, res, url, sub, ctx }) {
 *       // 处理完返回 true；不认识的路径返回 false，交回主服务
 *     }
 *
 * `sub` 是 `/api/plugin/<id>/` 后面的部分（如 `generate`）。
 * `ctx` 提供主服务的一批工具（sendJSON / readJSON / sendFile / root …），
 * 免得每个插件各写一套。
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PLUGIN_DIR_NAME = 'plugins';
const CONFIG_REL = path.join('config', 'plugins.json');

export class PluginHost {
  constructor({ root, helpers }) {
    this.root = root;
    this.helpers = helpers;
    this.dir = path.join(root, PLUGIN_DIR_NAME);
    this.manifests = new Map(); // id → manifest
    this.handlers = new Map();  // id → handle()
    this.errors = new Map();    // id → 错误说明（加载失败时）
  }

  /** 读启用的插件 id 列表；文件不存在 = 全部启用（装进来就生效） */
  readEnabled() {
    try {
      const raw = fs.readFileSync(path.join(this.root, CONFIG_REL), 'utf8');
      const j = JSON.parse(raw);
      if (Array.isArray(j.enabled)) return j.enabled;
    } catch { /* 没有配置文件：默认全开 */ }
    return null;
  }

  writeEnabled(ids) {
    const file = path.join(this.root, CONFIG_REL);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ enabled: ids }, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  }

  isEnabled(id, enabledList) {
    if (!enabledList) return true;
    return enabledList.includes(id);
  }

  /** 扫目录、读清单、加载启用插件的 server.mjs */
  async load() {
    this.manifests.clear();
    this.handlers.clear();
    this.errors.clear();
    if (!fs.existsSync(this.dir)) return;

    const enabledList = this.readEnabled();
    const dirs = fs.readdirSync(this.dir, { withFileTypes: true }).filter((e) => e.isDirectory());

    for (const d of dirs) {
      const dir = path.join(this.dir, d.name);
      const manifestPath = path.join(dir, 'plugin.json');
      if (!fs.existsSync(manifestPath)) continue;
      let manifest;
      try {
        manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      } catch (err) {
        this.errors.set(d.name, `plugin.json 解析失败：${err.message}`);
        console.warn(`  ✖ 插件 ${d.name} 的 plugin.json 读不了：${err.message}`);
        continue;
      }
      const id = manifest.id || d.name;
      manifest.id = id;
      manifest.dir = dir;
      manifest.enabled = this.isEnabled(id, enabledList);
      this.manifests.set(id, manifest);

      if (!manifest.enabled) continue;
      if (!manifest.server) continue;

      const file = path.join(dir, manifest.server);
      if (!fs.existsSync(file)) {
        this.errors.set(id, `清单里写了 server: ${manifest.server}，但文件不存在`);
        continue;
      }
      try {
        const mod = await import(`${pathToFileURL(file).href}?v=${Date.now()}`);
        if (typeof mod.handle === 'function') this.handlers.set(id, mod.handle);
      } catch (err) {
        this.errors.set(id, `server.mjs 加载失败：${err.message}`);
        console.warn(`  ✖ 插件 ${id} 的服务端加载失败：${err.message}`);
      }
    }
  }

  /** 给前端的清单（不含内部字段） */
  list() {
    return [...this.manifests.values()].map((m) => ({
      id: m.id,
      name: m.name || m.id,
      version: m.version || '0.0.0',
      description: m.description || '',
      author: m.author || '',
      enabled: !!m.enabled,
      hasClient: !!m.client,
      client: m.client || null,
      error: this.errors.get(m.id) || null,
      settings: m.settings || null,
    }));
  }

  /**
   * 处理一次请求。命中返回 true。
   * 两种路径：
   *   /api/plugin/<id>/<sub>   → 插件 handler
   *   /plugins/<id>/<sub>      → 插件目录下的静态文件
   */
  async handle(req, res, url) {
    const pn = url.pathname;

    if (pn.startsWith('/plugins/')) {
      const rest = pn.slice('/plugins/'.length);
      const slash = rest.indexOf('/');
      if (slash < 0) return false;
      const id = rest.slice(0, slash);
      const m = this.manifests.get(id);
      if (!m) return false;
      const abs = this.helpers.resolveInside(path.join(m.dir), rest.slice(slash + 1));
      if (!abs) { this.helpers.send(res, 403, '403 Forbidden'); return true; }
      await this.helpers.serveStatic(res, abs);
      return true;
    }

    if (!pn.startsWith('/api/plugin/')) return false;
    const rest = pn.slice('/api/plugin/'.length);
    const slash = rest.indexOf('/');
    const id = slash < 0 ? rest : rest.slice(0, slash);
    const sub = slash < 0 ? '' : rest.slice(slash + 1);

    const m = this.manifests.get(id);
    if (!m) { this.helpers.sendJSON(res, 404, { ok: false, error: `没有插件：${id}` }); return true; }
    if (!m.enabled) { this.helpers.sendJSON(res, 403, { ok: false, error: `插件 ${id} 未启用` }); return true; }

    const handler = this.handlers.get(id);
    if (!handler) {
      this.helpers.sendJSON(res, 404, { ok: false, error: `插件 ${id} 没有服务端入口` });
      return true;
    }
    try {
      const handled = await handler({ req, res, url, sub, id, manifest: m, ctx: this.helpers });
      if (!handled) this.helpers.sendJSON(res, 404, { ok: false, error: `插件 ${id} 不认识：${sub || '/'}` });
    } catch (err) {
      console.error(`  ✖ 插件 ${id} 处理 /${sub} 出错：`, err);
      if (!res.headersSent) this.helpers.sendJSON(res, 500, { ok: false, error: String(err && err.message || err) });
    }
    return true;
  }
}
