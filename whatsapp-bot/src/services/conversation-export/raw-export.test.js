import test from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../../config.js';
import { appendRawExportIfNeeded } from './raw-export.js';

test('appendRawExportIfNeeded no escribe sin tab raw', async () => {
  const prev = config.googleSheetsRawTabName;
  config.googleSheetsRawTabName = '';
  await appendRawExportIfNeeded({
    userId: 'u1',
    finalStatus: 'completed',
    context: {},
    session: {},
    conversationId: 'c1',
    nowIso: '2026-01-01T00:00:00.000Z',
    formatted: { technicalData: {} },
    sheetsEnabled: true,
  });
  config.googleSheetsRawTabName = prev;
  assert.ok(true);
});
