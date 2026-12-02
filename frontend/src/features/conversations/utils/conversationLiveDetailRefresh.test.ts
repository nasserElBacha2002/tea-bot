import { describe, expect, it } from 'vitest';
import { liveEventNeedsDetailRefresh } from './conversationLiveDetailRefresh';

describe('liveEventNeedsDetailRefresh', () => {
  it('pide detalle cuando una asignación no trae el bloqueo de toma', () => {
    expect(liveEventNeedsDetailRefresh({
      status: 'assigned',
      takeoverBlock: null,
      assignedAgentLabel: 'Ana',
      canReturnToBot: false,
      canForceReturn: false,
    })).toBe(true);
  });

  it('no pide detalle para una conversación del bot', () => {
    expect(liveEventNeedsDetailRefresh({
      status: 'bot',
      takeoverBlock: null,
      assignedAgentLabel: null,
      canReturnToBot: false,
      canForceReturn: false,
    })).toBe(false);
  });
});
