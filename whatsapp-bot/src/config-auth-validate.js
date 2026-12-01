import {
  isLegacySha256PasswordHash,
  isValidStoredPasswordHash,
} from './services/password-hash.service.js';
import { validateAuthLimitConfig, reloadAuthLimitConfigForTests } from './utils/auth-limit-config.js';

export function validateAuthCredentialsConfig(env = process.env) {
  reloadAuthLimitConfigForTests();
  const limitErrors = validateAuthLimitConfig();
  if (limitErrors.length > 0) {
    console.error('❌ Variables de límites de autenticación inválidas:', limitErrors.join(', '));
    process.exit(1);
  }

  const adminKeys = ['ADMIN_USERNAME', 'ADMIN_PASSWORD_HASH', 'SESSION_SECRET'];
  const missingAdmin = adminKeys.filter((key) => !env[key] || !String(env[key]).trim());
  if (missingAdmin.length > 0) {
    console.error('❌ Faltan variables de administración obligatorias:', missingAdmin.join(', '));
    process.exit(1);
  }

  const adminHash = String(env.ADMIN_PASSWORD_HASH || '').trim();
  if (isLegacySha256PasswordHash(adminHash)) {
    console.error(
      '❌ ADMIN_PASSWORD_HASH usa SHA-256 legacy. Generá Argon2id con: npm run auth:migrate-password-hash',
    );
    process.exit(1);
  }
  if (!isValidStoredPasswordHash(adminHash)) {
    console.error('❌ ADMIN_PASSWORD_HASH debe ser Argon2id en formato PHC ($argon2id$...).');
    process.exit(1);
  }

  const sessionSecret = String(env.SESSION_SECRET || '');
  if (sessionSecret.length < 32) {
    console.error('❌ SESSION_SECRET debe tener al menos 32 caracteres.');
    process.exit(1);
  }

  const operatorUser = String(env.CONVERSATIONS_OPERATOR_USERNAME || '').trim();
  const operatorHash = String(env.CONVERSATIONS_OPERATOR_PASSWORD_HASH || '').trim();
  const adminUser = String(env.ADMIN_USERNAME || '').trim();

  if (operatorUser || operatorHash) {
    if (!operatorUser || !operatorHash) {
      console.error(
        '❌ CONVERSATIONS_OPERATOR_USERNAME y CONVERSATIONS_OPERATOR_PASSWORD_HASH deben definirse juntos.',
      );
      process.exit(1);
    }
    if (isLegacySha256PasswordHash(operatorHash)) {
      console.error(
        '❌ CONVERSATIONS_OPERATOR_PASSWORD_HASH usa SHA-256 legacy. Usá npm run auth:migrate-password-hash.',
      );
      process.exit(1);
    }
    if (!isValidStoredPasswordHash(operatorHash)) {
      console.error(
        '❌ CONVERSATIONS_OPERATOR_PASSWORD_HASH debe ser Argon2id en formato PHC ($argon2id$...).',
      );
      process.exit(1);
    }
    if (adminUser && operatorUser.toLowerCase() === adminUser.toLowerCase()) {
      console.error('❌ CONVERSATIONS_OPERATOR_USERNAME no puede ser igual a ADMIN_USERNAME.');
      process.exit(1);
    }
  }
}