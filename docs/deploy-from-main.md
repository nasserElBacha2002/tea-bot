# Deploy seguro desde `main` (DIN-438)

Runbook para un único camino de release: rama **`main`**, migraciones antes de tráfico, health checks, evidencia post-deploy y rollback de imágenes + volumen `data`.

## Alcance

- **Incluye**: pre-flight git, backup local, migraciones SQL, `docker compose build/up`, `/health` y `/healthz`, evidencia en `backups/deploy/`, rollback de contenedores y `whatsapp-bot/data`.
- **No incluye**: snapshot de SQL Server en el host (documentar con DBA), cambios en Twilio Console, `TWILIO_SIGNATURE_MODE=enforce`, ni push/force sin autorización.

## Requisitos

- Docker + Docker Compose en el servidor.
- `whatsapp-bot/.env` y `.env` en la raíz (ver README).
- Conectividad SQL desde el **host** para `npm run db:migrate` (misma credencial que usa Compose vía `host.docker.internal`).
- Node.js en el host para migraciones (o ejecutar migraciones en un contenedor one-off equivalente al README).

## Pre-flight (bloqueante)

1. `git checkout main && git pull --ff-only`
2. Working tree limpio (o `DEPLOY_ALLOW_DIRTY=1` con aprobación).
3. `cd whatsapp-bot && npm test` (omitir solo con `DEPLOY_SKIP_TESTS=1`).
4. `npm run db:migrate:status` — revisar pendientes.
5. Confirmar flags de producto (`MANUAL_TAKEOVER_ENABLED`, modos Twilio, etc.) según entorno.

Automatizado en:

```bash
bash scripts/deploy/preflight.sh
```

## Deploy completo

Desde la raíz del repo:

```bash
export DEPLOY_GIT_REF=main
# opcional: export DEPLOY_API_URL=https://api.tudominio.com
npm run deploy:main
```

Equivalente:

```bash
bash scripts/deploy/tea-bot-deploy.sh
```

Orden interno:

1. **Preflight** — rama, tests, estado migraciones.
2. **Backup** — etiquetas `*:predeploy-<id>`, tarball `whatsapp-bot/data`, `manifest.json` en `backups/deploy/<id>/`.
3. **Migraciones** — `npm run db:migrate` en `whatsapp-bot/`.
4. **Compose** — `docker compose build` y `up -d`.
5. **Health** — `GET /health`, `GET /healthz` (y opcional frontend).
6. **Post-deploy** — log de evidencia; `DEPLOY_RUN_DB_VERIFY=1` solo dev/staging.

### Dry-run

Sin levantar contenedores; ejecuta pre-flight, backup y `db:migrate:dry-run`:

```bash
npm run deploy:main:dry-run
```

## Variables útiles

Ver `scripts/deploy/env.deploy.example`.

| Variable | Uso |
|----------|-----|
| `DEPLOY_API_URL` | Base URL para health (prod detrás de TLS) |
| `DEPLOY_SKIP_BACKUP` | Omite backup (no recomendado) |
| `DEPLOY_POSTDEPLOY_STRICT` | Falla si `healthz` sin flujo publicado |
| `DEPLOY_RUN_DB_VERIFY` | Ejecuta `npm run db:verify` (seed SIM en dev) |
| `DEPLOY_ROLLBACK_CONFIRM` | Debe ser `yes` para rollback |

## Rollback

Último backup registrado en `backups/deploy/LATEST`:

```bash
export DEPLOY_ROLLBACK_CONFIRM=yes
npm run deploy:rollback
```

Backup específico:

```bash
export DEPLOY_ROLLBACK_CONFIRM=yes
bash scripts/deploy/tea-bot-deploy.sh --rollback backups/deploy/20251202T143000Z
```

Restaura:

- Imágenes `tea-whatsapp-bot:local` y `tea-frontend:local` desde etiquetas `predeploy-<id>`.
- Contenido de `whatsapp-bot/data` desde el tarball del manifest.

No hace `git checkout` del SHA anterior; el manifest guarda `git.sha` para alinear código manualmente si hace falta.

## Evidencia

Cada deploy deja:

- `backups/deploy/<id>/manifest.json`
- `backups/deploy/<id>/postdeploy-*.log`
- `backups/deploy/LATEST` → id del último backup

Alineado con el comando Cursor `/deploy-controlled` y el agente `sre-deploy`.

## Prohibido sin aprobación explícita

- `TWILIO_SIGNATURE_MODE=enforce` en primer deploy.
- Restore destructivo de base distinto al rollback documentado.
- Secretos o `.env` productivos en git.