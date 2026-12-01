import http from 'node:http';
import crypto from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../config.js';
import { createApp } from '../create-app.js';
import { createSignedSessionToken } from './admin-auth.service.js';
import { attachConversationLiveWebSocket } from '../realtime/conversation-live.ws.js';
import { ROLES } from '../auth/roles.js';
import { isManualTakeoverEnabled } from '../utils/manual-takeover-flag.js';
import { syntheticArgon2Hash } from '../test-helpers/panel-auth-fixtures.js';

const ADMIN_USER = 'din434-admin';
const OPERATOR_USER = 'din434-operator';
let HASH_ADMIN;
let HASH_OPERATOR;

test.before(async () => {
  HASH_ADMIN = await syntheticArgon2Hash('din434-admin-pass');
  HASH_OPERATOR = await syntheticArgon2Hash('din434-operator-pass');
});
const CONVERSATION_ID = '00000000-0000-4000-8000-000000000434';

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function closeServer(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function request(server, { method = 'GET', path, cookie, body }) {
  const payload = body == null ? '' : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (body != null) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = Buffer.byteLength(payload);
    }
    const req = http.request({
      port: server.address().port,
      host: '127.0.0.1',
      path,
      method,
      headers,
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

function upgradeStatus(server, cookie) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: server.address().port,
      path: '/api/conversations/live',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': Buffer.from('din434-ws-key!!!').toString('base64'),
        'Sec-WebSocket-Version': '13',
        ...(cookie ? { Cookie: cookie } : {}),
      },
    });
    const finish = (status) => {
      resolve(status);
    };
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      finish(res.statusCode || 101);
    });
    req.on('response', (res) => {
      res.resume();
      finish(res.statusCode);
    });
    req.on('error', (error) => {
      if (error.code === 'ECONNRESET') finish(401);
      else reject(error);
    });
    req.end();
  });
}

function cookieFor(username, role) {
  const token = createSignedSessionToken(username, config.sessionSecret, role);
  return `tea_session=${token}`;
}

