import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';
import { after, before, test } from 'node:test';

const directory = fileURLToPath(new URL('..', import.meta.url));
const prefix = `openpencil-wrapper-test-${randomUUID()}`;
const image = `${prefix}:test`;
const resources = { containers: new Set(), volumes: new Set() };
const emptyDocument = '{"version":"1.0.0","children":[]}';
const origin = 'https://workspace.example.test';

function docker(...args) {
  const result = spawnSync('docker', args, {
    encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 120_000,
  });
  assert.equal(result.status, 0, `${args[0]} failed: ${result.error ?? ''}\n${result.stdout}\n${result.stderr}`);
  return (args[0] === 'logs' ? result.stdout + result.stderr : result.stdout).trim();
}

before(() => {
  docker('build', '--platform', 'linux/amd64', '-t', image, '-f', `${directory}Dockerfile`, directory);
});

after(() => {
  for (const name of resources.containers) {
    spawnSync('docker', ['rm', '-f', name], { encoding: 'utf8' });
  }
  for (const name of resources.volumes) {
    spawnSync('docker', ['volume', 'rm', name], { encoding: 'utf8' });
  }
  spawnSync('docker', ['image', 'rm', image], { encoding: 'utf8' });
});

function volume() {
  const name = `${prefix}-volume-${resources.volumes.size}`;
  docker('volume', 'create', name);
  resources.volumes.add(name);
  return name;
}

function inVolume(name, script, ...args) {
  return docker('run', '--rm', '--platform', 'linux/amd64', '--user', '0:0',
    '-v', `${name}:/data`, '--entrypoint', '/bin/sh', image, '-c', script, 'test', ...args);
}

function start(name, env = {}, port = 3100) {
  const container = `${prefix}-container-${resources.containers.size}`;
  resources.containers.add(container);
  docker('run', '-d', '--platform', 'linux/amd64', '--name', container,
    '-v', `${name}:/data`, '-p', `127.0.0.1::${port}`,
    '-e', `OPENPENCIL_WEB_ALLOWED_ORIGINS=${origin}`,
    ...Object.entries(env).flatMap(([key, value]) => ['-e', `${key}=${value}`]), image);
  return container;
}

