import { describe, expect, it } from 'vitest';
import { readLiveEventPayload } from './conversationLiveReduceContext';

describe('readLiveEventPayload', () => {
  it('arma el último mensaje desde el mensaje del evento', () => {
    const payload = readLiveEventPayload({
      type: 'conversation.message.created',
      conversationId: 'c1',
      occurredAt: '2026-05-22T10:00:00.000Z',
      data: {
        message: {
          id: 'm1',
          conversationId: 'c1',
          direction: 'inbound',
          senderType: 'user',
          body: 'hola',
          provider: 'internal',
          providerMessageId: null,
          metadata: null,
          createdAt: '2026-05-22T10:00:00.000Z',
        },
      },
    });
    expect(payload.lastMessage).toEqual({
      body: 'hola',
      direction: 'inbound',
      senderType: 'user',
      createdAt: '2026-05-22T10:00:00.000Z',
    });
    expect(payload.conv).toBeUndefined();
  });
});
