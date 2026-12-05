import sessionService from './session.service.js';
import { withInboundUserLock } from '../utils/inbound-user-lock.js';
import { withInboundLease } from '../monitoring/inbound-lease.js';
import { processLockedInbound } from './twilio-inbound/locked-inbound.js';

/**
 * Persistencia + motor + outbound, serializado por userId en este proceso.
 * La autorización de la respuesta automática y su persistencia ocurren en la
 * misma transacción. TwiML se arma después de ese commit.
 */
export async function processCanonicalTwilioInbound(
  event,
  {
    perfContext = null,
    flowSnapshot = null,
    flowMode = 'published',
    lease = null,
    inboundCapturedAt = null,
  } = {},
) {
  try {
    return await withInboundLease(lease, () =>
      withInboundUserLock(event.userId, () =>
        processLockedInbound(event, { perfContext, flowSnapshot, flowMode, inboundCapturedAt }),
      ));
  } catch (error) {
    if (error?.code === 'INBOUND_LEASE_LOST') {
      try {
        await sessionService.resetSession(event.userId);
      } catch (resetError) {
        // Preserve the original lease-loss failure if the recovery reset also fails.
        console.warn(`[inbound] session reset after lease loss failed: ${resetError?.message || resetError}`);
      }
    }
    throw error;
  }
}