function legacyAdminCookie(username) {
  const exp = Date.now() + 60_000;
  const payload = Buffer.from(JSON.stringify({ u: username, exp }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');
  return `tea_session=${payload}.${sig}`;
}

function usePanelAccounts() {
  const saved = {
    adminUsername: config.adminUsername,
    adminPasswordHash: config.adminPasswordHash,
    conversationsOperatorUsername: config.conversationsOperatorUsername,
    conversationsOperatorPasswordHash: config.conversationsOperatorPasswordHash,
    sessionSecret: config.sessionSecret,
  };
  config.adminUsername = ADMIN_USER;
  config.adminPasswordHash = HASH_ADMIN;
  config.conversationsOperatorUsername = OPERATOR_USER;
  config.conversationsOperatorPasswordHash = HASH_OPERATOR;
  if (!config.sessionSecret) config.sessionSecret = 'test-session-secret-din434-rbac';
  return () => {
    config.adminUsername = saved.adminUsername;
    config.adminPasswordHash = saved.adminPasswordHash;
    config.conversationsOperatorUsername = saved.conversationsOperatorUsername;
    config.conversationsOperatorPasswordHash = saved.conversationsOperatorPasswordHash;
    config.sessionSecret = saved.sessionSecret;
  };
}

const anonymousRoutes = [
  ['GET', '/api/conversations'],
  ['GET', `/api/conversations/${CONVERSATION_ID}`],
  ['POST', '/api/conversations/search'],
  ['POST', `/api/conversations/${CONVERSATION_ID}/takeover`],
  ['POST', `/api/conversations/${CONVERSATION_ID}/claim`],
  ['POST', `/api/conversations/${CONVERSATION_ID}/transfer`],
  ['POST', `/api/conversations/${CONVERSATION_ID}/close`],
  ['POST', `/api/conversations/${CONVERSATION_ID}/return-to-bot`],
  ['POST', `/api/conversations/${CONVERSATION_ID}/messages`],
  ['GET', '/api/auth/me'],
];

test('DIN-434 RBAC HTTP: 401, 403, rol vivo y revocación por desactivación', async (t) => {
  const restore = usePanelAccounts();
  t.after(() => restore());
  const app = createApp();
  const server = http.createServer(app);
  const wss = attachConversationLiveWebSocket(server);
  t.after(() => wss.close());
  await listen(server);
  t.after(async () => {
    await closeServer(server);
  });

  const adminCookie = cookieFor(ADMIN_USER, ROLES.ADMIN);
  const operatorCookie = cookieFor(OPERATOR_USER, ROLES.CONVERSATIONS_ONLY);

  for (const [method, path] of anonymousRoutes) {
    const res = await request(server, {
      method,
      path,
      body: method === 'GET' ? undefined : {},
    });
    assert.equal(res.status, 401, `${method} ${path}`);
    assert.equal(res.body?.error, 'UNAUTHORIZED');
  }
  assert.equal(await upgradeStatus(server), 401);
  assert.equal(await upgradeStatus(server, adminCookie), 101);

  const adminMe = await request(server, { path: '/api/auth/me', cookie: adminCookie });
  assert.equal(adminMe.status, 200);
  assert.equal(adminMe.body?.user?.role, ROLES.ADMIN);
  assert.equal(adminMe.body?.user?.username, ADMIN_USER);

  const operatorMe = await request(server, { path: '/api/auth/me', cookie: operatorCookie });
  assert.equal(operatorMe.status, 200);
  assert.equal(operatorMe.body?.user?.role, ROLES.CONVERSATIONS_ONLY);

  const operatorTransfer = await request(server, {
    method: 'POST',
    path: `/api/conversations/${CONVERSATION_ID}/transfer`,
    cookie: operatorCookie,
    body: { targetUsername: ADMIN_USER, reason: 'el operador no reasigna' },
  });
  assert.equal(operatorTransfer.status, 403);
  assert.equal(operatorTransfer.body?.error, 'FORBIDDEN');

  const operatorMonitoring = await request(server, {
    path: '/api/monitoring/daily-metrics?period=7d',
    cookie: operatorCookie,
  });
  assert.equal(operatorMonitoring.status, 403);

  if (!isManualTakeoverEnabled()) {
    const adminTransfer = await request(server, {
      method: 'POST',
      path: `/api/conversations/${CONVERSATION_ID}/transfer`,
      cookie: adminCookie,
      body: { targetUsername: OPERATOR_USER, reason: 'el admin sí puede intentar reasignar' },
    });
    assert.equal(adminTransfer.status, 409);
    assert.equal(adminTransfer.body?.error, 'TAKEOVER_DISABLED');
  }

  const staleAdmin = cookieFor(OPERATOR_USER, ROLES.ADMIN);
  const staleMe = await request(server, { path: '/api/auth/me', cookie: staleAdmin });
  assert.equal(staleMe.status, 200);
  assert.equal(staleMe.body?.user?.role, ROLES.CONVERSATIONS_ONLY);
  const staleTransfer = await request(server, {
    method: 'POST',
    path: `/api/conversations/${CONVERSATION_ID}/transfer`,
    cookie: staleAdmin,
    body: { targetUsername: ADMIN_USER, reason: 'el rol del token no autoriza' },
  });
  assert.equal(staleTransfer.status, 403);
  assert.equal(staleTransfer.body?.error, 'FORBIDDEN');

  const legacy = legacyAdminCookie(OPERATOR_USER);
  const legacyMe = await request(server, { path: '/api/auth/me', cookie: legacy });
  assert.equal(legacyMe.status, 200);
  assert.equal(legacyMe.body?.user?.role, ROLES.CONVERSATIONS_ONLY);
  const legacyFlows = await request(server, {
    path: '/api/flow-management/flows',
    cookie: legacy,
  });
  assert.equal(legacyFlows.status, 403);

  const ghost = cookieFor('din434-ghost', ROLES.ADMIN);
  const ghostList = await request(server, { path: '/api/conversations', cookie: ghost });
  assert.equal(ghostList.status, 401);
  assert.equal(await upgradeStatus(server, ghost), 401);

  config.conversationsOperatorPasswordHash = '';
  for (const path of [
    '/api/conversations',
    `/api/conversations/${CONVERSATION_ID}`,
    '/api/auth/me',
  ]) {
    const res = await request(server, { path, cookie: operatorCookie });
    assert.equal(res.status, 401, path);
  }
  const deactivatedClose = await request(server, {
    method: 'POST',
    path: `/api/conversations/${CONVERSATION_ID}/close`,
    cookie: operatorCookie,
    body: {},
  });
  assert.equal(deactivatedClose.status, 401);
  const deactivatedTakeover = await request(server, {
    method: 'POST',
    path: `/api/conversations/${CONVERSATION_ID}/takeover`,
    cookie: operatorCookie,
    body: {},
  });
  assert.equal(deactivatedTakeover.status, 401);
  assert.equal(await upgradeStatus(server, operatorCookie), 401);

  const adminStill = await request(server, { path: '/api/auth/me', cookie: adminCookie });
  assert.equal(adminStill.status, 200);

  config.adminPasswordHash = 'not-a-hash';
  const adminGone = await request(server, { path: '/api/conversations', cookie: adminCookie });
  assert.equal(adminGone.status, 401);
  assert.equal(await upgradeStatus(server, adminCookie), 401);
});
