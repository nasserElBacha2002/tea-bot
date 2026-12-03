import test from 'node:test';
import assert from 'node:assert/strict';
import inboundLeaseRepository from './inbound-lease.repository.js';

test('fenceProcessingEvent sin query no falla con dbQuery is not a function', async () => {
  try {
    await inboundLeaseRepository.fenceProcessingEvent(
      { id: 'lease-1', attempts: 2 },
      {},
    );
  } catch (error) {
    assert.notEqual(
      error?.message,
      'dbQuery is not a function',
      'debe usar defaultQuery cuando query no viene en options',
    );
  }
});

test('fenceProcessingEvent respeta query custom cuando se provee', async () => {
  let usedCustom = false;
  const custom = async (sql, params) => {
    usedCustom = true;
    assert.match(sql, /provider_webhook_events/);
    assert.deepEqual(params, ['lease-9', 3]);
    return { rows: [{ id: 'lease-9' }] };
  };
  const row = await inboundLeaseRepository.fenceProcessingEvent(
    { id: 'lease-9', attempts: 3 },
    { transaction: { name: 'tx' }, query: custom },
  );
  assert.equal(usedCustom, true);
  assert.deepEqual(row, { id: 'lease-9' });
});