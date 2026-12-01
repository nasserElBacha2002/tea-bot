import crypto from 'crypto';
import { config } from '../config.js';
import { ROLES, normalizeSessionRole } from '../auth/roles.js';
import { resolveEnabledPanelAgent } from '../utils/agent-identity.js';
import {
  verifyPasswordHash,
  getDummyArgon2Hash,
} from './password-hash.service.js';

function timingSafeUser(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/**
 * @typedef {{ username: string, role: import('../auth/roles.js').UserRole }} AuthenticatedAdminUser
 */

/**
 * @param {string} username
 * @param {string} password
 * @returns {Promise<AuthenticatedAdminUser | null>}
 */
export async function authenticateAdminUser(username, password) {
  if (typeof username !== 'string' || typeof password !== 'string') return null;
  const trimmed = username.trim();

  const adminMatch = Boolean(
    config.adminUsername
    && timingSafeUser(trimmed, config.adminUsername),
  );
  const operatorMatch = Boolean(
    config.conversationsOperatorUsername
    && config.conversationsOperatorPasswordHash
    && timingSafeUser(trimmed, config.conversationsOperatorUsername),
  );

  let account = null;
  let storedHash = null;

  if (adminMatch) {
    storedHash = config.adminPasswordHash;
    account = { username: config.adminUsername, role: ROLES.ADMIN };
  } else if (operatorMatch) {
    storedHash = config.conversationsOperatorPasswordHash;
    account = {
      username: config.conversationsOperatorUsername,
      role: ROLES.CONVERSATIONS_ONLY,
    };
  }

  const hashForVerify = storedHash || await getDummyArgon2Hash();
  const passwordOk = await verifyPasswordHash(password, hashForVerify);
  if (!passwordOk || !account) return null;
  return account;
}

/**
 * Sesión válida solo si la cuenta sigue habilitada.
 * El rol es el de la cuenta viva: un token viejo no conserva admin
 * ni sobrevive a desactivar el hash de la contraseña.
 * @param {unknown} username
 * @returns {{ username: string, role: import('../auth/roles.js').UserRole, agentId: string } | null}
 */
export function resolveActivePanelSession(username) {
  const account = resolveEnabledPanelAgent(typeof username === 'string' ? username : '');
  if (!account?.enabled || !account.agentId) return null;
  return {
    username: account.username,
    role: normalizeSessionRole(account.role),
    agentId: account.agentId,
  };
}