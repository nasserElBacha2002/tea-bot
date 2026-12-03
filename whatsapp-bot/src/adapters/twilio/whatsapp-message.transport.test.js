import test from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import transport from './whatsapp-message.transport.js';
import { config } from '../../config.js';

test('el transporte envía un formulario Twilio y traduce el error del proveedor', async (t) => {
  const post = t.mock.method(axios, 'post', async () => ({ data: { sid: 'SM-test' } }));
  const message = { to: 'whatsapp:+5491100000001', body: '', mediaUrl: 'https://bot.example/media/example' };
  assert.deepEqual(await transport.send(message), { sid: 'SM-test' });

  const [url, body, options] = post.mock.calls[0].arguments;
  assert.match(url, /^https:\/\/api\.twilio\.com\/.+\/Messages\.json$/);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(body)), {
    To: message.to,
    From: String(config.twilioWhatsappFrom),
    MediaUrl: message.mediaUrl,
  });
  assert.equal(options.headers['Content-Type'], 'application/x-www-form-urlencoded');

  post.mock.mockImplementation(async () => {
    throw Object.assign(new Error('Error HTTP'), { response: { data: { message: 'Error de entrega' } } });
  });
  await assert.rejects(() => transport.send(message), { message: 'Error de entrega' });
});
