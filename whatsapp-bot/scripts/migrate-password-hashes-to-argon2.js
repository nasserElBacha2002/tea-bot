#!/usr/bin/env node
/**
 * Migración offline SHA-256 → Argon2id o instalación nueva (PHC).
 * Carga whatsapp-bot/.env. No acepta contraseña por argv.
 */
import { stdin as input, stdout as output, exit } from 'node:process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import {
  hashAdminPassword,
  verifyLegacySha256PasswordHash,
  passwordMatchesDocumentedHistoricExposure,
  plainPasswordIsDocumentedHistoricExposure,
  isLegacySha256PasswordHash,
  isValidStoredPasswordHash,
  verifyPasswordHash,
} from '../src/services/password-hash.service.js';

const botRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (process.env.AUTH_MIGRATE_SKIP_DOTENV !== 'true') {
  dotenv.config({ path: path.join(botRoot, '.env'), quiet: true });
}

const NEW_INSTALL = ['1', 'true', 'yes', 'on'].includes(
  String(process.env.AUTH_NEW_INSTALL || '').trim().toLowerCase(),
);

/** @type {string[] | null} */
let pipedStdinLines = null;
let pipedStdinLoaded = false;

function restoreTerminal() {
  try {
    if (input.isTTY) {
      input.setRawMode(false);
      input.pause();
    }
  } catch {
    // ignore
  }
}

function installInterruptHandlers() {
  const onStop = () => {
    restoreTerminal();
    output.write('\n');
    exit(130);
  };
  process.on('SIGINT', onStop);
  process.on('SIGTERM', onStop);
}

function fatal(message) {
  console.error(message);
  restoreTerminal();
  exit(1);
}

async function loadPipedStdinLines() {
  if (pipedStdinLoaded) return;
  pipedStdinLoaded = true;
  pipedStdinLines = [];
  const chunks = [];
  for await (const chunk of input) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (text.length > 0) {
    pipedStdinLines = text.split(/\r?\n/);
    if (pipedStdinLines[pipedStdinLines.length - 1] === '') {
      pipedStdinLines.pop();
    }
  }
}

function processTtyInputChunk(password, chunk) {
  let value = password;
  for (const ch of chunk) {
    if (ch === '\n' || ch === '\u0004') {
      return { done: true, password: value, interrupted: false };
    }
    if (ch === '\r') continue;
    if (ch === '\u0003') {
      return { done: true, password: value, interrupted: true };
    }
    if (ch === '\u007f' || ch === '\b') {
      value = value.slice(0, -1);
    } else {
      value += ch;
    }
  }
  return { done: false, password: value, interrupted: false };
}

async function readPasswordMasked(prompt) {
  output.write(prompt);
  if (!input.isTTY) {
    await loadPipedStdinLines();
    return pipedStdinLines?.shift() ?? '';
  }

  input.setRawMode(true);
  input.resume();
  input.setEncoding('utf8');
  let password = '';
  try {
    return await new Promise((resolve, reject) => {
      const onData = (chunk) => {
        const text = typeof chunk === 'string' ? chunk : String(chunk);
        const { done, password: next, interrupted } = processTtyInputChunk(password, text);
        password = next;
        if (interrupted) {
          reject(Object.assign(new Error('interrupted'), { code: 'INTERRUPTED' }));
          return;
        }
        if (done) {
          output.write('\n');
          resolve(password);
        }
      };
      input.on('data', onData);
    });
  } finally {
    input.removeAllListeners('data');
    restoreTerminal();
  }
}

function rejectIfHistoricPlainPassword(password, contextLabel) {
  if (plainPasswordIsDocumentedHistoricExposure(password)) {
    return `BLOQUEO: credencial expuesta históricamente (${contextLabel}). Rotar antes de desplegar.`;
  }
  return null;
}

function accountLabel(envKey) {
  if (envKey === 'ADMIN_PASSWORD_HASH') return 'Administrador (ADMIN_PASSWORD_HASH)';
  return 'Operador (CONVERSATIONS_OPERATOR_PASSWORD_HASH)';
}

