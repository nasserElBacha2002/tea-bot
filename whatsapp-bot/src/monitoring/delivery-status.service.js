import { buildEmptyTwimlResponse } from '../adapters/twilio/twilio-outbound.adapter.js';
import monitoringService from './monitoring.service.js';

export async function acknowledgeDeliveryStatus(payload) {
  try {
    await monitoringService.recordDeliveryStatus(payload);
  } catch (error) {
    // Acknowledge the callback even when optional delivery-status tracking fails.
    console.error(`[Monitoring] delivery status failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return buildEmptyTwimlResponse();
}