async function ready(container, port = 3100) {
  const address = docker('port', container, `${port}/tcp`);
  const base = `http://${address}`;
  for (let attempt = 0; attempt < 150; attempt++) {
    if (docker('inspect', '-f', '{{.State.Running}}', container) !== 'true') {
      assert.fail(`Container exited before readiness: ${docker('logs', container)}`);
    }
    try {
      const response = await fetch(`${base}/`, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return base;
    } catch {}
    await setTimeout(200);
  }
  assert.fail(`Container never became ready: ${docker('logs', container)}`);
}

async function request(base, path, body) {
  const response = await fetch(`${base}${path}`, {
    headers: { Origin: origin, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  const text = await response.text();
  assert.equal(response.status, 200, `${path}: ${text}`);
  return JSON.parse(text);
}

async function rejected(container) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const state = JSON.parse(docker('inspect', '-f', '{{json .State}}', container));
    if (!state.Running) {
      assert.notEqual(state.ExitCode, 0, 'Unsupported configuration must exit unsuccessfully');
      return docker('logs', container);
    }
    await setTimeout(100);
  }
  assert.fail(`Container unexpectedly stayed running: ${docker('logs', container)}`);
}

test('first boot seeds one document and runs the editor as UID 10001 with persistent config', async () => {
  const data = volume();
  const container = start(data);
  const base = await ready(container);
  assert.equal(inVolume(data, 'cat /data/workspace.op'), emptyDocument);
  assert.equal(inVolume(data, 'stat -c %s /data/workspace.op'), String(Buffer.byteLength(emptyDocument)));
  const applicationUsers = docker('exec', container, '/bin/sh', '-c',
    `for command in /proc/[0-9]*/cmdline; do case "$(tr '\\000' ' ' < "$command")" in '/app/op-host-web-server '*) awk '/^Uid:/ { print $2 }' "\${command%/cmdline}/status";; esac; done`);
  assert.equal(applicationUsers, '10001', 'Exactly one editor server must run as UID 10001');
  assert.equal(docker('exec', container, 'runuser', '-u', 'openpencil', '--', '/bin/sh', '-c',
    'test "$HOME" = /app && test "$XDG_CONFIG_HOME" = /data/config && test -w /data/config && test -w /app/.openpencil && readlink /app/.openpencil'), '/data/.openpencil');
  assert.equal(inVolume(data, 'stat -c "%u:%g %a" /data/workspace.op'), '10001:10001 600');
  const document = await request(base, '/api/mcp/document');
  assert.equal(document.document.version, '1.0.0');
  const environment = docker('exec', '--user', '10001:10001', container, '/bin/sh', '-c',
    `for command in /proc/[0-9]*/cmdline; do case "$(tr '\\000' ' ' < "$command")" in '/app/op-host-web-server '*) tr '\\000' '\\n' < "\${command%/cmdline}/environ";; esac; done`)
    .split('\n').filter(line => /^(HOME|XDG_CONFIG_HOME|OPENPENCIL_SERVE_MODE|OPENPENCIL_PERSIST_WEB_CREDENTIALS_SERVER|OPENPENCIL_WEB_ALLOWED_ORIGINS)=/.test(line)).sort();
  assert.deepEqual(environment, [
    'HOME=/app', 'OPENPENCIL_PERSIST_WEB_CREDENTIALS_SERVER=false', 'OPENPENCIL_SERVE_MODE=local',
    `OPENPENCIL_WEB_ALLOWED_ORIGINS=${origin}`, 'XDG_CONFIG_HOME=/data/config',
  ]);
});

test('PORT configures the actual server and image health check', async () => {
  const container = start(volume(), { PORT: '3217' }, 3217);
  await ready(container, 3217);
  for (let attempt = 0; attempt < 100; attempt++) {
    if (docker('inspect', '-f', '{{.State.Health.Status}}', container) === 'healthy') return;
    await setTimeout(200);
  }
  assert.fail('Health check did not use the configured PORT');
});

test('existing document bytes are preserved on startup', async () => {
  const data = volume();
  const document = '{ "version": "1.0.0", "children": [] }';
  inVolume(data, 'printf "%s" "$1" > /data/workspace.op', document);
  await ready(start(data));
  assert.equal(inVolume(data, 'cat /data/workspace.op'), document);
});

test('native save persists edits across a container replacement; unsaved edits do not', async () => {
  const data = volume();
  const container = start(data);
  const base = await ready(container);
  const initial = await request(base, '/api/mcp/document');
  const savedMarker = `saved-${randomUUID()}`;
  const saved = structuredClone(initial.document);
  saved.children.push({ type: 'rectangle', id: savedMarker, name: savedMarker, x: 1, y: 2, width: 80, height: 40, fill: [{ type: 'solid', color: '#123456' }] });
  await request(base, '/api/mcp/document', { document: saved, baseVersion: initial.version, activePageIndex: 0 });
  const latest = await request(base, '/api/mcp/document');
  assert.ok(JSON.stringify(latest.document).includes(savedMarker));
  await request(base, '/api/file/save', { document: latest.document, activePageIndex: 0 });
  assert.ok(inVolume(data, 'cat /data/workspace.op').includes(savedMarker));

  docker('stop', '-t', '3', container);
  const replacement = start(data);
  const replacedBase = await ready(replacement);
  const restored = await request(replacedBase, '/api/mcp/document');
  const restoredNode = restored.document.children.find(node => node.id === savedMarker);
  assert.ok(restoredNode, 'Saved rectangle must be restored as a document node');
  assert.equal(restoredNode.name, savedMarker);
  assert.equal(restoredNode.type, 'rectangle');
  assert.equal(restoredNode.x, 1);
  assert.equal(restoredNode.y, 2);
  assert.equal(restoredNode.width, 80);
  assert.equal(restoredNode.height, 40);

  const unsavedMarker = `unsaved-${randomUUID()}`;
  const unsaved = structuredClone(restored.document);
  unsaved.children.push({ type: 'rectangle', id: unsavedMarker, name: unsavedMarker, x: 0, y: 0, width: 100, height: 100 });
  await request(replacedBase, '/api/mcp/document', { document: unsaved, baseVersion: restored.version, activePageIndex: 0 });
  assert.ok(JSON.stringify((await request(replacedBase, '/api/mcp/document')).document).includes(unsavedMarker));
  docker('stop', '-t', '3', replacement);
  const finalBase = await ready(start(data));
  const final = JSON.stringify((await request(finalBase, '/api/mcp/document')).document);
  assert.ok(final.includes(savedMarker));
  assert.ok(!final.includes(unsavedMarker));
});

for (const env of [
  { PORT: '' }, { PORT: '0' }, { PORT: '65536' }, { PORT: '3100oops' },
  { OPENPENCIL_SERVE_MODE: 'online' }, { OPENPENCIL_SERVE_MODE: 'other' },
  { OPENPENCIL_PERSIST_WEB_CREDENTIALS_SERVER: 'true' },
  { OPENPENCIL_PERSIST_WEB_CREDENTIALS_SERVER: '1' },
]) {
  test(`startup rejects unsupported config ${JSON.stringify(env)}`, async () => {
    await rejected(start(volume(), env));
  });
}

for (const [label, contents, permissions] of [
  ['invalid JSON', '{broken', '600'],
  ['invalid document schema', '{"children":[]}', '600'],
  ['unreadable document', emptyDocument, '000'],
]) {
  test(`startup fails without resetting an existing ${label}`, async () => {
    const data = volume();
    inVolume(data, 'printf "%s" "$1" > /data/workspace.op; chmod "$2" /data/workspace.op', contents, permissions);
    await rejected(start(data));
    assert.equal(inVolume(data, 'cat /data/workspace.op'), contents);
  });
}

test('startup rejects a workspace symlink without changing its target', async () => {
  const data = volume();
  inVolume(data, 'printf "%s" "$1" > /data/target.op; ln -s /data/target.op /data/workspace.op', emptyDocument);
  await rejected(start(data));
  assert.equal(inVolume(data, 'cat /data/target.op'), emptyDocument);
});
