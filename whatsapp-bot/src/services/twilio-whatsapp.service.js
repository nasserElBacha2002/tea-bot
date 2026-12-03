import { normalizeTwilioWhatsappNumber } from '../utils/twilio-phone.js';
import { noteActivity } from '../monitoring/activity-store.js';
import { createHttpAppError } from '../utils/http-app-error.js';

/**
 * @param {string | null | undefined} phoneNumber E.164 o whatsapp:+...
 */
export function toTwilioWhatsAppAddress(phoneNumber) {
  const normalized = normalizeTwilioWhatsappNumber(phoneNumber);
  if (!normalized) {
    throw createHttpAppError('INVALID_PHONE', 'Número de teléfono inválido para WhatsApp', 400);
  }
  return `whatsapp:${normalized}`;
}

/**
 * @typedef {object} WhatsAppMessageTransport
 * @property {() => string[]} missingConfiguration
 * @property {(message: {to: string, body: string, mediaUrl: string}) => Promise<{sid: string | null}>} send
 */
export class TwilioWhatsAppService {
  /** @param {WhatsAppMessageTransport} transport */
  constructor(transport) {
    this.transport = transport;
  }

  assertConfigured() {
    const missing = this.transport.missingConfiguration();
    if (missing.length > 0) {
      throw createHttpAppError(
        'TWILIO_NOT_CONFIGURED',
        'Twilio no está configurado para envío de mensajes',
        503,
        { missing },
      );
    }
  }

  /**
   * @param {{ to: string, body?: string, mediaUrl?: string | null }} params
   * @returns {Promise<{ sid: string | null }>}
   */
  async sendWhatsAppMessage({ to, body, mediaUrl = null }) {
    this.assertConfigured();

    const toAddress = String(to).startsWith('whatsapp:')
      ? to
      : toTwilioWhatsAppAddress(to);

    const trimmedBody = String(body || '').trim();
    const media = String(mediaUrl || '').trim();
    if (!trimmedBody && !media) {
      throw createHttpAppError('TWILIO_EMPTY_PAYLOAD', 'Twilio requiere body o media', 400);
    }

    try {
      const result = await this.transport.send({ to: toAddress, body: trimmedBody, mediaUrl: media });
      noteActivity('lastOutboundAt');
      return result;
    } catch (error) {
      const twilioMsg = error?.message || 'Error desconocido de Twilio';
      noteActivity('lastErrorAt', twilioMsg);
      console.error('[TwilioWhatsApp] send failed:', twilioMsg);
      throw createHttpAppError(
        'TWILIO_SEND_FAILED',
        'No se pudo enviar el mensaje por Twilio',
        502,
        { cause: twilioMsg },
      );
    }
  }
}
