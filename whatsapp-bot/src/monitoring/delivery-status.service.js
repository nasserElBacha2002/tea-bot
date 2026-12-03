import { buildEmptyTwimlResponse } from '../adapters/twilio/twilio-outbound.adapter.js';
import monitoringService from './monitoring.service.js';

export async function acknowledgeDeliveryStatus(payload) {
  try {
    await monitoringService.recordDeliveryStatus(payload);
  } catch (error) {
    console.error(`[Monitoring] delivery status failed: ${error.message}`);
  }
  return buildEmptyTwimlResponse();
}
