---
name: "Kubernetes Basics"
description: "Core Kubernetes objects for app deployment: Deployments, Services, probes, resources and safe rollouts"
---

# Kubernetes Basics

Deploy an application safely on Kubernetes with the core objects (no operator magic required).

## The essential trio

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 3
  selector:
    matchLabels: { app: web }
  template:
    metadata:
      labels: { app: web }
    spec:
      containers:
        - name: web
          image: ghcr.io/acme/web:1.4.2        # immutable tags only
          ports: [{ containerPort: 3000 }]
          envFrom: [{ configMapRef: { name: web-config } }]
          resources:
            requests: { cpu: 100m, memory: 128Mi }
            limits: { memory: 256Mi }
          readinessProbe:
            httpGet: { path: /health/ready, port: 3000 }
            initialDelaySeconds: 3
            periodSeconds: 5
          livenessProbe:
            httpGet: { path: /health/live, port: 3000 }
            initialDelaySeconds: 10
            periodSeconds: 10
---
apiVersion: v1
kind: Service
metadata:
  name: web
spec:
  selector: { app: web }
  ports: [{ port: 80, targetPort: 3000 }]
```

- **Deployment** keeps N replicas alive and rolls out changes gradually.
- **Service** is stable DNS (`http://web`) over changing pods.
- **ConfigMap/Secret** carry configuration; secrets are base64 (encrypt-at-rest or external secrets manager for anything real).

## Probes: readiness ≠ liveness

| Probe | Question | On failure |
|---|---|---|
| `readinessProbe` | "Can this pod take traffic NOW?" | Removed from load balancing (NOT restarted) |
| `livenessProbe` | "Is this process wedged?" | Container restarted |
| `startupProbe` | "Has it finished booting?" | Delays the other probes |

- Readiness should check dependencies (DB reachable); liveness should NOT (a DB outage would restart every pod into a crash loop).
- Liveness endpoint: always simple, no auth, no dependency calls.

## Resources: request vs limit

- `requests` = scheduling guarantee (bin-packing uses this). `limits` = ceiling.
- Always set **memory request**; CPU limit is optional (throttling hurts latency more than contention).
- A pod exceeding the memory limit gets OOM-killed — right-size from actual metrics, not guesses.

## Safe rollouts

- Image tags are **immutable**: `:1.4.2` never changes content; `:latest` makes rollbacks a gamble.
- Default strategy `RollingUpdate` (25% maxUnavailable/maxSurge) — good defaults for most services.
- Rollback is one command: `kubectl rollout undo deployment/web`. Check history with `rollout history`.
- Gate deploys on readiness: a pod that never reports Ready never receives traffic and the rollout halts (with `progressDeadlineSeconds`) — that's the system protecting users.

## Debugging workflow

```bash
kubectl get pods -o wide                    # status + restarts
kubectl describe pod <pod>                  # events: OOMKilled, ImagePullBackOff, probe failures
kubectl logs <pod> --previous               # logs of the CRASHED instance
kubectl exec -it <pod> -- sh                # live inspection (if the image allows)
kubectl port-forward svc/web 3000:80        # test a service locally
```

`describe pod` events explain 90% of "it doesn't start".

## Common pitfalls

- **CrashLoopBackOff from failing liveness**: liveness probing a dependency — make liveness trivial.
- **No resource requests**: pods get evicted or starve neighbors unpredictably.
- **Config in the image**: rebuild-and-redeploy for a config change is an anti-pattern — use ConfigMaps/Secrets.
- **`latest` tags + `imagePullPolicy` confusion**: pin versions and tags.
- **Ignoring PodDisruptionBudgets**: set one (`minAvailable: 1`) so voluntary disruptions don't take all replicas at once.
