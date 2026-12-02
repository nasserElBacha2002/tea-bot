import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import conversationOperationRequestRepository from '../../repositories/conversation-operation-request.repository.js';
import conversationMessageRepository from '../../repositories/conversation-message.repository.js';
import { OUTBOUND_DELIVERY_STATES } from './constants.js';
import { guardUncertainOrConflict } from './reservation.js';

const original = {
  find: conversationOperationRequestRepository.find,
  findByClientRequestId: conversationMessageRepository.findByClientRequestId,
};

afterEach(() => {
  conversationOperationRequestRepository.find = original.find;
  conversationMessageRepository.findByClientRequestId = original.findByClientRequestId;
});

const ctx = {
  conversation: { id: 'conv-1' },
  actorAgentId: 'agent-1',
};

test('guardUncertainOrConflict no hace nada si no hay operación previa', async () => {
  conversationOperationRequestRepository.find = async () => null;
  await guardUncertainOrConflict(ctx, 'req-1', 'hash-1');
});

test('guardUncertainOrConflict FORBIDDEN si otro agente reusa el request', async () => {
  conversationOperationRequestRepository.find = async () => ({
    actorAgentId: 'agent-2',
    requestHash: 'hash-1',
  });
  await assert.rejects(
    () => guardUncertainOrConflict(ctx, 'req-1', 'hash-1'),
    (err) => err.code === 'FORBIDDEN',
  );
});

test('guardUncertainOrConflict OUTBOUND_UNCERTAIN no reintenta', async () => {
  conversationOperationRequestRepository.find = async () => ({
    actorAgentId: 'agent-1',
    requestHash: 'hash-1',
  });
  conversationMessageRepository.findByClientRequestId = async () => ({
    id: 'msg-1',
    metadataJson: { outboundDelivery: { state: OUTBOUND_DELIVERY_STATES.UNCERTAIN } },
  });
  await assert.rejects(
    () => guardUncertainOrConflict(ctx, 'req-1', 'hash-1'),
    (err) => err.code === 'OUTBOUND_UNCERTAIN',
  );
});
