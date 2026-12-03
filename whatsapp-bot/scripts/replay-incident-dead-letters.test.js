import test from 'node:test';
import assert from 'node:assert/strict';
import { twilioMessageToWebhookBody } from './replay-incident-dead-letters-lib.js';

test('twilioMessageToWebhookBody mapea un inbound de texto', () => {
  const body = twilioMessageToWebhookBody({
    sid: 'SMabc',
    from: 'whatsapp:+5491112345678',
    to: 'whatsapp:+14155238886',
    body: 'Hola',
    num_media: '0',
  });
  assert.equal(body.MessageSid, 'SMabc');
  assert.equal(body.From, 'whatsapp:+5491112345678');
  assert.equal(body.Body, 'Hola');
  assert.equal(body.NumMedia, '0');
  assert.equal(body.WaId, '5491112345678');
});

test('twilioMessageToWebhookBody rechaza mensaje sin sid', () => {
  assert.throws(() => twilioMessageToWebhookBody({ body: 'x' }), /sin sid/);
});