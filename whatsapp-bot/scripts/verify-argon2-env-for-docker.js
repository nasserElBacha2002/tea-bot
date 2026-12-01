#!/usr/bin/env node
/**
 * Comprueba que los hashes Argon2id PHC del entorno están íntegros (Docker/Compose).
 * No imprime hashes ni contraseñas.
 */
import { isValidStoredPasswordHash } from '../src/services/password-hash.service.js';

/**
 * @param {string} envKey
 */
function validateHashEnv(envKey) {
  const hash = (process.env[envKey] || '').trim();
  if (!hash) {
    console.error(`${envKey} vacío`);
    return false;
  }
  if (!hash.startsWith('$argon2id$')) {
    console.error(`${envKey} no conserva el prefijo $argon2id$`);
    return false;
  }
  if (hash.includes('$$') && !process.env.DOCKER_ENV_VALIDATION_ALLOW_DOUBLE) {
    console.warn(`Advertencia: $$ en ${envKey} (revisar escape de Compose)`);
  }
  if (!isValidStoredPasswordHash(hash)) {
    console.error(`${envKey} no es PHC Argon2id válido`);
    return false;
  }
  console.log(`OK: ${envKey} Argon2id PHC íntegro en entorno`);
  return true;
}

const operatorUser = (process.env.CONVERSATIONS_OPERATOR_USERNAME || '').trim();
const operatorHash = (process.env.CONVERSATIONS_OPERATOR_PASSWORD_HASH || '').trim();
const operatorEnabled = Boolean(operatorUser || operatorHash);

if (operatorUser && !operatorHash) {
  console.error('CONVERSATIONS_OPERATOR_PASSWORD_HASH obligatorio cuando hay CONVERSATIONS_OPERATOR_USERNAME');
  process.exit(1);
}
if (!operatorUser && operatorHash) {
  console.error('CONVERSATIONS_OPERATOR_USERNAME obligatorio cuando hay CONVERSATIONS_OPERATOR_PASSWORD_HASH');
  process.exit(1);
}

let ok = validateHashEnv('ADMIN_PASSWORD_HASH');
if (operatorEnabled) {
  ok = validateHashEnv('CONVERSATIONS_OPERATOR_PASSWORD_HASH') && ok;
}

process.exit(ok ? 0 : 1);