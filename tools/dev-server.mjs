/**
 * 首言 · 新前端开发预览服务（只服务 web-next/，不改动冻结的 server/）
 * ------------------------------------------------------------
 * 正式的 server/server.js 把 web/ 当作前端根。为了在不碰旧前端的前提下
 * 预览 / 调试新前端，这个小服务：
 *   · 静态托管 web-next/（无扩展名路径兜底到 index.html）
 *   · 把 /api、/assets、/plugins、/saves-asset 原样反向代理到正式的本地服务
 *
 * 用法：
 *   node tools/dev-server.mjs                 # http://127.0.0.1:8790
 *   node tools/dev-server.mjs --open          # 顺便打开浏览器
 *   $env:PORT='8791'; node tools/dev-server.mjs
 *   $env:UPSTREAM='http://127.0.0.1:8788'; node tools/dev-server.mjs
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(ROOT, process.env.WEB_DIR || 'web-next');
const PORT = Number(process.env.PORT || 8790);
const HOST = '127.0.0.1';
const UPSTREAM = new URL(process.env.UPSTREAM || 'http://127.0.0.1:8787');

const PROXY_PREFIXES = ['/api/', '/assets/', '/plugins/', '/saves-asset/'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

/** 把 URL 路径安全地落到 web-next/ 里的一个文件上；越界返回 null */
function resolveInside(urlPath) {
  let rel;
  try {
    rel = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (rel.includes('\0')) return null;
  const abs = path.resolve(WEB_DIR, '.' + rel);
  if (abs !== WEB_DIR && !abs.startsWith(WEB_DIR + path.sep)) return null;
  return abs;
}

function sendFile(res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(file).pipe(res);
  });
}

function proxy(req, res) {
  const target = {
    hostname: UPSTREAM.hostname,
    port: UPSTREAM.port || 80,
    path: req.url,
    method: req.method,
    headers: { ...req.headers, host: UPSTREAM.host },
  };
  const up = http.request(target, (upRes) => {
    res.writeHead(upRes.statusCode || 502, upRes.headers);
    upRes.pipe(res);
  });
  up.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ ok: false, error: `上游服务（${UPSTREAM.origin}）连不上：${err.message}` }));
  });
  req.pipe(up);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  if (PROXY_PREFIXES.some((p) => url.pathname.startsWith(p))) return proxy(req, res);

  const file = resolveInside(url.pathname);
  if (!file) {
    res.writeHead(400);
    res.end('bad path');
    return;
  }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    return sendFile(res, path.join(file, 'index.html'));
  }
  if (fs.existsSync(file) && fs.statSync(file).isFile()) return sendFile(res, file);

  /* SPA 兜底：没有扩展名的路径一律给 index.html */
  if (!path.extname(url.pathname)) return sendFile(res, path.join(WEB_DIR, 'index.html'));

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('404');
});

server.on('error', (err) => {
  console.error(`\n  [dev-server] 启动失败：${err.message}\n  换一个端口： $env:PORT='8791'; node tools\\dev-server.mjs\n`);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}`;
  console.log('');
  console.log('  首言 · 新前端预览');
  console.log(`  前端目录：${WEB_DIR}`);
  console.log(`  上游服务：${UPSTREAM.origin}（/api /assets /plugins /saves-asset 会被转发过去）`);
  console.log(`  打开：    ${url}`);
  console.log('  Ctrl + C 结束');
  console.log('');
  if (process.argv.includes('--open')) {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
});
