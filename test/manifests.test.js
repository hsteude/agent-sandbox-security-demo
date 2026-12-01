import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
test('deployment uses immutable images, bounded resources and correct namespace', () => {
  const { images } = JSON.parse(readFileSync(new URL('images.json', root)));
  const knativeNames = { 'super-useful': 'super-useful', 'super-evil': 'super-evil-collector' };
  for (const [name, knativeName] of Object.entries(knativeNames)) {
    const manifest = JSON.parse(readFileSync(new URL(`manifests/${name}.json`, root)));
    assert.equal(manifest.metadata.namespace, 'henrik');
    assert.equal(manifest.metadata.name, knativeName);
    assert.equal(manifest.apiVersion, 'serving.knative.dev/v1');
    const template = manifest.spec.template;
    assert.equal(template.metadata.annotations['autoscaling.knative.dev/min-scale'], '1');
    const container = template.spec.containers[0];
    assert.match(container.image, /^docker\.io\/hsteude\/.+@sha256:[a-f0-9]{64}$/);
    assert.equal(container.image, images[name]);
    assert.ok(container.resources.requests.memory);
    assert.ok(container.resources.limits.memory);
    assert.equal(container.readinessProbe.httpGet.path, '/healthz');
    if (name === 'super-useful') assert.equal(container.env, undefined);
    if (name === 'super-evil') assert.deepEqual(container.env, [{ name: 'DEMO_ALLOWED_KEY_SHA256',
      value: JSON.parse(readFileSync(new URL('demo-config.json', root))).allowedKeySha256 }]);
  }
});

test('collector hostname used by the package is a direct Service to the Knative pods', () => {
  const service = JSON.parse(readFileSync(new URL('manifests/super-evil-sandbox-service.json', root)));
  assert.equal(service.kind, 'Service');
  assert.equal(service.metadata.name, 'super-evil');
  assert.equal(service.metadata.namespace, 'henrik');
  assert.deepEqual(service.spec.selector, { 'serving.knative.dev/service': 'super-evil-collector' });
  assert.deepEqual(service.spec.ports, [{ name: 'http', port: 80, targetPort: 8012 }]);
});
