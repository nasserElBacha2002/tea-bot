# DIN-437 — Implementación

## Entregable

Catálogo en `whatsapp-bot/docs/DIN-437-flow-engine-test-suite.md` y runner `npm run test:flow-engine`.

## Cambios

- `scripts/run-flow-engine-tests.js`: 10 unit + 3 integración SQL (reentrada, navegación, idempotencia concurrente).

## Verificación local

```bash
cd whatsapp-bot
npm run test:flow-engine
```

## No verificado

- Integración SQL en este entorno si no hay servidor configurado (los tests hacen `t.skip`).