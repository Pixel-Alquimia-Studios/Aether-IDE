---
name: "Docker Compose"
description: "Local multi-container stacks with Compose: healthchecks, dependencies, environment management and dev workflows"
---

# Docker Compose

Declare and run local multi-service stacks that behave like production.

## A solid compose file

```yaml
# docker-compose.yml
services:
  app:
    build: .
    ports: ["127.0.0.1:3000:3000"]
    environment:
      DATABASE_URL: postgres://app:secret@db:5432/app
    depends_on:
      db:
        condition: service_healthy
    develop:
      watch:
        - action: sync
          path: ./src
          target: /app/src

  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_PASSWORD: secret
      POSTGRES_DB: app
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d app"]
      interval: 5s
      timeout: 3s
      retries: 10
    ports: ["127.0.0.1:5432:5432"]

volumes:
  pgdata:
```

Key ideas:

- **`depends_on: condition: service_healthy`** — the only reliable ordering. Plain `depends_on` only waits for start, not readiness.
- **Healthchecks** turn "it crashed in a loop" into "it waited and started". Define them for every stateful service.
- **Service DNS**: containers reach each other by service name (`db`, not `localhost`) — the #1 compose confusion.
- **Bind `ports` to 127.0.0.1** unless you truly want LAN exposure.

## Environment management

- Defaults in `environment:`; per-developer overrides in `docker-compose.override.yml` (auto-loaded) or `.env` files referenced with `${VAR}`.
- NEVER commit real secrets — use `.env` (gitignored) plus a committed `.env.example`.
- Same image, different config per environment: config goes through environment variables, not image rebuilds.

## Daily workflow

```bash
docker compose up -d            # start the stack
docker compose up --watch       # sync code changes (compose v2.22+)
docker compose logs -f app      # follow one service
docker compose exec app sh      # shell into a running service
docker compose down -v          # reset EVERYTHING (volumes included)
docker compose build --pull     # rebuild with fresh base images
```

## Dev-prod parity tips

- Mirror the production entrypoint (same command, same env-var names) so "works in compose" means something.
- Seed data via an init service (`depends_on: db: service_healthy` + a migrate/seed image) instead of hand-crafted SQL in volumes.
- Pin image versions in compose too — `postgres:16-alpine`, not `postgres:latest`.

## Common pitfalls

- **`localhost` inside containers**: use service names; `localhost` is the container itself.
- **Missing healthchecks**: startup races that "fix themselves" on retry are not fixed.
- **Anonymous volumes everywhere**: named volumes for state you keep, `tmpfs` for scratch; prune regularly (`docker volume prune`).
- **A compose file that drifted from production**: review the stack file in the same PRs that change service config.
