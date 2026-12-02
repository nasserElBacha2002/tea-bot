import test from 'node:test';
import assert from 'node:assert/strict';
import conversationSheetExportRepository from '../../repositories/conversation-sheet-export.repository.js';
import { acquireCoordinatorRecord, buildFailureResult } from './acquire-coordinator.js';

test('buildFailureResult marca skipped', () => {
  const res = buildFailureResult('duplicate_prevented', 'in_progress', { duplicatePrevented: true });
  assert.equal(res.skipped, true);
  assert.equal(res.duplicatePrevented, true);
});

test('acquireCoordinatorRecord sin conversationId no toca ledger', async () => {
  const prev = conversationSheetExportRepository.isEnabled;
  conversationSheetExportRepository.isEnabled = () => true;
  const res = await acquireCoordinatorRecord({}, {
    conversationId: null,
    tabName: 't',
    idempotencyKey: 'k',
    workerId: 'w',
    finalStatus: 'completed',
    headers: [],
  });
  conversationSheetExportRepository.isEnabled = prev;
  assert.equal(res.coordinatorRecord, null);
  assert.equal(res.early, null);
});
