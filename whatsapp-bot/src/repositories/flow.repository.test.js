import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import flowRepository from './flow.repository.js';

test('published flow reads distinguish missing directories from filesystem errors', async (t) => {
  const missing = Object.assign(new Error('missing directory'), { code: 'ENOENT' });
  const denied = Object.assign(new Error('access denied'), { code: 'EACCES' });
  const readdir = t.mock.method(fs, 'readdir', async () => { throw missing; });
  const access = t.mock.method(fs, 'access', async () => { throw missing; });

  assert.deepEqual(await flowRepository.listPublishedFlows(), []);
  assert.equal(await flowRepository.getPublishedMetadata('test-flow'), null);

  access.mock.mockImplementation(async () => {});
  t.mock.method(fs, 'readFile', async () => { throw missing; });
  assert.equal(await flowRepository.getPublishedMetadata('test-flow'), null);

  readdir.mock.mockImplementation(async () => { throw denied; });
  await assert.rejects(flowRepository.listPublishedFlows(), (error) => error === denied);
  await assert.rejects(flowRepository.getPublishedMetadata('test-flow'), (error) => error === denied);

  access.mock.mockImplementation(async () => { throw denied; });
  await assert.rejects(flowRepository.getPublishedMetadata('test-flow'), (error) => error === denied);
});
