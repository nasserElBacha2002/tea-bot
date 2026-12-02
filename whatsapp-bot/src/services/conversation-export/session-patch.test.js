import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExportSessionPatch, logExportOutcome } from './session-patch.js';

test('buildExportSessionPatch marca pending cuando sheets está deshabilitado', () => {
  const patch = buildExportSessionPatch(
    { outcome: 'intentionally_disabled', exported: false, skipped: true },
    false,
    'completed',
    { reason: 'completed' },
    '2026-01-01T00:00:00.000Z',
  );
  assert.equal(patch.finalStatus, 'completed');
  assert.ok(patch.exportPendingAt);
});

test('logExportOutcome no lanza en skip', () => {
  logExportOutcome(
    { skipped: true, outcome: 'intentionally_disabled', reason: 'disabled' },
    { finalStatus: 'completed', conversationId: null, exportSessionSource: 'runtime', trackingConflict: false, res: {} },
  );
  assert.ok(true);
});
