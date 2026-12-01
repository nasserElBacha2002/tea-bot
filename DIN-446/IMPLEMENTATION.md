# DIN-446 — Implementación

## Decisión de modelo

Ver `whatsapp-bot/docs/DIN-446-human-return-model.md`: **no** se crea estado `devuelta-bot`; se reutiliza `bot` + `reentry_json` + auditoría.

## Correcciones (post review)

- **Sin doble fila** en takeover/reassign: persist omitido; la fila transaccional enriquecida con campos DIN-446 (`outcome`, `correlationId`, `reasonCode`, …).
- **Dedupe** por `(conversationId, action, correlationId)` antes de insertar.
- **Historial** deduplicado en lectura por `correlationId`; filas legacy con `metadata.origin` muestran `outcome=confirmed`.
- Filtro `reentryPending` acotado a `status=bot`.
- Invalidación del historial en claim/takeover/close (frontend).

## Cambios

| Área | Detalle |
|------|---------|
| Auditoría | `logAttentionTransition` persiste en `audit_logs` salvo takeover/reassign; dedupe por `correlationId`. |
| API | `GET /api/conversations/:id/attention-transitions` |
| Filtro inbox | Query `reentryPending=true` |
| Monitoreo | Tarjeta «Devoluciones al bot» (`humanReturnsInPeriod`) |
| UI | Acordeón «Historial de atención» en detalle; checkbox «Reentrada pendiente» en filtros |

## Verificación local

```bash
cd whatsapp-bot && node --test src/services/din446-human-return.test.js src/services/conversation-attention-transition-log.test.js
cd frontend && npm run typecheck
```

## Deploy

Sin migración nueva (usa `audit_logs` y `reentry_json` existentes). Tras deploy, el historial solo incluye transiciones **nuevas** (no backfill).

## No verificado

- Integración SQL end-to-end de `audit_logs` con retorno real en entorno compartido (requiere DB con conversaciones y cierres post-deploy).
- RBAC E2E contra `conversations_only` en navegador (misma regla que inbox: `requireConversationsInbox`).