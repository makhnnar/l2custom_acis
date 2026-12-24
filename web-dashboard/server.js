const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { URL } = require('node:url');

const port = Number(process.env.PORT || 8088);
const apiBase = process.env.CMS_API_URL || 'http://gameserver:8080';
const logDirs = {
  login: process.env.LOGIN_LOG_DIR || '/logs/login',
  game: process.env.GAME_LOG_DIR || '/logs/game',
};
const apiRoutes = new Set(['/serverConfig', '/playersConfig', '/npcsConfig', '/loginServerConfig', '/clanConfig', '/eventConfig']);
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

async function latestLog(dir) {
  let entries;
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return { text: '', file: null }; }
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      try { for (const child of await fs.readdir(full, { withFileTypes: true })) if (child.isFile() && child.name.endsWith('.txt')) files.push(path.join(full, child.name)); } catch {}
    } else if (entry.isFile() && entry.name.endsWith('.txt')) files.push(full);
  }
  const stats = await Promise.all(files.map(async file => ({ file, stat: await fs.stat(file).catch(() => null) })));
  const newest = stats.filter(x => x.stat).sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)[0];
  if (!newest) return { text: '', file: null };
  const content = await fs.readFile(newest.file, 'utf8').catch(() => '');
  return { text: content.split(/\r?\n/).slice(-250).join('\n'), file: path.relative(dir, newest.file) };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/api/logs') {
    const [login, game] = await Promise.all([latestLog(logDirs.login), latestLog(logDirs.game)]);
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ login, game, updatedAt: new Date().toISOString() }));
    return;
  }
  if (apiRoutes.has(url.pathname)) {
    try {
      const headers = { 'content-type': req.headers['content-type'] || 'application/json' };
      const chunks = [];
      if (!['GET', 'HEAD'].includes(req.method)) for await (const chunk of req) chunks.push(chunk);
      const upstream = await fetch(`${apiBase}${url.pathname}`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
      res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' });
      res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch (error) {
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: `cmsAPI is unavailable: ${error.message}` }));
    }
    return;
  }
  const requested = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const file = path.resolve('/app/public', `.${requested}`);
  if (!file.startsWith('/app/public/')) { res.writeHead(403); res.end('Forbidden'); return; }
  try {
    const body = await fs.readFile(file);
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end('Not found'); }
});
server.listen(port, '0.0.0.0', () => console.log(`Dashboard listening on ${port}`));
