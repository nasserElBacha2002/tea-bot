#!/usr/bin/env node
/**
 * DIN-437: pruebas consolidadas del motor de flujos y caminos Twilio relacionados.
 * unit = regresión + handoff/reentrada sin SQL; integration = SQL idempotencia y navegación.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const UNIT = [
  'src/services/flow-engine.service.test.js',
  'src/services/flow-engine-first-contact.test.js',
  'src/services/flow-engine-email-collection.test.js',
  'src/services/flow-navigation.test.js',
  'src/utils/compile-flow.test.js',
  'src/utils/conversation-flow-lifecycle.test.js',
  'src/services/conversation-reentry.service.test.js',
  'src/services/human-handoff.service.test.js',
  'src/utils/handoff-detection.test.js',
  'src/services/twilio-inbound-pipeline.test.js',
];

const INTEGRATION = [
  'src/services/flow-navigation.integration.test.js',
  'src/services/conversation-reentry.integration.test.js',
  'src/monitoring/din-427-inbound-idempotency.integration.test.js',
];

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (signal) resolve(1);
      else resolve(code ?? 1);
    });
  });
}

const unitPaths = UNIT.map((rel) => path.join(root, rel));
const integrationPaths = INTEGRATION.map((rel) => path.join(root, rel));

console.error('# DIN-437 flow engine — unitarios:', UNIT.length);
const unitCode = await run(['--test', ...unitPaths]);
if (unitCode !== 0) process.exit(unitCode);

console.error('# DIN-437 flow engine — integración SQL:', INTEGRATION.length);
process.exit(await run(['--test', '--test-concurrency=1', ...integrationPaths]));