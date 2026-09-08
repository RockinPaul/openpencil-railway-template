import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';

const project = fileURLToPath(new URL('../', import.meta.url));
const runId = `openpencil-gateway-test-${process.pid}-${randomBytes(5).toString('hex')}`;
const image = `${runId}:test`;
const password = ` ${randomBytes(20).toString('hex')} space !@$'() `;
const authorization = `Basic ${Buffer.from(`admin:${password}`).toString('base64')}`;
const publicOrigin = 'https://workspace.example.test';
const privateHeaderName = `x-${randomBytes(10).toString('hex')}`;
const containers = new Set();
let gateway;
let backend;

function docker(args, options = {}) {
  const result = spawnSync('docker', args, {
    cwd: project, encoding: 'utf8', timeout: 60_000, ...options,
  });
  if (result.error || result.status !== 0) {
    const output = `${result.stderr || ''}\n${result.stdout || ''}`
      .replaceAll(password, '[redacted]').replaceAll(authorization, '[redacted]');
    throw new Error(`Docker ${args[0]} failed: ${output}`);
  }
  return (args[0] === 'logs' ? result.stdout + result.stderr : result.stdout).trim();
}

function request(path, { method = 'GET', headers = {}, port = gateway.port } = {}) {
  return new Promise((resolve, reject) => {
    const informational = [];
    const req = http.request({ hostname: '127.0.0.1', port, path, method, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body, informational }));
    });
    req.on('information', (info) => informational.push({ status: info.statusCode, headers: info.headers }));
    req.on('error', reject);
    req.setTimeout(5_000, () => req.destroy(new Error('HTTP request timed out')));
    req.end();
  });
}

function runGateway(overrides = {}, published = false) {
  const name = `${runId}-${containers.size}`;
  const env = { ...process.env, ACCESS_PASSWORD: password, PORT: '8080', OPENPENCIL_PUBLIC_ORIGIN: publicOrigin,
    OPENPENCIL_UPSTREAM: 'gateway-upstream:3100', ...overrides };
  for (const key of Object.keys(env)) if (env[key] === undefined) delete env[key];
  containers.add(name);
  docker(['run', '-d', '--name', name, '--network', runId,
    ...(published ? ['-p', '127.0.0.1::8080'] : []),
    '-e', 'ACCESS_PASSWORD', '-e', 'PORT', '-e', 'OPENPENCIL_UPSTREAM',
    '-e', 'OPENPENCIL_PUBLIC_ORIGIN', image], { env });
  if (!published) return { name };
  const ports = JSON.parse(docker(['inspect', '--format', '{{json .NetworkSettings.Ports}}', name]));
  if (!ports['8080/tcp']?.[0]) throw new Error(`Gateway did not bind its port: ${docker(['logs', name])}`);
  return { name, port: Number(ports['8080/tcp'][0].HostPort) };
}

async function waitForGateway(instance) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      if ((await request('/', { port: instance.port })).status === 401) return;
    } catch { /* Startup is not ready yet. */ }
    if (docker(['inspect', '--format', '{{.State.Running}}', instance.name]) !== 'true') break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Gateway did not start with protected routes');
}

const mockServer = `
  const http = require('node:http');
  let status = 200;
  let earlyHints = false;
  let streamResponse;
  http.createServer((req, res) => {
    if (req.url.startsWith('/__mock/status/')) {
      status = Number(req.url.split('/').at(-1));
      res.end('changed');
    } else if (req.url.startsWith('/__mock/early-hints/')) {
      earlyHints = req.url.endsWith('/on');
      res.end('changed');
    } else if (req.url === '/__mock/finish-stream') {
      streamResponse?.end('last');
      streamResponse = undefined;
      res.end('finished');
    } else if (req.url === '/') {
      if (earlyHints) {
        for (let i = 0; i < 2; i++) {
          res.writeEarlyHints({ link: '</private-workspace-' + i + '>; rel=preload',
            'set-cookie': 'private=early-hint-' + i, 'x-private-hint': 'private-metadata-' + i,
            '${privateHeaderName}': 'private-random-header-' + i,
            'cache-control': 'private, max-age=86400' });
        }
      }
      res.writeHead(status, { 'content-type': 'text/html', 'set-cookie': 'private=workspace',
        'x-private-upstream': 'private-metadata', '${privateHeaderName}': 'private-random-header',
        link: '</private-workspace>; rel=preload' });
      res.end('<html>PRIVATE_WORKSPACE_CONTENT</html>');
    } else if (req.url === '/stream') {
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      res.write('first');
      streamResponse = res;
    } else {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ url: req.url, method: req.method, headers: req.headers }));
    }
  }).listen(3100, '0.0.0.0');
`;

