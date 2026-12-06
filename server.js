const fs = require('fs');
const http = require('http');
const path = require('path');
const zlib = require('zlib');
const {
  deserializeShareState,
  fromBase64Url,
  generateOutputsFromState,
  parseRoutePathname
} = require('./src/utils/shareState');

const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const decodeTokenNode = token => {
  const compressed = fromBase64Url(token);
  const decompressed = zlib.brotliDecompressSync(Buffer.from(compressed));
  return deserializeShareState(decompressed.toString('utf8'));
};

const sendText = (res, statusCode, body, extraHeaders = {}) => {
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'public, max-age=31536000, immutable',
    ...extraHeaders
  });
  res.end(body);
};

const serveStaticFile = (res, filePath) => {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
    });
    res.end(data);
  });
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);

  // 1. Check if the exact static file exists in public/
  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const candidatePath = path.normalize(path.join(PUBLIC_DIR, relativePath));
  if (candidatePath.startsWith(PUBLIC_DIR) && fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
    serveStaticFile(res, candidatePath);
    return;
  }

  // 2. Check encoded layout routes: /<token>.xkb, /<token>.lua, /<token>
  const route = parseRoutePathname(pathname);

  if ((route.type === 'xkb' || route.type === 'lua') && route.token) {
    try {
      const state = decodeTokenNode(route.token);
      const { xkbSnippet, remapsLua } = generateOutputsFromState(state);

      if (route.type === 'xkb') {
        sendText(res, 200, xkbSnippet, {
          'Content-Disposition': 'inline; filename="mc"'
        });
      } else {
        sendText(res, 200, remapsLua, {
          'Content-Disposition': 'inline; filename="remaps.lua"'
        });
      }
    } catch (error) {
      sendText(res, 400, `Invalid layout URL: ${error.message}\n`, {
        'Cache-Control': 'no-store'
      });
    }
    return;
  }

  if (route.type === 'ui') {
    serveStaticFile(res, path.join(PUBLIC_DIR, 'index.html'));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.listen(PORT, HOST, () => {
  console.log(`xkbedit server listening at http://${HOST}:${PORT}`);
});
