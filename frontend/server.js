// Minimal frontend server (no dependencies): serves public/ and proxies /api to the API service.
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');

const port = process.env.PORT || 3000;
const root = path.join(__dirname, 'public');

// Without API_URL, try the local API first, then the internal address "api" used when the services are deployed separately.
const apiTargets = (process.env.API_URL ? [process.env.API_URL] : ['http://localhost:4000', 'http://api:4000']).map(
  (u) => new URL(u)
);
let activeTarget = 0;

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

function sendToApi(target, req, body) {
  return new Promise((resolve, reject) => {
    const client = target.protocol === 'https:' ? https : http;
    const headers = { ...req.headers, host: target.host, 'content-length': body.length };
    delete headers['transfer-encoding'];
    const upstream = client.request(
      {
        hostname: target.hostname,
        port: target.port || (target.protocol === 'https:' ? 443 : 80),
        path: req.url,
        method: req.method,
        headers,
      },
      resolve
    );
    upstream.on('error', reject);
    upstream.end(body);
  });
}

// The API can stay private: the browser only talks to this server, which forwards /api requests.
async function proxyToApi(req, res) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);

  for (let i = 0; i < apiTargets.length; i++) {
    const index = (activeTarget + i) % apiTargets.length;
    try {
      const apiRes = await sendToApi(apiTargets[index], req, body);
      activeTarget = index;
      res.writeHead(apiRes.statusCode, apiRes.headers);
      apiRes.pipe(res);
      return;
    } catch (err) {
      console.error(`API proxy error for ${req.method} ${req.url} -> ${apiTargets[index].origin}: ${err.code || err.message}`);
    }
  }
  res.writeHead(502, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'API is unavailable' }));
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
    console.log(`Forwarding /api to ${apiTargets.map((t) => t.origin).join(' or ')}${process.env.API_URL ? '' : ' (API_URL is not set)'}`);
  });
