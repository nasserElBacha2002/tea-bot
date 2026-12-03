import axios from 'axios';
import { config } from '../src/config.js';

export function twilioMessageToWebhookBody(msg) {
  if (!msg?.sid) throw new Error('Twilio message sin sid');
  const numMedia = Number(msg.num_media ?? msg.numMedia ?? 0);
  const body = {
    MessageSid: msg.sid,
    From: msg.from,
    To: msg.to,
    Body: typeof msg.body === 'string' ? msg.body : '',
    NumMedia: String(Number.isFinite(numMedia) ? numMedia : 0),
  };
  const wa = String(msg.from || '').replace(/^whatsapp:/i, '').replace(/\D/g, '');
  if (wa) body.WaId = wa;
  const capped = Math.min(Math.max(numMedia, 0), 10);
  if (Array.isArray(msg.subresource_uris?.media)) {
    for (let index = 0; index < capped; index += 1) {
      const media = msg.media?.[index];
      if (!media) continue;
      body[`MediaUrl${index}`] = media.uri || media.url || '';
      if (media.content_type) body[`MediaContentType${index}`] = media.content_type;
    }
  }
  return body;
}

export async function fetchTwilioMessage(messageSid) {
  if (!config.twilioAccountSid || !config.twilioAuthToken) {
    throw new Error('Faltan TWILIO_ACCOUNT_SID o TWILIO_AUTH_TOKEN');
  }
  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.twilioAccountSid)}/Messages/${encodeURIComponent(messageSid)}.json`;
  const response = await axios.get(url, {
    auth: {
      username: config.twilioAccountSid,
      password: config.twilioAuthToken,
    },
    timeout: 20000,
    validateStatus: () => true,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Twilio GET Messages ${response.status}: ${response.data?.message || 'error'}`);
  }
  return response.data;
}