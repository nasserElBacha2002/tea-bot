# DIN-437 — Suite consolidada del motor de flujos

Unifica las pruebas automatizadas del **FlowEngine** y caminos Twilio/inbound que dependen de sesión, handoff y reentrada.

## Dimensiones cubiertas

| Dimensión | Unitario (sin SQL) | Integración SQL |
| --- | --- | --- |
| Transiciones / regresión `main-menu.json` | `flow-navigation.test.js`, `flow-engine.service.test.js` | `flow-navigation.integration.test.js` |
| Primer contacto / email | `flow-engine-first-contact.test.js`, `flow-engine-email-collection.test.js` | — |
| Compilación / lifecycle | `compile-flow.test.js`, `conversation-flow-lifecycle.test.js` | — |
| Handoff humano | `human-handoff.service.test.js`, `handoff-detection.test.js` | vía reentrada / pipeline |
| Reentrada post-cierre humano | `conversation-reentry.service.test.js` | `conversation-reentry.integration.test.js` |
| Idempotencia / mensajes simultáneos | `twilio-inbound-pipeline.test.js` (mocks) | `din-427-inbound-idempotency.integration.test.js` |

## Comando

```bash
cd whatsapp-bot
npm run test:flow-engine
```

Política de ejecución:

1. **Unitarios** en paralelo (`node --test` sobre la lista fija).
2. **Integración** en serie (`--test-concurrency=1`) para evitar contención en `conversations` / `provider_webhook_events`.

La suite completa del backend sigue siendo `npm test` (`run-test-suite.js`).

## Pre-requisitos integración

- `CONVERSATION_DB_ENABLED=true` y SQL accesible.
- Migraciones aplicadas (008 reentrada para `conversation-reentry.integration.test.js`; webhook events para DIN-427).
- Preferir base aislada (`isolated-test-database.js`) en CI compartido.