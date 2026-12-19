---
name: "Docker Containers"
description: "Production-quality Dockerfiles: layer caching, multi-stage builds, slim images, healthchecks and .dockerignore"
---

# Docker Containers

Build small, fast, safe container images.

## A production-grade Dockerfile (Node example)

```dockerfile
# syntax=docker/dockerfile:1
FROM node:22-alpine AS deps
WORKDIR /app
COPY package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S app && adduser -S app -G app
COPY --from=build /app/dist ./dist
COPY --from=deps /app/node_modules ./node_modules
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "dist/server.js"]
```

Why each piece matters:

- **Multi-stage**: compilers and dev dependencies never reach the runtime image.
- **Layer order**: copy the lockfile FIRST, then `npm ci`, then source — source changes don't invalidate the dependency layer. This is the single biggest build-speed win.
- **Non-root USER**: containers escape more often than we pretend; run as a dedicated user.
- **HEALTHCHECK / probe**: orchestrators and `docker-compose` can only restart what they can measure.
- **Pin the base image tag** (and digest in high-security settings): `node:22-alpine` — never `latest`.

## .dockerignore (as important as the Dockerfile)

```
node_modules
dist
.git
.env*
*.log
tests
```

Without it, the build context uploads gigabytes and `COPY . .` bakes secrets and junk into layers.

## Slimming checklist

- Alpine/slim/distroless base images (`node:22-alpine`, `gcr.io/distroless/node`).
- One `RUN` per concern with cleanup: `RUN apt-get update && apt-get install -y --no-install-recommends foo && rm -rf /var/lib/apt/lists/*`.
- `npm ci --omit=dev` (or `pip install --no-cache-dir`) for runtime deps.
- Verify with `docker image ls` and `docker history <img>` — surprise layers mean surprise weight.

## Running and debugging

```bash
docker run --rm -it --init <img> sh        # --init: proper signal handling (PID 1)
docker logs -f <ctr>                        # follow logs
docker exec -it <ctr> sh                    # inspect a live container
```

Handle SIGTERM: PID 1 must shut down gracefully or every deploy is a kill -9. For Node: `CMD ["node", ...]` (exec form) so signals reach the process.

## Common pitfalls

- **Secrets in layers**: `ENV API_KEY=...` or a `COPY .env` stays in image history — mount secrets at runtime.
- **`latest` base tags**: a silent upstream change breaks builds on a Friday.
- **Root user + broad ports**: run as non-root; only publish what's needed (`-p 127.0.0.1:3000:3000` locally).
- **One container, many processes**: one concern per container; use an entrypoint script only for readiness ordering.
