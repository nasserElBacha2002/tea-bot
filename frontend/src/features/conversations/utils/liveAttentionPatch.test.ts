import { describe, expect, it } from 'vitest';
import { liveAttentionPatch } from './liveAttentionPatch';

describe('liveAttentionPatch', () => {
  it('marca bandeja compartida cuando otro agente ya tomó la conversación', () => {
    const patch = liveAttentionPatch(
      { canTakeover: true, takeoverBlock: null, assignedAgentId: 'agent-a' },
      {
        status: 'assigned',
        canTakeover: undefined,
        canReturnToBot: undefined,
        canForceReturn: undefined,
        botPaused: undefined,
        assignedAgentLabel: 'Ana',
        assignedAgentId: 'agent-b',
        statusVersion: 3,
        takeoverBlock: null,
      },
      'agent-a',
    );
    expect(patch.canTakeover).toBe(false);
    expect(patch.takeoverBlock).toBe('shared_inbox');
    expect(patch.canReturnToBot).toBe(true);
    expect(patch.statusVersion).toBe(3);
  });
});
