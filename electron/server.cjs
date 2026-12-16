'use strict';

/**
 * 极简静态文件服务：托管 vite 的 dist 目录。
 * 从 main.cjs 抽出来，好处是可以直接用 node 跑自检（tools/verify-package.mjs）。
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8'
};

function safeJoin(root, urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  const rel = decoded === '/' ? '/index.html' : decoded;
  const full = path.join(root, path.normalize(rel).replace(/^([/\\])+/, ''));
  if (!full.startsWith(root)) return null;
  return full;
}

function startServer(root, options = {}) {
  const port = options.port ?? 0;
  const host = options.host ?? '127.0.0.1';
  const saveDir = options.saveDir ? path.resolve(options.saveDir) : null;
  const ALLOWED_KEYS = new Set(['saves', 'config', 'progress']);

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = req.url || '/';

      // 便携文件存储接口：把存档/设置/进度直接落到游戏根目录 save/*.json
      if (saveDir && reqUrl.startsWith('/api/storage/')) {
        const key = reqUrl.slice('/api/storage/'.length).split('?')[0];
        if (!ALLOWED_KEYS.has(key)) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }).end('{"error":"invalid key"}');
          return;
        }
        const targetFile = path.join(saveDir, `${key}.json`);
        if (req.method === 'GET') {
          fs.readFile(targetFile, 'utf8', (err, text) => {
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store'
            });
            if (err) {
              res.end('{"exists":false}');
              return;
            }
            try {
              const parsed = JSON.parse(text);
              res.end(JSON.stringify({ exists: true, data: parsed }));
            } catch {
              res.end('{"exists":false}');
            }
          });
          return;
        }
        if (req.method === 'PUT' || req.method === 'POST') {
          const chunks = [];
          req.on('data', (c) => chunks.push(c));
          req.on('end', () => {
            try {
              const body = Buffer.concat(chunks).toString('utf8');
              const parsed = JSON.parse(body);
              fs.mkdirSync(saveDir, { recursive: true });
              const tmp = `${targetFile}.tmp`;
              fs.writeFileSync(tmp, JSON.stringify(parsed, null, 2), 'utf8');
              fs.renameSync(tmp, targetFile);
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end('{"ok":true}');
            } catch (e) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' }).end(
                JSON.stringify({ ok: false, error: String(e) })
              );
            }
          });
          return;
        }
        res.writeHead(405).end('method not allowed');
        return;
      }

      const file = safeJoin(root, reqUrl);
      if (!file) {
        res.writeHead(403).end('forbidden');
        return;
      }
      fs.stat(file, (err, st) => {
        if (err || !st.isFile()) {
          // SPA 兜底：未知路径回 index.html
          fs.readFile(path.join(root, 'index.html'), (e2, buf) => {
            if (e2) {
              res.writeHead(404).end('not found');
              return;
            }
            res.writeHead(200, { 'Content-Type': MIME['.html'] });
            res.end(buf);
          });
          return;
        }
        const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
        const range = req.headers.range;
        if (range) {
          const m = /bytes=(\d*)-(\d*)/.exec(range);
          let start = m && m[1] ? parseInt(m[1], 10) : 0;
          let end = m && m[2] ? parseInt(m[2], 10) : st.size - 1;
          if (Number.isNaN(start) || start >= st.size) {
            res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }).end();
            return;
          }
          if (Number.isNaN(end) || end >= st.size) end = st.size - 1;
          res.writeHead(206, {
            'Content-Type': type,
            'Accept-Ranges': 'bytes',
            'Content-Range': `bytes ${start}-${end}/${st.size}`,
            'Content-Length': end - start + 1
          });
          fs.createReadStream(file, { start, end }).pipe(res);
          return;
        }
        res.writeHead(200, {
          'Content-Type': type,
          'Content-Length': st.size,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-cache'
        });
        fs.createReadStream(file).pipe(res);
      });
    });

    server.on('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      resolve({ server, port: addr.port, url: `http://${host}:${addr.port}/` });
    });
  });
}

module.exports = { startServer, MIME, safeJoin };
