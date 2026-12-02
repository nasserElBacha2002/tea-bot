import test from 'node:test';
import assert from 'node:assert/strict';
import messagePersistence from '../message-persistence.service.js';
import { processLockedInbound } from './locked-inbound.js';

test('processLockedInbound replaya un turno ya persistido', async () => {
  const prev = messagePersistence.safeRun;
  messagePersistence.safeRun = async (_label, fn) => fn();
  const prevReplay = messagePersistence.replayCommittedTurn;
  messagePersistence.replayCommittedTurn = async () => ({ kind: 'bot', reply: 'replay' });
  const result = await processLockedInbound({ userId: 'u1', text: 'x', flowId: 'f1' }, {});
  messagePersistence.safeRun = prev;
  messagePersistence.replayCommittedTurn = prevReplay;
  assert.equal(result.reply, 'replay');
});
