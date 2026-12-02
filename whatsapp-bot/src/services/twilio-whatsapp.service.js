import axios from 'axios';
import { config } from '../config.js';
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

export class TwilioWhatsAppService {
  assertConfigured() {
    const missing = ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_WHATSAPP_FROM'].filter(
      (key) => !process.env[key] || !String(process.env[key]).trim(),
    );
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

    const url = `https://api.twilio.com/2010-04-01/Accounts/${config.twilioAccountSid}/Messages.json`;
    const payload = new URLSearchParams();
    payload.append('To', toAddress);
    payload.append('From', config.twilioWhatsappFrom);
    if (trimmedBody) payload.append('Body', trimmedBody);
    if (media) payload.append('MediaUrl', media);

    try {
      const { data } = await axios.post(url, payload.toString(), {
        auth: {
          username: config.twilioAccountSid,
          password: config.twilioAuthToken,
        },
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: Number(process.env.TWILIO_REQUEST_TIMEOUT_MS || 15000),
      });
      noteActivity('lastOutboundAt');
      return { sid: data?.sid || null };
    } catch (error) {
      const twilioMsg =
        error.response?.data?.message || error.message || 'Error desconocido de Twilio';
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

const twilioWhatsAppService = new TwilioWhatsAppService();
export default twilioWhatsAppService;
