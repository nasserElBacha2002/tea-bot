import { canTakeoverConversation } from '../auth/roles.js';
import { agentsMatch } from '../utils/agent-identity.js';
import { isManualTakeoverEnabled } from '../utils/manual-takeover-flag.js';

/**
 * @typedef {Error & {
 *   code: string,
 *   httpStatus: number,
 *   apiError: string,
 *   apiMessage: string,
 *   details?: object,
 * }} ReturnAuthError
 */

/**
 * @param {string} code
 * @param {string} message
 * @param {number} httpStatus
 * @param {object} [details]
 * @returns {ReturnAuthError}
 */
function returnAuthError(code, message, httpStatus, details) {
  const error = /** @type {ReturnAuthError} */ (new Error(message));
  error.code = code;
  error.httpStatus = httpStatus;
  error.apiError = code;
  error.apiMessage = message;
  if (details) error.details = details;
  return error;
}

/**
 * La fila ya está bloqueada. Sin actor, el cierre es interno y no pasa por HTTP.
 * Con actor y toma activa, el inbox del panel (admin y operador) es compartido:
 * cualquiera de las dos cuentas habilitadas puede devolver o cerrar aunque no
 * sea el assigned_agent_id. Con la toma apagada se conserva el mismo criterio.
 * @param {object} locked
 * @param {{ agentId?: string | null, role?: string } | null | undefined} actor
 * @param {{ takeoverEnabled?: boolean }} [options]
 */
export function assertExclusiveReturnAllowed(locked, actor, {
  takeoverEnabled = isManualTakeoverEnabled(),
} = {}) {
  if (!actor?.agentId || !canTakeoverConversation(actor.role)) {
    throw returnAuthError(
      'FORBIDDEN',
      'No tenés permiso para devolver esta conversación al bot.',
      403,
    );
  }
  if (!takeoverEnabled) return;

  const exclusive = Boolean(locked?.assignedAgentId)
    && (locked.status === 'assigned' || locked.status === 'paused');
  if (!exclusive || agentsMatch(locked.assignedAgentId, actor.agentId)) return;
  if (canTakeoverConversation(actor.role)) return;

  throw returnAuthError(
    'CONVERSATION_OWNED',
    'La conversación está asignada a otro agente.',
    409,
    { assignedAgentId: locked.assignedAgentId },
  );
}
