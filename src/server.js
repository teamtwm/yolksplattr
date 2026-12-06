import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { splitSounds } from './splitter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '../public');
const host = '127.0.0.1';
const port = Number(process.env.PORT || 4317);
const jobs = new Map();

function sendJson(response, status, value) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 64 * 1024) throw new Error('request body is too large.');
  }
  return JSON.parse(body || '{}');
}

async function serveStatic(request, response) {
  const pathname = new URL(request.url, `http://${host}:${port}`).pathname;
  const relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
  const file = path.resolve(publicDir, relative);
  if (!file.startsWith(publicDir + path.sep) && file !== path.join(publicDir, 'index.html')) {
    response.writeHead(403); response.end('Forbidden'); return;
  }
  try {
    const content = await fs.readFile(file);
    const ext = path.extname(file);
    const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
    response.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': 'no-cache' });
    response.end(content);
  } catch {
    response.writeHead(404); response.end('Not found');
  }
}

const server = http.createServer(async (request, response) => {
  try {
    if (request.method === 'POST' && request.url === '/api/jobs') {
      const options = await readJson(request);
      const id = randomUUID();
      const job = { events: [], clients: new Set(), done: false };
      jobs.set(id, job);
      const publish = (event) => {
        job.events.push(event);
        for (const client of job.clients) client.write(`data: ${JSON.stringify(event)}\n\n`);
        if (event.type === 'complete' || event.type === 'error') {
          job.done = true;
          for (const client of job.clients) client.end();
          job.clients.clear();
        }
      };
      splitSounds(options, publish).catch((error) => publish({ type: 'error', message: error.message, time: new Date().toISOString() }));
      sendJson(response, 202, { id });
      return;
    }

    if (request.method === 'GET' && request.url.startsWith('/api/jobs/')) {
      const id = request.url.slice('/api/jobs/'.length);
      const job = jobs.get(id);
      if (!job) return sendJson(response, 404, { error: 'Job not found.' });
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      for (const event of job.events) response.write(`data: ${JSON.stringify(event)}\n\n`);
      if (job.done) response.end();
      else {
        job.clients.add(response);
        request.on('close', () => job.clients.delete(response));
      }
      return;
    }

    if (request.method === 'GET') return await serveStatic(request, response);
    response.writeHead(405); response.end('Method not allowed');
  } catch (error) {
    sendJson(response, 400, { error: error.message });
  }
});

server.listen(port, host, () => {
  const url = `http://${host}:${port}`;
  console.log(`mraow! yolksplattr now running at ${url} :3c`);
  if (process.env.NO_OPEN !== '1') {
    const command = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    const opener = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
    opener.unref();
  }
});
