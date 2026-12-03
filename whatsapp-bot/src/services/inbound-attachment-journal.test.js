import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beginAttachmentWrite, finishAttachmentWrite } from './inbound-attachment-journal.js';
import { writeInboundMediaObject, verifyInboundMediaObject } from '../utils/inbound-media-storage.js';

test('recuperar un intento invalida la ruta para un escritor retrasado', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tea-attachment-journal-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const key = 'a'.repeat(32) + '.pdf';
  const stagingPath = await beginAttachmentWrite(root, key, { id: 'test-id', retryCount: 1 });
  await finishAttachmentWrite(root, key, { discard: true });

  await assert.rejects(
    () => writeInboundMediaObject(root, key, Buffer.from('%PDF-delayed'), { stagingPath }),
    { code: 'ENOENT' },
  );
  await assert.rejects(() => verifyInboundMediaObject(root, key), { code: 'ENOENT' });
});
