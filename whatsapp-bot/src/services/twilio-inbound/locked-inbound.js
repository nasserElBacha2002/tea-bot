import {
  loadInboundContext,
  resetSessionIfFlowChanged,
  resolveEngineTurn,
} from './locked-context.js';
import {
  handleFreshConversationReentry,
  persistHandoffOrBot,
} from './reentry-turn.js';

export async function processLockedInbound(event, { perfContext, flowSnapshot, flowMode, inboundCapturedAt = null }) {
  const loaded = await loadInboundContext(event);
  if (loaded.early) return loaded.early;

  const { conversationContext, statusVersionAtStart } = loaded;
  await resetSessionIfFlowChanged(event, conversationContext, perfContext);
  const result = await resolveEngineTurn(event, {
    perfContext,
    flowSnapshot,
    flowMode,
    inboundCapturedAt,
    conversation: conversationContext?.conversation ?? null,
  });

  const reentry = await handleFreshConversationReentry(
    event,
    conversationContext,
    statusVersionAtStart,
    { perfContext, flowSnapshot, flowMode },
  );
  if (reentry) return reentry;

  return persistHandoffOrBot(event, conversationContext, result, statusVersionAtStart);
}