function validateOperatorPair() {
  const opUser = (process.env.CONVERSATIONS_OPERATOR_USERNAME || '').trim();
  const opHash = (process.env.CONVERSATIONS_OPERATOR_PASSWORD_HASH || '').trim();
  if (opUser && !opHash && !NEW_INSTALL) {
    fatal('CONVERSATIONS_OPERATOR_PASSWORD_HASH obligatorio si hay CONVERSATIONS_OPERATOR_USERNAME.');
  }
  if (!opUser && opHash) {
    fatal('CONVERSATIONS_OPERATOR_USERNAME obligatorio si hay CONVERSATIONS_OPERATOR_PASSWORD_HASH.');
  }
  if (NEW_INSTALL) return Boolean(opUser);
  return Boolean(opUser && opHash);
}

async function promptNewPassword(label) {
  const a = await readPasswordMasked(`${label} (nueva contraseña): `);
  const historic = rejectIfHistoricPlainPassword(a, 'instalación nueva');
  if (historic) fatal(historic);
  const b = await readPasswordMasked(`${label} (repetir): `);
  if (a !== b) fatal('Las contraseñas no coinciden.');
  return a;
}

/**
 * @param {string} envKey
 */
async function prepareAccount(envKey) {
  const stored = (process.env[envKey] || '').trim();
  const label = accountLabel(envKey);

  if (isValidStoredPasswordHash(stored)) {
    console.log(`Omitido ${envKey}: ya es Argon2id PHC válido.`);
    return { skip: true };
  }

  if (!stored) {
    if (!NEW_INSTALL) {
      return { error: `${envKey} obligatorio (use AUTH_NEW_INSTALL=true para instalación nueva).` };
    }
    const password = await promptNewPassword(label);
    const phc = await hashAdminPassword(password);
    return { envKey, phc, password };
  }

  if (!isLegacySha256PasswordHash(stored)) {
    return { error: `${envKey} no es SHA-256 legacy ni Argon2id válido.` };
  }

  const password = await readPasswordMasked(`Contraseña actual para ${label}: `);
  if (!verifyLegacySha256PasswordHash(password, stored)) {
    return { error: 'La contraseña no coincide con el hash SHA-256 configurado.' };
  }
  if (passwordMatchesDocumentedHistoricExposure(password, stored)) {
    return { error: 'BLOQUEO: credencial expuesta históricamente. Rotar antes de desplegar.' };
  }
  const phc = await hashAdminPassword(password);
  return { envKey, phc, password };
}

async function main() {
  installInterruptHandlers();

  const hasOperator = validateOperatorPair();
  const adminStored = (process.env.ADMIN_PASSWORD_HASH || '').trim();
  if (!adminStored && !NEW_INSTALL) {
    fatal('ADMIN_PASSWORD_HASH obligatorio. Definilo en .env o use AUTH_NEW_INSTALL=true.');
  }

  const keys = ['ADMIN_PASSWORD_HASH'];
  if (hasOperator) keys.push('CONVERSATIONS_OPERATOR_PASSWORD_HASH');

  /** @type {Array<{ envKey: string, phc: string, password: string }>} */
  const pending = [];

  for (const envKey of keys) {
    const result = await prepareAccount(envKey);
    if (result.error) {
      console.error(result.error);
      restoreTerminal();
      exit(1);
    }
    if (result.skip) continue;
    if (!result.envKey || !result.phc || !result.password) {
      console.error('Migración interna incompleta.');
      restoreTerminal();
      exit(1);
    }
    pending.push(result);
  }

  for (const item of pending) {
    const ok = await verifyPasswordHash(item.password, item.phc);
    if (!ok) {
      console.error(`Verificación fallida tras generar hash para ${item.envKey}.`);
      restoreTerminal();
      exit(1);
    }
  }

  if (pending.length === 0) {
    output.write('Nada que migrar.\n');
    return;
  }

  output.write('\n=== Migración completada (copiar a .env, comillas simples en Docker) ===\n\n');
  for (const item of pending) {
    output.write(`${item.envKey}='${item.phc}'\n\n`);
  }
}

function isCliEntry() {
  const invoked = process.argv[1];
  if (!invoked) return false;
  return path.resolve(invoked) === fileURLToPath(import.meta.url);
}

export { processTtyInputChunk };

if (isCliEntry()) {
  main()
    .then(() => {
      restoreTerminal();
    })
    .catch((err) => {
      restoreTerminal();
      if (err?.code === 'INTERRUPTED') exit(130);
      console.error(err.message || 'Error en migración');
      exit(1);
    });
}