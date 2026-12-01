# DIN-446 — Retorno de atención humana al bot

## Recorrido auditado

1. **Bot** (`status=bot`) — flujo automático.
2. **Derivación** — `waiting_human` vía handoff o takeover → `assigned` / `paused`.
3. **Cierre humano** — inbox `close` o `return-to-bot` → `ConversationBotLifecycleService.returnConversationToBot`.
4. **Bot de nuevo** — `status=bot`, handoffs activos resueltos, sesiones abiertas cerradas, runtime reseteado.
5. **Reentrada** (opcional) — `reentry_json` con política `prompt` cuando el usuario vuelve a escribir.

No se usa `status=closed` en el cierre humano estándar del inbox: **cerrar = devolver al bot**, no archivar.

## Decisión de modelo (rechazo de `devuelta-bot`)

| Opción | Veredicto |
|--------|-----------|
| Nuevo estado `devuelta-bot` | **Rechazado** — duplica `bot`, obliga a filtros/permisos/reportes paralelos y no aporta semántica que `reentry_json` + logs no cubran. |
| Reutilizar `bot` + `reentry_json` + eventos | **Adoptado** — ya implementado en lifecycle/reentry; el inbox y el pipeline inbound lo respetan. |
| `closed` | Reservado a **reapertura explícita** (`conversation-reopen`) y export histórico, no al retorno operativo post-humano. |

## Trazabilidad

- **Stdout estructurado** (`conversation_attention_transition`, DIN-435).
- **Persistencia DIN-446** en `audit_logs` (misma familia que takeover/reasignación).
- **API** `GET /api/conversations/:id/attention-transitions` para historial en admin.
- **Filtro** `reentryPending` — conversaciones con reentrada armada (`reentry_json.status` pending/awaiting_choice).
- **Monitoreo** — devoluciones al bot en período vía `audit_logs.action = return_to_bot`.

## Idempotencia

Reintentos con el mismo `correlationId` no duplican filas de `idempotent_replay` en auditoría.