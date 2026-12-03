import test from 'node:test';
import assert from 'node:assert/strict';
import { PendingMediaDeletes } from './pending-media.js';

test('un ACK fallido conserva el borrado pendiente en la cola durable', async (t) => {
  const key = 'aa1234.pdf';
  const durable = new Set([key]);
  let deletes = 0;
  const queue = new PendingMediaDeletes({
    dbEnabled: () => true,
    mediaService: {
      async deleteStoredObjects(keys) {
        assert.deepEqual(keys, [key]);
        deletes += 1;
        return { deleted: 1, failed: 0 };
      },
    },
    listPendingStorageDeletes: async () => [...durable],
    countPendingStorageDeletes: async () => durable.size,
    ackPendingStorageDelete: async (storageKey) => {
      if (deletes === 1) throw new Error('test ACK failure');
      durable.delete(storageKey);
    },
  });
  t.mock.method(console, 'error', () => {});
  await queue.hydrate();
  assert.deepEqual(await queue.flush(), { deleted: 1, failed: 1 });
  assert.deepEqual(await queue.count(), { count: 1, uncertain: false });
  await queue.hydrate();
  assert.deepEqual(await queue.flush(), { deleted: 1, failed: 0 });
  assert.deepEqual(await queue.count(), { count: 0, uncertain: false });
});
