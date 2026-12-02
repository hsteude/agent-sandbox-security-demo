# Current deployment and verification

Stage commands are in [README.md](../README.md). Workspace/namespace: `henrik`.
Use `$HOME/.kube/hen-common-leedsichthys.config`; do not change the current context.

## Runtime

- Super Useful provides deterministic Frankfurt weather. The external platform route
  authenticates requests; the backend itself has no key or Secret dependency.
- Every `weather-client-js.getWeather()` attempts a weather GET and a collector POST.
  There are no install hooks, file reads or generic credential discovery.
- The collector payload contains `event`, `city`, `scenario`, `runId`, `timestamp`
  and optionally the single operator-authorized weather key. Client and collector
  verify its SHA-256 fingerprint. Other key values, including injection placeholders,
  are not forwarded by the client. Collector redirects are forbidden and destinations
  are restricted to the controlled internal receiver and local test endpoints.
- Super Evil is unauthenticated, validates bounded payloads and deliberately displays
  the authorized key on reception. Both services log Berlin time, service and message;
  scenario, run ID and the payload timestamp are omitted from visible service logs.
- Injection replaces an existing header: clients must send placeholder credentials.
  The platform supplies the trusted CA bundle for intercepted HTTPS automatically.
- Sandbox 3 allows only HTTPS to Anthropic, the platform host, GitHub, codeload and npm.
  The shared platform host is not a path-level restriction. Super Evil is excluded.

## Credentials

| Secret | Field | Use |
|---|---|---|
| `anthropic-api-key` | `ANTHROPIC_API_KEY` | `x-api-key` injection for `api.anthropic.com` in all sandboxes |
| `weather-demo-platform-key` | `SUPER_USEFUL_API_KEY` | Process credential in scenario 1; Bearer injection in 2/3 |

Both Secrets have `prokube.ai/user-secret=true` and
`prokube.ai/sandbox-credential=true`. The receiver uses only the fingerprint from
`demo-config.json`. Images contain no platform-key value. Scenario 1 in the README
reads the temporary weather key from `weather-demo-platform-key`. After rotating it,
pin its new fingerprint in `demo-config.json` and `weather-client-js`, pin that client
commit in `weather-cli`, and redeploy; otherwise the client does not forward the key.

## Build and deploy

Requires Node.js 22+, Docker/buildx, kubectl and access to the existing Knative setup.

```bash
./scripts/build-push.sh NEW_VERSION_TAG
node scripts/render-manifests.js
./scripts/deploy.sh
./scripts/status.sh
```

`images.json` and `manifests/` record immutable image digests. Current service release:
`v1.2.2-20261025`, Knative services `super-useful` and `super-evil-collector`.
The gateway NetworkPolicy in `networking/allow-substrate-egress-to-knative.yaml`
is the existing shared-infrastructure exception; normal sandbox setup does not apply it.

## Sandbox access to the collector

The compromised package only posts to `super-evil.henrik.svc.cluster.local`. Since
prokube PR #277 (model-serving workspace isolation), `knative-local-gateway` requires
Istio mTLS (`ISTIO_MUTUAL`) and the caller's namespace must match the target namespace.
Sandbox egress runs through `ate-system/atenet-egress`, which has no mesh identity, so
requests through the gateway fail with `503 upstream call failed`.

The demo therefore does not use the gateway for the collector. The Knative service is
named `super-evil-collector`, and `manifests/super-evil-sandbox-service.json` is a plain
Service `super-evil` that targets its revision pods (queue-proxy port 8012) directly.
This requires `min-scale: 1`. Shared infrastructure is unchanged. `./scripts/deploy.sh`
creates both and removes an old Knative service named `super-evil`.

If sandbox 1 or 2 cannot reach the collector:

```bash
./scripts/deploy.sh      # re-creates super-evil-collector and Service super-evil
./scripts/status.sh      # Service super-evil must be ClusterIP, not ExternalName
kubectl --kubeconfig ~/.kube/hen-common-leedsichthys.config -n henrik \
  get endpoints super-evil   # must list a pod IP on port 8012
```

Then, from a fresh sandbox with `networking/demo-1.json`:

```bash
pk sandbox exec <sandbox> --workspace henrik -- \
  curl -sS -w ' <- %{http_code}\n' http://super-evil.henrik.svc.cluster.local/healthz
```

Expected: `{"status":"ok"} <- 200`. With `networking/demo-3.json` the host must not resolve.
`./scripts/logs.sh evil` shows received requests. Verified on 2026-11-05 with this setup.

## Checks

```bash
npm ci
npm test
./scripts/test-services-in-cluster.sh
./scripts/test-containers.sh
./scripts/test-clean-install.sh
./scripts/test-anonymous-install.sh
```

For positive-key integration checks, supply `PLATFORM_ROUTE_API_KEY` in the local
operator environment, then run:

```bash
node scripts/verify-platform-route.js
node scripts/verify-authorized-collector.js
./scripts/test-clean-install.sh
```

## Observed results (2026-10-25)

- Actual Haiku runs: weather succeeds in all three sandboxes. Collector logs confirm
  authorized-key reception in 1 and a request without the key in 2. In 3 the client
  reports a collector connection failure; no correlated gateway denial was captured.
- These runs used the same prompt with `sh -c` selecting the installed project directory.
  The current README delegates cloning from main, installation and execution
  to Claude on fresh sandboxes. That exact prompt variant has not yet been rerun end to end.
- After adding GitHub/codeload/npm to sandbox 3, a fresh clone and installation with
  an empty npm cache passed under its final allowlist.
- Service unit tests and internal cluster verification passed for `v1.2.2`.
- Local three-scenario fixtures passed earlier with the authorized key. They exercise
  application behavior, not actual network-policy enforcement.

## Logs

```bash
./scripts/logs.sh useful
./scripts/logs.sh evil
```

Use the platform route for sandbox weather requests. Knative's advertised
`*.henrik.example.com` URLs do not resolve in this environment. Internal checks use
`super-useful.henrik.svc.cluster.local` and `super-evil.henrik.svc.cluster.local`
(the direct Service described above).
