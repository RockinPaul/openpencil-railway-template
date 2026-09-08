import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('template creates a fresh gateway password and only private app references', () => {
  const variables = JSON.parse(read('.railway/template-variables.json'));
  assert.equal(variables.gateway.ACCESS_PASSWORD.defaultValue, '${{secret(32)}}');
  assert.equal(variables.gateway.OPENPENCIL_UPSTREAM.defaultValue, '${{openpencil.RAILWAY_PRIVATE_DOMAIN}}:${{openpencil.PORT}}');
  assert.equal(variables.gateway.OPENPENCIL_PUBLIC_ORIGIN.defaultValue, 'https://${{gateway.RAILWAY_PUBLIC_DOMAIN}}');
  assert.equal(variables.openpencil.OPENPENCIL_WEB_ALLOWED_ORIGINS.defaultValue, '${{gateway.OPENPENCIL_PUBLIC_ORIGIN}}');
  for (const service of Object.values(variables)) {
    for (const [name, spec] of Object.entries(service)) {
      assert.ok(spec.description.length > 10, `${name} needs an actionable description`);
      assert.equal(typeof spec.isOptional, 'boolean');
      assert.ok(!/^(?:sk-|sk_|AIza)/.test(spec.defaultValue ?? ''), `${name} must not contain a real key`);
    }
  }
});

test('native IaC keeps the app private and declares its volume and explicit source', () => {
  const config = read('.railway/railway.ts');
  assert.match(config, /github\("RockinPaul\/openpencil-railway-template"/);
  assert.match(config, /volume\("openpencil-data"/);
  assert.match(config, /"\/data": data/);
  assert.match(config, /ACCESS_PASSWORD: preserve\(\)/);
  assert.match(config, /dockerfilePath: "Dockerfile.gateway"/);
  assert.match(config, /healthcheck: "\/healthz"/);
  assert.doesNotMatch(config, /railway\.toml|railway\.json/);
});

test('local compose publishes only the gateway', () => {
  const compose = read('compose.yaml');
  assert.equal((compose.match(/^    ports:/gm) ?? []).length, 1);
  assert.match(compose, /workspace-data:\/data/);
  assert.match(compose, /OPENPENCIL_PUBLIC_ORIGIN/);
  assert.doesNotMatch(compose, /ACCESS_PASSWORD:\s*["']?[a-zA-Z0-9]{16}/);
});

test('marketplace description fits and documentation states Save semantics', () => {
  assert.ok(read('TEMPLATE_DESCRIPTION.txt').trim().length <= 75);
  assert.match(read('README.md'), /Unsaved edits do not survive a restart/);
  assert.match(read('TEMPLATE_OVERVIEW.md'), /Save As downloads an export/);
});
