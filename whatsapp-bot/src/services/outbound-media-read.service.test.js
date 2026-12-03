import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../config.js';
import { createOutboundMediaGrant } from '../utils/outbound-media-grant.js';
import { writeInboundMediaObject } from '../utils/inbound-media-storage.js';
import { openGrantedFile } from './outbound-media-read.service.js';

test('un grant válido permite consultar metadatos y abrir el adjunto privado', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tea-media-read-'));
  const previousRoot = config.inboundMediaStorageDir;
  const previousSecret = config.sessionSecret;
  config.inboundMediaStorageDir = root;
  config.sessionSecret = 'test-only-outbound-media-secret-value';
  t.after(async () => {
    config.inboundMediaStorageDir = previousRoot;
    config.sessionSecret = previousSecret;
    await rm(root, { recursive: true, force: true });
  });

  const storageKey = 'ab1234.pdf';
  const { token } = createOutboundMediaGrant({ storageKey, mimeType: 'application/pdf' });
  await assert.rejects(() => openGrantedFile(token), { code: 'NOT_FOUND' });

  const fixture = Buffer.from('test media');
  await writeInboundMediaObject(root, storageKey, fixture);
  const { openStream, ...metadata } = await openGrantedFile(token);
  assert.deepEqual(metadata, {
    mimeType: 'application/pdf',
    filename: 'adjunto.pdf',
    disposition: 'attachment',
    byteSize: fixture.length,
  });
  const stream = openStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  assert.deepEqual(Buffer.concat(chunks), fixture);
});
