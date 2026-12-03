import test from 'node:test';
import assert from 'node:assert/strict';
import { acknowledgeDeliveryStatus } from './delivery-status.service.js';
import monitoringService from './monitoring.service.js';

test('confirma en TwiML el callback de entrega aunque el registro falle', async (t) => {
  const status = { MessageSid: 'SM-test', MessageStatus: 'delivered' };
  const record = t.mock.method(monitoringService, 'recordDeliveryStatus', async () => {
    throw new Error('test store unavailable');
  });
  const log = t.mock.method(console, 'error', () => {});
  const result = await acknowledgeDeliveryStatus(status);
  assert.match(result, /<Response><\/Response>$/);
  assert.deepEqual(record.mock.calls[0].arguments, [status]);
  assert.equal(log.mock.callCount(), 1);
});
