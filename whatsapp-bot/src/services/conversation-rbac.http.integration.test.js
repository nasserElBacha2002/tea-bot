import http from 'node:http';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../config.js';
import { createApp } from '../create-app.js';
import { closePool, isConversationDbEnabled, pingDatabase, query } from '../db/index.js';
import { isolatedTestDatabaseReason } from '../db/isolated-test-database.js';
import conversationRepository from '../repositories/conversation.repository.js';
import { createSignedSessionToken } from './admin-auth.service.js';
import { resolveAgentIdFromUsername } from '../utils/agent-identity.js';
import { exclusiveAgentIdentityConflict } from '../utils/exclusive-agent-identity.js';
import { ROLES } from '../auth/roles.js';
import { syntheticArgon2Hash } from '../test-helpers/panel-auth-fixtures.js';

const ADMIN_USER = 'din434-http-admin';
const OPERATOR_USER = 'din434-http-operator';

let HASH_ADMIN;
let HASH_OPERATOR;

test.before(async () => {
  HASH_ADMIN = await syntheticArgon2Hash('din434-int-admin-pass');
  HASH_OPERATOR = await syntheticArgon2Hash('din434-int-operator-pass');
});

async function skipReason() {
  const isolated = isolatedTestDatabaseReason();
  if (isolated) return isolated;
  if (!isConversationDbEnabled()) return 'Conversation DB disabled';
  try {
    const ping = await pingDatabase();
    if (!ping.ok) return 'Conversation DB unavailable';
  } catch (error) {
    return `Conversation DB unavailable: ${error instanceof Error ? error.message : String(error)}`;
  }
  const { rows } = await query(
    `SELECT COL_LENGTH('dbo.conversations', 'status_version') AS column_length`,
  );
  if (!rows[0]?.column_length) return 'Migration 009 is not applied on the test database';
  return null;
}

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function closeServer(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function request(server, { method = 'POST', path, cookie, body }) {
  const payload = body == null ? '' : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({
      port: server.address().port,
      host: '127.0.0.1',
      path,
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(payload),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try {
          json = raw ? JSON.parse(raw) : null;
        } catch {
          json = { raw };
        }
        resolve({ status: res.statusCode, body: json });
      });
    });
    req.on('error', reject);
    req.end(payload);
  });
}

function cookieFor(username, role) {
  const token = createSignedSessionToken(username, config.sessionSecret, role);
  return `tea_session=${token}`;
}

function usePanelAccounts() {
  const saved = {
    adminUsername: config.adminUsername,
    adminPasswordHash: config.adminPasswordHash,
    conversationsOperatorUsername: config.conversationsOperatorUsername,
    conversationsOperatorPasswordHash: config.conversationsOperatorPasswordHash,
    takeover: process.env.MANUAL_TAKEOVER_ENABLED,
    sessionSecret: config.sessionSecret,
  };
  config.adminUsername = ADMIN_USER;
  config.adminPasswordHash = HASH_ADMIN;
  config.conversationsOperatorUsername = OPERATOR_USER;
  config.conversationsOperatorPasswordHash = HASH_OPERATOR;
  if (!config.sessionSecret) config.sessionSecret = 'test-session-secret-din434-http';
  return () => {
    config.adminUsername = saved.adminUsername;
    config.adminPasswordHash = saved.adminPasswordHash;
    config.conversationsOperatorUsername = saved.conversationsOperatorUsername;
    config.conversationsOperatorPasswordHash = saved.conversationsOperatorPasswordHash;
    config.sessionSecret = saved.sessionSecret;
    if (saved.takeover === undefined) delete process.env.MANUAL_TAKEOVER_ENABLED;
    else process.env.MANUAL_TAKEOVER_ENABLED = saved.takeover;
  };
}

async function createBotConversation(label) {
  return conversationRepository.createConversation({
    channel: 'simulator',
    provider: 'internal',
    externalUserId: `IT-RBAC-${label}-${Date.now()}`,
    status: 'bot',
    currentFlowId: 'main-menu',
    currentNodeKey: 'welcome',
  });
}

async function cleanup(conversationId) {
  await query('DELETE FROM dbo.conversation_operation_requests WHERE conversation_id = $1', [conversationId]);
  await query('DELETE FROM dbo.audit_logs WHERE entity_id = $1', [conversationId]);
  await query('DELETE FROM dbo.conversation_sessions WHERE conversation_id = $1', [conversationId]);
  await query('DELETE FROM dbo.human_handoffs WHERE conversation_id = $1', [conversationId]);
  await query('DELETE FROM dbo.conversation_messages WHERE conversation_id = $1', [conversationId]);
  await query('DELETE FROM dbo.conversations WHERE id = $1', [conversationId]);
}

