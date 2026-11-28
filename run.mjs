import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { parseArgs } from 'node:util';

let values;
try {
  ({ values } = parseArgs({
    options: {
      help: { type: 'boolean', short: 'h' },
      port: { type: 'string', default: '8000' },
    },
  }));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

if (values.help) {
  console.log('Usage: node run.mjs [--port PORT] (default: 8000, use 0 for a free port)');
  process.exit(0);
}

const port = Number(values.port);
if (!/^\d+$/.test(values.port) || port > 65535) {
  console.error('--port must be between 0 and 65535');
  process.exit(1);
}

const dist = new URL('./dist/', import.meta.url);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
};

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  const path = request.url.split('?')[0];
  const file = path === '/' ? 'index.html' : path.slice(1);
  const type = types[extname(file)];
  if (!/^[\w-]+\.(?:html|css|mjs)$/.test(file) || !type) {
    response.writeHead(404).end();
    return;
  }

  try {
    const content = await readFile(new URL(file, dist));
    response.writeHead(200, { 'Content-Type': type, 'Content-Length': content.length });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch (error) {
    response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }
});

server.on('error', error => {
  const hint = error.code === 'EADDRINUSE' ? ' Try --port 0.' : '';
  console.error(`Could not start local server: ${error.message}.${hint}`);
  process.exitCode = 1;
});

server.listen(port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}`;
  console.log(`Docking: ${url}/\nGranit:  ${url}/combat.html\nPress Ctrl+C to stop.`);
});
