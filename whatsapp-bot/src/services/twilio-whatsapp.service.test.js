import test from 'node:test';
import assert from 'node:assert/strict';
import twilioWhatsAppService from '../composition/twilio-whatsapp.js';
import {
  TwilioWhatsAppService,
  toTwilioWhatsAppAddress,
} from './twilio-whatsapp.service.js';

test('toTwilioWhatsAppAddress formatea E.164 a whatsapp:', () => {
  assert.equal(toTwilioWhatsAppAddress('+5491157109151'), 'whatsapp:+5491157109151');
});

test('assertConfigured falla sin variables Twilio', () => {
  const prev = {
    TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
    TWILIO_WHATSAPP_FROM: process.env.TWILIO_WHATSAPP_FROM,
  };
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.TWILIO_AUTH_TOKEN;
  delete process.env.TWILIO_WHATSAPP_FROM;

  assert.throws(
    () => twilioWhatsAppService.assertConfigured(),
    (err) => err.code === 'TWILIO_NOT_CONFIGURED',
  );

  if (prev.TWILIO_ACCOUNT_SID) process.env.TWILIO_ACCOUNT_SID = prev.TWILIO_ACCOUNT_SID;
  if (prev.TWILIO_AUTH_TOKEN) process.env.TWILIO_AUTH_TOKEN = prev.TWILIO_AUTH_TOKEN;
  if (prev.TWILIO_WHATSAPP_FROM) process.env.TWILIO_WHATSAPP_FROM = prev.TWILIO_WHATSAPP_FROM;
});

test('sendWhatsAppMessage exige body o mediaUrl', async () => {
  const service = new TwilioWhatsAppService({
    missingConfiguration: () => [],
    send: async () => assert.fail('empty message reached the transport'),
  });
  await assert.rejects(
    () => service.sendWhatsAppMessage({ to: '+5491155551234', body: '', mediaUrl: null }),
    (err) => err.code === 'TWILIO_EMPTY_PAYLOAD',
  );
});


test('sendWhatsAppMessage entrega al transporte el destino y contenido normalizados', async () => {
  const calls = [];
  const service = new TwilioWhatsAppService({
    missingConfiguration: () => [],
    async send(message) {
      calls.push(message);
      return { sid: 'SM-local' };
    },
  });

  const result = await service.sendWhatsAppMessage({
    to: '+5491155551234',
    body: '  Texto  ',
    mediaUrl: ' https://bot.example/attachment ',
  });
  assert.deepEqual(result, { sid: 'SM-local' });
  assert.deepEqual(calls, [{
    to: 'whatsapp:+5491155551234',
    body: 'Texto',
    mediaUrl: 'https://bot.example/attachment',
  }]);
});
