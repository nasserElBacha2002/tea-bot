#!/usr/bin/env node
/**
 * DIN-436: suite acotada para auditar recuperación de fallas Twilio.
 * Corre pruebas unitarias en paralelo y SQL en serie (misma política que run-test-suite).
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const UNIT = [
  'src/monitoring/rules.test.js',
  'src/services/twilio-message-delivery.service.test.js',
  'src/monitoring/monitoring-delivery-inbox.test.js',
  'src/middleware/verify-twilio-signature.test.js',
  'src/services/agent-outbound-send.service.test.js',
];

const INTEGRATION = [
  'src/services/twilio-message-delivery.integration.test.js',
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

console.error('# DIN-436 twilio recovery — unitarios:', UNIT.length);
const unitCode = await run(['--test', ...unitPaths]);
if (unitCode !== 0) process.exit(unitCode);

console.error('# DIN-436 twilio recovery — integración SQL:', INTEGRATION.length);
process.exit(await run(['--test', '--test-concurrency=1', ...integrationPaths]));