describe('password gateway in real Docker containers', { timeout: 180_000 }, () => {
  before(async () => {
    assert.ok(existsSync(`${project}Dockerfile.gateway`), 'Gateway image must exist');
    docker(['build', '-f', 'Dockerfile.gateway', '-t', image, '.']);
    docker(['network', 'create', runId]);
    backend = `${runId}-upstream`;
    containers.add(backend);
    docker(['run', '-d', '--name', backend, '--network', runId, '--network-alias',
      'gateway-upstream', 'node:22-alpine', 'node', '-e', mockServer]);
    gateway = runGateway({}, true);
    await waitForGateway(gateway);
  });

  after(() => {
    for (const name of containers) {
      try { docker(['rm', '-f', name]); } catch { /* Best-effort cleanup of owned containers. */ }
    }
    try { docker(['network', 'rm', runId]); } catch { /* Setup may not have reached network creation. */ }
    try { docker(['image', 'rm', image]); } catch { /* Setup may not have built an image. */ }
  });

  test('invalid passwords fail closed before Caddy starts', async (t) => {
    for (const value of [undefined, '', 'short', '123456789012345', 'x'.repeat(73),
      'é'.repeat(37), 'short\nlong-password-content', 'valid-password-before\rafter']) {
      await t.test(value === undefined ? 'missing' : `${Buffer.byteLength(value)} bytes`, () => {
        const { name } = runGateway({ ACCESS_PASSWORD: value });
        assert.notEqual(docker(['wait', name], { timeout: 5_000 }), '0', 'Invalid password must exit unsuccessfully');
        const logs = docker(['logs', name]);
        assert.match(logs, /ACCESS_PASSWORD/);
        if (value) assert.ok(!logs.includes(value), 'Password must never appear in logs');
      });
    }
  });

  test('invalid listener ports fail closed', async (t) => {
    for (const value of ['', '0', '65536', '-1', '8080x', '80\n8080', '99999999999999999999']) {
      await t.test(JSON.stringify(value), () => {
        const { name } = runGateway({ PORT: value });
        assert.notEqual(docker(['wait', name]), '0', 'Invalid port must exit unsuccessfully');
        assert.match(docker(['logs', name]), /PORT/);
      });
    }
  });

  test('upstream accepts only a single validated DNS host and port', async (t) => {
    for (const value of [undefined, '', 'http://gateway-upstream:3100', 'user@host:3100',
      'host:3100/path', 'host:3100?x=1', 'host:0', 'host:65536', '-host:3100',
      'host..internal:3100', 'host:3100 other:3100', 'host:3100\nrespond bypass']) {
      await t.test(JSON.stringify(value) ?? 'missing', () => {
        const { name } = runGateway({ OPENPENCIL_UPSTREAM: value });
        assert.notEqual(docker(['wait', name]), '0', 'Invalid upstream must exit unsuccessfully');
        assert.match(docker(['logs', name]), /OPENPENCIL_UPSTREAM/);
      });
    }
  });

  test('unset PORT defaults to 8080 and a 16-character password authenticates', async () => {
    const boundaryPassword = 'aB3!eF6@iJ9#mn0$';
    const instance = runGateway({ PORT: undefined, ACCESS_PASSWORD: boundaryPassword }, true);
    await waitForGateway(instance);
    const result = await request('/', { port: instance.port, headers: {
      authorization: `Basic ${Buffer.from(`admin:${boundaryPassword}`).toString('base64')}`,
    } });
    assert.equal(result.status, 200);
  });

  test('UTF-8 passwords authenticate at the 16-byte and 72-byte boundaries', async (t) => {
    for (const value of ['é'.repeat(8), 'é'.repeat(36)]) {
      await t.test(`${Buffer.byteLength(value)} bytes`, async () => {
        const instance = runGateway({ ACCESS_PASSWORD: value }, true);
        await waitForGateway(instance);
        const result = await request('/', { port: instance.port, headers: {
          authorization: `Basic ${Buffer.from(`admin:${value}`).toString('base64')}`,
        } });
        assert.equal(result.status, 200);
      });
    }
  });

  test('invalid public Origin configuration fails closed', async (t) => {
    for (const value of [undefined, '', 'workspace.example.test', 'https://host/path',
      'https://user@host', 'https://host:0', 'https://host:65536',
      'https://host\nhttps://other', 'https://*.example.test']) {
      await t.test(JSON.stringify(value) ?? 'missing', () => {
        const { name } = runGateway({ OPENPENCIL_PUBLIC_ORIGIN: value });
        assert.notEqual(docker(['wait', name], { timeout: 5_000 }), '0', 'Invalid Origin must exit unsuccessfully');
        assert.match(docker(['logs', name]), /OPENPENCIL_PUBLIC_ORIGIN/);
      });
    }
  });

  test('anonymous and wrong-password requests cannot bypass any protected route', async () => {
    const paths = ['/', '/assets/editor.js', '/api/documents', '/api/ai/chat', '/stream',
      '/favicon.ico', '/healthz/', '/HEALTHZ', '/%61pi/documents', '//api/documents',
      '/healthz/../api/documents', '/api%2fdocuments', '/%68ealthz', '/healthz?alternate=1'];
    for (const path of paths) {
      for (const headers of [{}, { authorization: 'Basic YWRtaW46d3Jvbmc=' }]) {
        const result = await request(path, { headers });
        assert.equal(result.status, 401, `Route must authenticate: ${path}`);
        assert.match(result.headers['www-authenticate'], /^Basic /);
        assert.ok(!result.body.includes('PRIVATE_WORKSPACE_CONTENT'));
      }
    }
  });

  test('non-GET health requests require authentication', async () => {
    for (const method of ['HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH']) {
      const result = await request('/healthz', { method });
      assert.equal(result.status, 401, `${method} must not bypass authentication`);
    }
  });

  test('only admin authenticates and spaces and punctuation survive runtime hashing', async () => {
    const wrongUser = await request('/', { headers: {
      authorization: `Basic ${Buffer.from(`other:${password}`).toString('base64')}`,
    } });
    assert.equal(wrongUser.status, 401);
    const result = await request('/', { headers: { authorization } });
    assert.equal(result.status, 200);
    assert.match(result.body, /PRIVATE_WORKSPACE_CONTENT/);
  });

  test('proxy preserves path, browser Host and Origin but removes gateway credentials', async () => {
    const result = await request('/api/documents?workspace=shared', { method: 'POST', headers: {
      authorization, host: 'workspace.example.test', origin: 'https://workspace.example.test',
    } });
    assert.equal(result.status, 200);
    const echoed = JSON.parse(result.body);
    assert.equal(echoed.url, '/api/documents?workspace=shared');
    assert.equal(echoed.method, 'POST');
    assert.equal(echoed.headers.host, 'workspace.example.test');
    assert.equal(echoed.headers.origin, 'https://workspace.example.test');
    assert.ok(!('authorization' in echoed.headers), 'Upstream must not receive gateway credentials');
    assert.ok(!('access-control-allow-origin' in result.headers));
  });

  test('authenticated cross-origin requests are forbidden across routes and methods', async () => {
    for (const path of ['/', '/assets/editor.js', '/api/mcp/document', '/stream']) {
      for (const method of ['GET', 'POST']) {
        for (const origin of ['https://untrusted.example', 'null', `${publicOrigin}/`, `${publicOrigin}.evil.test`]) {
          const result = await request(path, { method, headers: { authorization, origin } });
          assert.equal(result.status, 403, `Foreign Origin must be rejected: ${method} ${path}`);
        }
      }
    }
    const unauthenticated = await request('/api/mcp/document', { method: 'POST',
      headers: { origin: 'https://untrusted.example' } });
    assert.equal(unauthenticated.status, 401, 'Authentication must run before Origin rejection');
  });

  test('exact public Origin and API clients without Origin can use the protected API', async () => {
    for (const headers of [{ authorization, origin: publicOrigin }, { authorization }]) {
      const result = await request('/api/mcp/document', { method: 'POST', headers });
      assert.equal(result.status, 200);
      assert.equal(JSON.parse(result.body).headers.origin, headers.origin);
    }
  });

  test('streaming data reaches the client before the upstream response completes', async () => {
    const response = await fetch(`http://127.0.0.1:${gateway.port}/stream`, {
      headers: { authorization }, signal: AbortSignal.timeout(5_000),
    });
    assert.equal(response.status, 200);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let body = '';
    try {
      while (body.length < 'first'.length) {
        const chunk = await reader.read();
        assert.equal(chunk.done, false, 'Initial payload must arrive while the upstream is still open');
        body += decoder.decode(chunk.value, { stream: true });
      }
      assert.equal(body, 'first');
    } finally {
      await request('/__mock/finish-stream', { headers: { authorization } });
    }
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      body += decoder.decode(chunk.value, { stream: true });
    }
    assert.equal(body + decoder.decode(), 'firstlast');
  });

  test('healthy probe returns only sanitized ok without upstream headers or body', async () => {
    const result = await request('/healthz');
    assert.equal(result.status, 200);
    assert.equal(result.body.trim(), 'ok');
    assert.equal(result.headers['set-cookie'], undefined);
    assert.equal(result.headers['x-private-upstream'], undefined);
    assert.match(result.headers['content-type'], /^text\/plain/);
    assert.equal(result.headers['cache-control'], 'no-store');
  });

  test('upstream redirects and failures produce only sanitized unavailable', async () => {
    try {
      for (const status of [302, 401, 500]) {
        await request(`/__mock/status/${status}`, { headers: { authorization } });
        const result = await request('/healthz');
        assert.equal(result.status, 503, `Upstream ${status} must be unhealthy`);
        assert.equal(result.body.trim(), 'unavailable');
        assert.equal(result.headers['set-cookie'], undefined);
        assert.equal(result.headers['x-private-upstream'], undefined);
      }
    } finally {
      await request('/__mock/status/200', { headers: { authorization } });
    }
  });

  test('health probes sanitize every informational and final response header', async (t) => {
    await request('/__mock/early-hints/on', { headers: { authorization } });
    try {
      const protectedResponse = await request('/', { headers: { authorization } });
      assert.equal(protectedResponse.informational.length, 2, 'Mock must send repeated early hints');
      assert.equal(protectedResponse.informational[0].headers[privateHeaderName], 'private-random-header-0');
      for (const status of [200, 302, 401, 500]) {
        await t.test(`upstream ${status} after repeated early hints`, async () => {
          await request(`/__mock/status/${status}`, { headers: { authorization } });
          const result = await request('/healthz');
          assert.equal(result.status, status === 200 ? 200 : 503);
          assert.equal(result.body.trim(), status === 200 ? 'ok' : 'unavailable');
          for (const response of [...result.informational, result]) {
            for (const name of ['set-cookie', 'link', 'x-private-hint', 'x-private-upstream', privateHeaderName]) {
              assert.equal(response.headers[name], undefined, `${response.status} must not expose ${name}`);
            }
            assert.doesNotMatch(JSON.stringify(response.headers), /private|workspace|metadata/i);
          }
          assert.equal(result.headers['cache-control'], 'no-store');
          assert.match(result.headers['content-type'], /^text\/plain/);
        });
      }
    } finally {
      await request('/__mock/early-hints/off', { headers: { authorization } });
      await request('/__mock/status/200', { headers: { authorization } });
    }
  });

  test('running Caddy has no plaintext password environment or credential logs', () => {
    docker(['exec', gateway.name, 'sh', '-c',
      'if tr "\\0" "\\n" < /proc/1/environ | grep -q "^ACCESS_PASSWORD="; then exit 1; fi']);
    const logs = docker(['logs', gateway.name]);
    assert.ok(!logs.includes(password), 'Plaintext password must not be logged');
    assert.ok(!logs.includes(authorization), 'Authorization must not be logged');
  });

  test('stopped upstream makes the public health check unavailable', async () => {
    docker(['stop', '-t', '1', backend]);
    const result = await request('/healthz');
    assert.equal(result.status, 503);
    assert.equal(result.body.trim(), 'unavailable');
  });
});
