import fs from 'node:fs/promises';
import path from 'node:path';
import { deleteInboundMediaObject } from '../utils/inbound-media-storage.js';

const JOURNAL_DIR = '.attachment-commits';
const KEY_PATTERN = /^[a-f0-9]{32}(?:\.(?:jpg|png|pdf))?$/;

export async function beginAttachmentWrite(root, storageKey, row) {
  const journal = path.join(root, JOURNAL_DIR);
  const directory = path.join(journal, storageKey);
  const staged = path.join(directory, 'staged');
  const manifest = path.join(directory, 'intent.json');
  await fs.mkdir(journal, { recursive: true, mode: 0o700 });
  await fs.mkdir(directory, { mode: 0o700 });
  await fs.writeFile(staged, '', { flag: 'wx', mode: 0o600 });
  const draft = path.join(directory, 'intent.tmp');
  await fs.writeFile(draft, JSON.stringify({ id: row.id, retryCount: row.retryCount }), {
    flag: 'wx',
    mode: 0o600,
  });
  await fs.rename(draft, manifest);
  return staged;
}

export async function finishAttachmentWrite(root, storageKey, { discard = false } = {}) {
  const directory = path.join(root, JOURNAL_DIR, storageKey);
  // Invalidate the staging path before touching the final file. A delayed writer
  // cannot recreate the staging file after the recovery worker removes it.
  await fs.rm(path.join(directory, 'staged'), { force: true });
  if (discard) await deleteInboundMediaObject(root, storageKey);
  await fs.rm(directory, { recursive: true, force: true });
}

export async function forEachExpiredAttachmentWrite(root, cutoff, reconcile) {
  const journal = path.join(root, JOURNAL_DIR);
  let entries;
  try {
    entries = await fs.readdir(journal, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || !KEY_PATTERN.test(entry.name)) continue;
    try {
      const directory = path.join(journal, entry.name);
      if ((await fs.stat(directory)).mtimeMs > cutoff) continue;
      let intent;
      try {
        intent = JSON.parse(await fs.readFile(path.join(directory, 'intent.json'), 'utf8'));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        // A writer cannot promote bytes until the manifest has been published.
        await finishAttachmentWrite(root, entry.name);
        continue;
      }
      if (typeof intent.id !== 'string' || !Number.isSafeInteger(intent.retryCount)) {
        throw new Error('attachment_commit_intent_invalid');
      }
      await reconcile(entry.name, intent);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.warn('[inbound-media] attachment recovery deferred:', error.message);
      }
    }
  }
}
