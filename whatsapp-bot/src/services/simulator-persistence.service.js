import {
  isEnabled,
  ensureReady,
  findBySessionId,
  findActiveBySessionId,
  closeSessionConversation,
  findOrCreateSessionConversation,
} from './simulator-conversation.service.js';
import {
  persistInboundUserMessage,
  emitUserInbound,
  persistUserInputBeforeEngine,
  persistHumanModeInbound,
} from './simulator-input-persistence.service.js';
import {
  syncDbSession,
  notifyWithHandoff,
  persistEngineResponseAfter,
} from './simulator-engine-persistence.service.js';
export {
  SIMULATOR_CHANNEL,
  SIMULATOR_PROVIDER,
  simulatorExternalUserId,
  simulatorRuntimeUserId,
  displayNameForSimulatorStatus,
} from './simulator-conversation.service.js';

/** @deprecated Usar persistUserInputBeforeEngine + persistEngineResponseAfter */
async function persistSimulatorTurn(params) {
  const { sessionId, userText, engineResult, flowId, flowVersion, isStart } = params;
  if (!isStart && userText?.trim()) {
    await persistUserInputBeforeEngine({
      sessionId,
      text: userText,
      flowId,
      flowVersion,
    });
  }
  return persistEngineResponseAfter({
    sessionId,
    engineResult,
    flowId,
    flowVersion,
    isStart,
  });
}

export default {
  persistSimulatorTurn,
  isEnabled,
  ensureReady,
  findBySessionId,
  findActiveBySessionId,
  closeSessionConversation,
  findOrCreateSessionConversation,
  persistInboundUserMessage,
  emitUserInbound,
  persistUserInputBeforeEngine,
  persistHumanModeInbound,
  syncDbSession,
  notifyWithHandoff,
  persistEngineResponseAfter,
};
