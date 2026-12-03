import axios from 'axios';
import { config } from '../../config.js';

function missingConfiguration() {
  return ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_WHATSAPP_FROM'].filter(
    (key) => !process.env[key] || !String(process.env[key]).trim(),
  );
}

async function send({ to, body, mediaUrl }) {
  const url = `https://api.twilio.com/2010-04-01/Accounts/${config.twilioAccountSid}/Messages.json`;
  const payload = new URLSearchParams();
  payload.append('To', to);
  payload.append('From', config.twilioWhatsappFrom);
  if (body) payload.append('Body', body);
  if (mediaUrl) payload.append('MediaUrl', mediaUrl);

  try {
    const { data } = await axios.post(url, payload.toString(), {
      auth: {
        username: config.twilioAccountSid,
        password: config.twilioAuthToken,
      },
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: Number(process.env.TWILIO_REQUEST_TIMEOUT_MS || 15000),
    });
    return { sid: data?.sid || null };
  } catch (error) {
    const detail = error.response?.data?.message || error.message || 'Error desconocido de Twilio';
    throw new Error(detail, { cause: error });
  }
}

export default { missingConfiguration, send };
