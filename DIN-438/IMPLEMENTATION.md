# DIN-438 — Deploy seguro desde `main`

## Entregables

| Artefacto | Descripción |
|-----------|-------------|
| `docs/deploy-from-main.md` | Runbook operativo |
| `scripts/deploy/*.sh` | Preflight, backup, migrate, health, post-deploy, rollback, orquestador |
| `scripts/deploy/env.deploy.example` | Variables de entorno documentadas |
| `package.json` | `deploy:main`, `deploy:main:dry-run`, `deploy:rollback` |
| `docker-compose.yml` | `healthcheck` explícito en `whatsapp-bot` (alineado con `depends_on`) |
| `.cursor/commands/deploy-controlled.md` | Enlace al runbook y scripts |

## Comandos

```bash
npm run deploy:main
npm run deploy:main:dry-run
export DEPLOY_ROLLBACK_CONFIRM=yes && npm run deploy:rollback
```

## Verificación local ejecutada

- `chmod +x scripts/deploy/*.sh`
- `DEPLOY_GIT_REF=cursor/din438-safe-deploy-main DEPLOY_ALLOW_DIRTY=1 DEPLOY_SKIP_TESTS=1 npm run deploy:main:dry-run` — OK (backup + manifest; migraciones omitidas sin SQL en localhost:1433).

## Riesgos / fuera de alcance

- Backup de SQL Server: responsabilidad DBA; el script solo respalda volumen `data` e imágenes Docker locales.
- `db:verify` post-deploy opcional; en prod usar solo health checks salvo staging con seed.

## PR

https://github.com/nasserElBacha2002/tea-bot/pull/10 — rama `cursor/din438-safe-deploy-main`, commit `44afe23`.