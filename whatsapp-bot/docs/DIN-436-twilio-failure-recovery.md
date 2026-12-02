# DIN-436 — Recuperación de fallas Twilio (auditoría)

Auditoría de cómo Tea Bot absorbe **status callbacks**, persiste estados **failed / undelivered**, limita **reintentos** de envío agente y **reconcilia** estados entre `message_delivery_status`, mensajes outbound y la UI.

## Superficies

| Superficie | Rol |
| --- | --- |
| `POST` status Twilio | `twilio-status.controller.js` → `monitoringService.recordDeliveryStatus` → `twilio-message-delivery.service.js` |
| SQL `message_delivery_status` | `monitoring.repository.js` `applyDeliveryStatusAdvance` (UPDLOCK, sin retroceso de rank) |
| Reglas de avance | `monitoring/rules.js` `shouldApplyDeliveryStatus`, `isExactDeliveryStatusDuplicate` |
| Outbound agente | `agent-outbound-send.service.js` lease de despacho, `TWILIO_SEND_FAILED` vs `ETIMEDOUT` |
| Inbox / realtime | `notifyLinkedOutboundDelivery`, `syncDeliveryAfterOutboundLink` |
| Monitoreo | `failureRateHigh`, `reconcileMessageSets` (no sustituye callbacks; complementa) |

`MONITORING_ENABLED` no bloquea la persistencia de callbacks: la entrega se registra igual (`monitoring-delivery-inbox.test.js`).

## Matriz requisito → evidencia

| Requisito | Implementación | Pruebas |
| --- | --- | --- |
| Callback con firma válida | `verify-twilio-signature` + ruta status | `verify-twilio-signature.test.js` |
| Avance sent → delivered → read sin regresión | `shouldApplyDeliveryStatus` | `rules.test.js`, `twilio-message-delivery.service.test.js` |
| failed / undelivered terminales | `FAILURE_STATUSES`, no pisa con delivered | `rules.test.js`, `twilio-message-delivery.service.test.js` |
| Callback concurrente | Una fila por `(provider, sid)` | `twilio-message-delivery.integration.test.js` |
| Callback antes de vincular SID | Persiste; `syncDeliveryAfterOutboundLink` al confirmar | integración early-link |
| Notificación fallida, callback duplicado | `notifyRecovered` sin reescribir SQL | unit + integración NF |
| Reintento controlado agente | Lease `tryAcquireOutboundDispatchLease`; uncertain sin auto-retry | `agent-outbound-send.service.test.js` |
| Conciliación temprana al finalizar REST | `_finalizeDelivery` + delivery row | integración AG |

## Comando de auditoría (local)

```bash
cd whatsapp-bot
npm run test:twilio-recovery
```

La suite **integration** requiere SQL Server con migración `007_monitoring.sql` y variables de DB del proyecto (ver tests `skipReason`).

## Riesgos / fuera de alcance

- TwiML bot sin `provider_message_id` REST: el estado WhatsApp del usuario puede vivir solo en `message_delivery_status` hasta correlación manual.
- Reconciliación Twilio API vs DB (`refreshReconciliation`) depende de `TWILIO_RECONCILIATION_ENABLED` y credenciales; no es prerequisito de correctness del callback.