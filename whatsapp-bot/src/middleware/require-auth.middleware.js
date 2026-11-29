import { config } from '../config.js';
import {
  readSessionTokenFromRequest,
  verifySignedSessionToken,
} from '../services/admin-auth.service.js';
import { resolveActivePanelSession } from '../services/admin-users.service.js';

/**
 * Cookie firmada y cuenta del panel todavía habilitada.
 * El rol sale de la cuenta viva, no del token.
 */
export function requireAuth(req, res, next) {
  const token = readSessionTokenFromRequest(req);
  const session = verifySignedSessionToken(token, config.sessionSecret);
  const account = session ? resolveActivePanelSession(session.username) : null;
  if (!session || !account) {
    return res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
  }
  req.adminUser = {
    username: account.username,
    role: account.role,
  };
  return next();
}
