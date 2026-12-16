// Minimal frontend server (no dependencies): serves public/ and proxies /api to the API service.
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');

const port = process.env.PORT || 3000;
const root = path.join(__dirname, 'public');
const apiUrl = new URL(process.env.API_URL || 'http://localhost:4000');
const apiClient = apiUrl.protocol === 'https:' ? https : http;

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

// The API can stay private: the browser only talks to this server, which forwards /api requests.
function proxyToApi(req, res) {
  const upstream = apiClient.request(
    {
      hostname: apiUrl.hostname,
      port: apiUrl.port || (apiUrl.protocol === 'https:' ? 443 : 80),
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: apiUrl.host },
    },
    (apiRes) => {
      res.writeHead(apiRes.statusCode, apiRes.headers);
      apiRes.pipe(res);
    }
  );
  upstream.on('error', (err) => {
    console.error(`API proxy error for ${req.method} ${req.url} -> ${apiUrl.origin}: ${err.code || err.message}`);
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'API is unavailable' }));
  });
  req.pipe(upstream);
}

http
  .createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      res.writeHead(400).end('Bad request');
      return;
    }

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      proxyToApi(req, res);
      return;
    }

    const file = path.join(root, pathname === '/' ? 'index.html' : pathname);
    if (file !== root && !file.startsWith(root + path.sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }

    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404).end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  })
  .listen(port, () => {
    console.log(`ShopEasy frontend running at http://localhost:${port}`);
    console.log(`Forwarding /api to ${apiUrl.origin}${process.env.API_URL ? '' : ' (API_URL is not set, using the default)'}`);
  });
