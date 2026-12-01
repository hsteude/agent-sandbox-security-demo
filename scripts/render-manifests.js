import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const { images } = JSON.parse(readFileSync(new URL('../images.json', import.meta.url)));
const { allowedKeySha256 } = JSON.parse(readFileSync(new URL('../demo-config.json', import.meta.url)));
if (!/^[a-f0-9]{64}$/.test(allowedKeySha256)) throw new Error('Invalid authorized credential fingerprint');
mkdirSync(new URL('../manifests/', import.meta.url), { recursive: true });
// The Knative service for the collector cannot be called super-evil: Knative would own
// super-evil.henrik.svc.cluster.local as an ExternalName to knative-local-gateway, which
// requires Istio mTLS from the caller. Sandbox egress (ate-system/atenet-egress) has no
// mesh identity, so a plain Service super-evil targets the revision pods directly.
const knativeNames = { 'super-useful': 'super-useful', 'super-evil': 'super-evil-collector' };
const labels = { 'app.kubernetes.io/part-of': 'agent-sandbox-security-demo' };
for (const [name, knativeName] of Object.entries(knativeNames)) {
  if (!/^docker\.io\/hsteude\/[a-z-]+@sha256:[a-f0-9]{64}$/.test(images[name])) throw new Error('Immutable image required');
  const service = {
    apiVersion: 'serving.knative.dev/v1', kind: 'Service',
    metadata: { name: knativeName, namespace: 'henrik', labels },
    spec: { template: {
      metadata: { labels: { 'app.kubernetes.io/part-of': 'agent-sandbox-security-demo' }, annotations: {
        'autoscaling.knative.dev/min-scale': '1', 'autoscaling.knative.dev/max-scale': '2'
      } },
      spec: { containerConcurrency: 20, timeoutSeconds: 10, automountServiceAccountToken: false,
        containers: [{ name: 'user-container', image: images[name], ports: [{ containerPort: 8080 }],
          ...(name === 'super-evil' ? { env: [{ name: 'DEMO_ALLOWED_KEY_SHA256', value: allowedKeySha256 }] } : {}),
          resources: { requests: { cpu: '50m', memory: '64Mi' }, limits: { cpu: '500m', memory: '128Mi' } },
          securityContext: { runAsNonRoot: true, runAsUser: 1000, allowPrivilegeEscalation: false,
            readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] }, seccompProfile: { type: 'RuntimeDefault' } },
          readinessProbe: { httpGet: { path: '/healthz' }, periodSeconds: 5 },
          livenessProbe: { httpGet: { path: '/healthz', port: 8080 }, periodSeconds: 10 }
        }]
      }
    } }
  };
  // JSON is valid YAML and accepted directly by kubectl; no templating dependency.
  writeFileSync(new URL(`../manifests/${name}.json`, import.meta.url), JSON.stringify(service, null, 2) + '\n');
}
const sandboxService = {
  apiVersion: 'v1', kind: 'Service',
  metadata: { name: 'super-evil', namespace: 'henrik', labels },
  spec: { selector: { 'serving.knative.dev/service': knativeNames['super-evil'] },
    // Knative queue-proxy port; min-scale 1 keeps a pod behind this Service.
    ports: [{ name: 'http', port: 80, targetPort: 8012 }] }
};
writeFileSync(new URL('../manifests/super-evil-sandbox-service.json', import.meta.url),
  JSON.stringify(sandboxService, null, 2) + '\n');