test('DIN-434 HTTP: permisos de conversación por rol y revocación', async (t) => {
  const reason = await skipReason();
  if (reason) {
    t.skip(reason);
    return;
  }
  const adminId = resolveAgentIdFromUsername(ADMIN_USER);
  const operatorId = resolveAgentIdFromUsername(OPERATOR_USER);
  if (adminId === operatorId || exclusiveAgentIdentityConflict({
    ADMIN_USERNAME: ADMIN_USER,
    CONVERSATIONS_OPERATOR_USERNAME: OPERATOR_USER,
    INTERNAL_AGENT_ID: process.env.INTERNAL_AGENT_ID,
  })) {
    throw new Error('SHARED_AGENT_IDENTITY: las dos cuentas resuelven el mismo agente.');
  }

  const restore = usePanelAccounts();
  process.env.MANUAL_TAKEOVER_ENABLED = 'true';
  const server = await listen(createApp());
  const adminCookie = cookieFor(ADMIN_USER, ROLES.ADMIN);
  const operatorCookie = cookieFor(OPERATOR_USER, ROLES.CONVERSATIONS_ONLY);
  const owned = await createBotConversation('owned');

  try {
    const anon = await request(server, {
      method: 'GET',
      path: '/api/conversations',
      body: null,
    });
    assert.equal(anon.status, 401);

    const operatorList = await request(server, {
      method: 'GET',
      path: '/api/conversations',
      cookie: operatorCookie,
      body: null,
    });
    assert.equal(operatorList.status, 200, JSON.stringify(operatorList.body));
    const adminList = await request(server, {
      method: 'GET',
      path: '/api/conversations',
      cookie: adminCookie,
      body: null,
    });
    assert.equal(adminList.status, 200, JSON.stringify(adminList.body));

    const operatorView = await request(server, {
      method: 'GET',
      path: `/api/conversations/${owned.id}`,
      cookie: operatorCookie,
      body: null,
    });
    assert.equal(operatorView.status, 200, JSON.stringify(operatorView.body));
    assert.equal(operatorView.body?.data?.conversation?.canTakeover, true);

    const taken = await request(server, {
      path: `/api/conversations/${owned.id}/takeover`,
      cookie: operatorCookie,
      body: { clientRequestId: `rbac-own-${owned.id}` },
    });
    assert.equal(taken.status, 200, JSON.stringify(taken.body));
    assert.equal(taken.body?.data?.conversation?.assignedAgentId, operatorId);

    const adminSteal = await request(server, {
      path: `/api/conversations/${owned.id}/takeover`,
      cookie: adminCookie,
      body: { clientRequestId: `rbac-steal-${owned.id}` },
    });
    assert.equal(adminSteal.status, 409);
    assert.equal(adminSteal.body?.error, 'CONVERSATION_OWNED');

    const adminView = await request(server, {
      method: 'GET',
      path: `/api/conversations/${owned.id}`,
      cookie: adminCookie,
      body: null,
    });
    assert.equal(adminView.status, 200);
    assert.equal(adminView.body?.data?.conversation?.takeoverBlock, 'shared_inbox');
    assert.equal(adminView.body?.data?.conversation?.canReturnToBot, true);

    const operatorTransfer = await request(server, {
      path: `/api/conversations/${owned.id}/transfer`,
      cookie: operatorCookie,
      body: { targetUsername: ADMIN_USER, reason: 'el operador no reasigna' },
    });
    assert.equal(operatorTransfer.status, 403);
    assert.equal(operatorTransfer.body?.error, 'FORBIDDEN');

    const reassigned = await request(server, {
      path: `/api/conversations/${owned.id}/transfer`,
      cookie: adminCookie,
      body: { targetUsername: ADMIN_USER, reason: 'reasignación de prueba' },
    });
    assert.equal(reassigned.status, 200, JSON.stringify(reassigned.body));
    assert.equal(reassigned.body?.data?.conversation?.assignedAgentId, adminId);

    const revokedTakeover = await request(server, {
      path: `/api/conversations/${owned.id}/takeover`,
      cookie: operatorCookie,
      body: { clientRequestId: `rbac-revoked-${owned.id}` },
    });
    assert.equal(revokedTakeover.status, 409);
    assert.equal(revokedTakeover.body?.error, 'CONVERSATION_OWNED');

    const revokedClaim = await request(server, {
      path: `/api/conversations/${owned.id}/claim`,
      cookie: operatorCookie,
      body: {},
    });
    assert.equal(revokedClaim.status, 409);
    assert.equal(revokedClaim.body?.error, 'CONVERSATION_OWNED');

    const sharedReply = await request(server, {
      path: `/api/conversations/${owned.id}/messages`,
      cookie: operatorCookie,
      body: { body: 'el inbox compartido sigue permitiendo responder' },
    });
    assert.equal(sharedReply.status, 201, JSON.stringify(sharedReply.body));

    const sharedClose = await request(server, {
      path: `/api/conversations/${owned.id}/close`,
      cookie: operatorCookie,
      body: { resolutionNote: 'cierre del operador que ya no es dueño' },
    });
    assert.equal(sharedClose.status, 200, JSON.stringify(sharedClose.body));
    const closed = await conversationRepository.findById(owned.id);
    assert.equal(closed.status, 'bot');
    assert.equal(closed.assignedAgentId, null);

    const replyAfterClose = await request(server, {
      path: `/api/conversations/${owned.id}/messages`,
      cookie: adminCookie,
      body: { body: 'después del cierre no se responde' },
    });
    assert.equal(replyAfterClose.status, 409);
    assert.equal(replyAfterClose.body?.error, 'CONVERSATION_BOT_ACTIVE');

    config.conversationsOperatorPasswordHash = '';
    const deactivatedList = await request(server, {
      method: 'GET',
      path: '/api/conversations',
      cookie: operatorCookie,
      body: null,
    });
    assert.equal(deactivatedList.status, 401);
    const deactivatedClose = await request(server, {
      path: `/api/conversations/${owned.id}/return-to-bot`,
      cookie: operatorCookie,
      body: {},
    });
    assert.equal(deactivatedClose.status, 401);
    const adminAfter = await request(server, {
      method: 'GET',
      path: `/api/conversations/${owned.id}`,
      cookie: adminCookie,
      body: null,
    });
    assert.equal(adminAfter.status, 200, JSON.stringify(adminAfter.body));
  } finally {
    try {
      await closeServer(server);
      await cleanup(owned.id);
    } finally {
      restore();
    }
  }
});

after(async () => {
  if (isolatedTestDatabaseReason() == null && isConversationDbEnabled()) {
    await closePool();
  }
});
