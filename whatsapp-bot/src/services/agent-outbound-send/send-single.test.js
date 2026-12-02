import test from 'node:test';
import assert from 'node:assert/strict';
import { sendSingleItem } from './send-single.js';

test('sendSingleItem exige cuerpo o adjunto', async () => {
  await assert.rejects(
    () => sendSingleItem({}, { conversation: { id: 'c1' } }, { body: '  ', clientRequestId: 'req-1' }),
    (err) => err.code === 'EMPTY_BODY',
  );
});

test('sendSingleItem exige clientRequestId', async () => {
  await assert.rejects(
    () => sendSingleItem({}, { conversation: { id: 'c1' } }, { body: 'hola' }),
    (err) => err.code === 'CLIENT_REQUEST_ID_REQUIRED',
  );
});
