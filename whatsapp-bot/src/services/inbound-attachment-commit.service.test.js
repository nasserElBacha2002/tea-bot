import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { config } from '../config.js';
import attachmentRepository from '../repositories/conversation-message-attachment.repository.js';
import { absoluteStoragePath } from '../utils/inbound-media-storage.js';
import { recoverAttachmentCommits, storeAcquiredAttachment } from './inbound-attachment-commit.service.js';

const row = { id: 'test-attachment', status: 'downloading', retryCount: 2 };
const buffer = Buffer.from('%PDF-attachment fixture');
const input = { buffer, byteSize: buffer.length, mimeType: 'application/pdf' };

async function storageHarness(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tea-attachment-commit-'));
  const priorRoot = config.inboundMediaStorageDir;
  const priorWait = config.inboundMediaStuckDownloadingSeconds;
  config.inboundMediaStorageDir = root;
  config.inboundMediaStuckDownloadingSeconds = -1;
  t.after(async () => {
    config.inboundMediaStorageDir = priorRoot;
    config.inboundMediaStuckDownloadingSeconds = priorWait;
    await fs.rm(root, { recursive: true, force: true });
  });
  return root;
}

test('un rechazo confirmado de SQL elimina el objeto y conserva el fallo del intento', async (t) => {
  const root = await storageHarness(t);
  let objectPath;
  t.mock.method(attachmentRepository, 'markStored', async (_id, patch, options) => {
    objectPath = absoluteStoragePath(root, patch.storageKey);
    assert.deepEqual(await fs.readFile(objectPath), buffer);
    assert.equal(options.expectedRetryCount, row.retryCount);
    throw new Error('SQL rejected the write');
  });
  const failure = t.mock.method(attachmentRepository, 'markFailed', async () => ({ ...row, status: 'failed' }));

  await assert.rejects(() => storeAcquiredAttachment(row, input), { message: 'store_commit_failed' });
  await assert.rejects(() => fs.stat(objectPath), { code: 'ENOENT' });
  assert.deepEqual(failure.mock.calls[0].arguments[2], {
    expectedStatus: 'downloading', expectedRetryCount: row.retryCount, retryAt: null,
  });
});

test('la respuesta SQL perdida no elimina el archivo de un commit que sí ocurrió', async (t) => {
  const root = await storageHarness(t);
  let committed;
  t.mock.method(attachmentRepository, 'markStored', async (_id, patch) => {
    committed = { ...row, ...patch, status: 'stored' };
    throw new Error('lost SQL response');
  });
  t.mock.method(attachmentRepository, 'markFailed', async () => committed);

  assert.equal(await storeAcquiredAttachment(row, input), committed);
  assert.deepEqual(await fs.readFile(absoluteStoragePath(root, committed.storageKey)), buffer);
});

test('un intento vencido elimina su objeto y deja intacto al ganador', async (t) => {
  const root = await storageHarness(t);
  const winner = { ...row, status: 'stored', retryCount: 3, storageKey: 'aa-winner.pdf' };
  const winnerPath = absoluteStoragePath(root, winner.storageKey);
  await fs.mkdir(path.dirname(winnerPath), { recursive: true });
  await fs.writeFile(winnerPath, 'winner');
  let losingKey;
  t.mock.method(attachmentRepository, 'markStored', async (_id, patch) => {
    losingKey = patch.storageKey;
    return winner;
  });
  t.mock.method(attachmentRepository, 'markFailed', async () => winner);

  await assert.rejects(() => storeAcquiredAttachment(row, input), { message: 'store_commit_failed' });
  await assert.rejects(() => fs.stat(absoluteStoragePath(root, losingKey)), { code: 'ENOENT' });
  assert.equal(await fs.readFile(winnerPath, 'utf8'), 'winner');
});

test('un diario de disco permite recuperar intentos con SQL inaccesible', async (t) => {
  const root = await storageHarness(t);
  const commits = [];
  t.mock.method(console, 'warn', () => {});
  t.mock.method(attachmentRepository, 'markStored', async (_id, patch) => {
    commits.push({ ...row, ...patch, status: 'stored' });
    throw new Error('lost SQL response');
  });
  t.mock.method(attachmentRepository, 'markFailed', async () => {
    throw new Error('SQL unavailable');
  });

  await assert.rejects(() => storeAcquiredAttachment(row, input), { message: 'store_commit_failed' });
  await assert.rejects(() => storeAcquiredAttachment({ ...row, id: 'second-attachment' }, input), {
    message: 'store_commit_failed',
  });
  const [committed, abandoned] = commits;
  const paths = commits.map((commit) => absoluteStoragePath(root, commit.storageKey));
  assert.deepEqual(await fs.readFile(paths[0]), buffer);
  assert.deepEqual(await fs.readFile(paths[1]), buffer);

  t.mock.method(attachmentRepository, 'findById', async (id) => id === committed.id ? committed : null);
  await recoverAttachmentCommits();
  assert.deepEqual(await fs.readFile(paths[0]), buffer);
  await assert.rejects(() => fs.stat(paths[1]), { code: 'ENOENT' });
  await recoverAttachmentCommits();
  assert.deepEqual(await fs.readFile(paths[0]), buffer);
  assert.deepEqual(await fs.readdir(path.join(root, '.attachment-commits')), []);
});
