import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../config.js';
import { createApp } from '../create-app.js';
import { syntheticArgon2Hash } from '../test-helpers/panel-auth-fixtures.js';
import {
  resetLoginRateLimitForTests,
  configureLoginRateLimitForTests,
  advanceLoginRateLimitClockForTests,
} from '../middleware/login-rate-limit.middleware.js';
import {
  configurePasswordVerifyLimitsForTests,
  resetPasswordVerifyStateForTests,
} from './password-hash.service.js';
import crypto from 'node:crypto';

const ADMIN_USER = 'din528-http-admin';
const OPERATOR_USER = 'din528-http-operator';
const ADMIN_PASS = 'Din528Admin!Synth';
const OPERATOR_PASS = 'Din528Operator!Synth';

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

function request(server, { method = 'GET', path, body, headers = {} }) {
  const payload = body == null ? '' : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const hdrs = { ...headers };
    if (body != null) {
      hdrs['content-type'] = 'application/json';
      hdrs['content-length'] = Buffer.byteLength(payload);
    }
    const req = http.request({
      port: server.address().port,
      host: '127.0.0.1',
      path,
      method,
      headers: hdrs,
    }, (res) => {
      const chunks = [];
      const setCookie = res.headers['set-cookie'];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try {
          json = raw ? JSON.parse(raw) : null;
        } catch {
          json = { raw };
        }
        resolve({ status: res.statusCode, body: json, setCookie });
      });
    });
    req.on('error', reject);
    req.end(payload);
  });
}

async function withServer(run) {
  const app = createApp();
  const server = http.createServer(app);
  await listen(server);
  try {
    return await run(server);
  } finally {
    await closeServer(server);
  }
}

test('POST /api/auth/login admin y operador con Argon2id', async () => {
  const adminHash = await syntheticArgon2Hash(ADMIN_PASS);
  const operatorHash = await syntheticArgon2Hash(OPERATOR_PASS);
  const saved = {
    adminUsername: config.adminUsername,
    adminPasswordHash: config.adminPasswordHash,
    conversationsOperatorUsername: config.conversationsOperatorUsername,
    conversationsOperatorPasswordHash: config.conversationsOperatorPasswordHash,
    sessionSecret: config.sessionSecret,
  };
  config.adminUsername = ADMIN_USER;
  config.adminPasswordHash = adminHash;
  config.conversationsOperatorUsername = OPERATOR_USER;
  config.conversationsOperatorPasswordHash = operatorHash;
  config.sessionSecret = config.sessionSecret || 'din528-session-secret-min-32-chars-long';

  resetLoginRateLimitForTests();
  try {
    await withServer(async (server) => {
      const bad = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: ADMIN_USER, password: 'wrong' },
      });
      assert.equal(bad.status, 401);
      assert.equal(bad.body?.error, 'INVALID_CREDENTIALS');

      const ghost = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: 'no-such-user', password: ADMIN_PASS },
      });
      assert.equal(ghost.status, 401);
      assert.equal(ghost.body?.error, 'INVALID_CREDENTIALS');

      const adminOk = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: ADMIN_USER, password: ADMIN_PASS },
      });
      assert.equal(adminOk.status, 200);
      assert.equal(adminOk.body?.user?.role, 'admin');
      assert.ok(adminOk.setCookie);

      const operatorOk = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: OPERATOR_USER, password: OPERATOR_PASS },
      });
      assert.equal(operatorOk.status, 200);
      assert.equal(operatorOk.body?.user?.role, 'conversations_only');

      const legacySha = crypto.createHash('sha256').update(ADMIN_PASS, 'utf8').digest('hex');
      config.adminPasswordHash = legacySha;
      const legacyLogin = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: ADMIN_USER, password: ADMIN_PASS },
      });
      assert.equal(legacyLogin.status, 401);
    });
  } finally {
    Object.assign(config, saved);
  }
});

test('cuenta deshabilitada con hash inválido rechaza sesión existente vía /me', async () => {
  const adminHash = await syntheticArgon2Hash(ADMIN_PASS);
  const saved = {
    adminPasswordHash: config.adminPasswordHash,
    adminUsername: config.adminUsername,
    sessionSecret: config.sessionSecret,
  };
  config.adminUsername = ADMIN_USER;
  config.adminPasswordHash = adminHash;
  config.sessionSecret = config.sessionSecret || 'din528-session-secret-min-32-chars-long';
  resetLoginRateLimitForTests();
  try {
    await withServer(async (server) => {
      const login = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: ADMIN_USER, password: ADMIN_PASS },
      });
      const cookie = login.setCookie?.[0]?.split(';')[0];
      assert.ok(cookie);
      const me = await request(server, { path: '/api/auth/me', headers: { cookie } });
      assert.equal(me.status, 200);

      config.adminPasswordHash = 'not-valid-phc';
      const meAfter = await request(server, { path: '/api/auth/me', headers: { cookie } });
      assert.equal(meAfter.status, 401);
    });
  } finally {
    Object.assign(config, saved);
  }
});

test('rate limit devuelve 429 y se recupera tras la ventana', async () => {
  const adminHash = await syntheticArgon2Hash(ADMIN_PASS);
  const saved = {
    adminUsername: config.adminUsername,
    adminPasswordHash: config.adminPasswordHash,
    sessionSecret: config.sessionSecret,
  };
  config.adminUsername = ADMIN_USER;
  config.adminPasswordHash = adminHash;
  config.sessionSecret = config.sessionSecret || 'din528-session-secret-min-32-chars-long';
  resetLoginRateLimitForTests();
  configureLoginRateLimitForTests({ maxPerIp: 2, maxGlobal: 50, windowMs: 200 });
  try {
    await withServer(async (server) => {
      assert.equal(
        (await request(server, { method: 'POST', path: '/api/auth/login', body: { username: ADMIN_USER, password: 'x' } })).status,
        401,
      );
      assert.equal(
        (await request(server, { method: 'POST', path: '/api/auth/login', body: { username: ADMIN_USER, password: 'y' } })).status,
        401,
      );
      const limited = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: ADMIN_USER, password: 'z' },
      });
      assert.equal(limited.status, 429);
      assert.equal(limited.body?.error, 'LOGIN_RATE_LIMITED');
      advanceLoginRateLimitClockForTests(250);
      const again = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: ADMIN_USER, password: ADMIN_PASS },
      });
      assert.equal(again.status, 200);
    });
  } finally {
    configureLoginRateLimitForTests(null);
    Object.assign(config, saved);
  }
});

test('saturación Argon2 devuelve 503 AUTH_BUSY', async () => {
  const adminHash = await syntheticArgon2Hash(ADMIN_PASS);
  const saved = {
    adminUsername: config.adminUsername,
    adminPasswordHash: config.adminPasswordHash,
    sessionSecret: config.sessionSecret,
  };
  config.adminUsername = ADMIN_USER;
  config.adminPasswordHash = adminHash;
  config.sessionSecret = config.sessionSecret || 'din528-session-secret-min-32-chars-long';
  resetLoginRateLimitForTests();
  resetPasswordVerifyStateForTests();
  configurePasswordVerifyLimitsForTests({ maxConcurrent: 1, maxQueue: 0 });
  try {
    await withServer(async (server) => {
      const attempts = Array.from({ length: 6 }, (_, i) => request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: ADMIN_USER, password: i === 0 ? ADMIN_PASS : `wrong-${i}` },
      }));
      const results = await Promise.allSettled(attempts);
      const statuses = results
        .filter((r) => r.status === 'fulfilled')
        .map((r) => r.value.status);
      assert.ok(statuses.includes(503), `expected 503 in ${statuses.join(',')}`);
      const busy = results
        .map((r) => (r.status === 'fulfilled' ? r.value : null))
        .find((r) => r?.status === 503);
      assert.equal(busy?.body?.error, 'AUTH_BUSY');
    });
  } finally {
    configurePasswordVerifyLimitsForTests(null);
    Object.assign(config, saved);
  }
});

test('TRUST_PROXY desactivado (default) ignora X-Forwarded-For en el límite de login', async () => {
  const adminHash = await syntheticArgon2Hash(ADMIN_PASS);
  const saved = {
    adminUsername: config.adminUsername,
    adminPasswordHash: config.adminPasswordHash,
    sessionSecret: config.sessionSecret,
    trustProxy: config.trustProxy,
    trustProxyHops: config.trustProxyHops,
  };
  config.adminUsername = ADMIN_USER;
  config.adminPasswordHash = adminHash;
  config.sessionSecret = config.sessionSecret || 'din528-session-secret-min-32-chars-long';
  config.trustProxy = false;
  resetLoginRateLimitForTests();
  configureLoginRateLimitForTests({ maxPerIp: 1, maxGlobal: 50, windowMs: 60_000 });
  try {
    await withServer(async (server) => {
      const first = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: ADMIN_USER, password: 'x' },
        headers: { 'X-Forwarded-For': '198.51.100.20' },
      });
      assert.equal(first.status, 401);
      const second = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: ADMIN_USER, password: 'y' },
        headers: { 'X-Forwarded-For': '198.51.100.21' },
      });
      assert.equal(second.status, 429);
      assert.equal(second.body?.error, 'LOGIN_RATE_LIMITED');
    });
  } finally {
    configureLoginRateLimitForTests(null);
    Object.assign(config, saved);
  }
});

test('TRUST_PROXY=1 usa X-Forwarded-For para el límite de login', async () => {
  const adminHash = await syntheticArgon2Hash(ADMIN_PASS);
  const saved = {
    adminUsername: config.adminUsername,
    adminPasswordHash: config.adminPasswordHash,
    sessionSecret: config.sessionSecret,
    trustProxy: config.trustProxy,
    trustProxyHops: config.trustProxyHops,
  };
  config.adminUsername = ADMIN_USER;
  config.adminPasswordHash = adminHash;
  config.sessionSecret = config.sessionSecret || 'din528-session-secret-min-32-chars-long';
  config.trustProxy = true;
  config.trustProxyHops = 1;
  resetLoginRateLimitForTests();
  configureLoginRateLimitForTests({ maxPerIp: 1, maxGlobal: 50, windowMs: 60_000 });
  try {
    await withServer(async (server) => {
      const first = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: ADMIN_USER, password: 'x' },
        headers: { 'X-Forwarded-For': '198.51.100.30' },
      });
      assert.equal(first.status, 401);
      const otherIp = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: ADMIN_USER, password: 'y' },
        headers: { 'X-Forwarded-For': '198.51.100.31' },
      });
      assert.equal(otherIp.status, 401);
      const sameSpoof = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: ADMIN_USER, password: 'z' },
        headers: { 'X-Forwarded-For': '198.51.100.30' },
      });
      assert.equal(sameSpoof.status, 429);
      assert.equal(sameSpoof.body?.error, 'LOGIN_RATE_LIMITED');
    });
  } finally {
    configureLoginRateLimitForTests(null);
    Object.assign(config, saved);
  }
});

test('login no filtra contraseña en respuesta de error', async () => {
  const adminHash = await syntheticArgon2Hash('secret-synth');
  const saved = {
    adminUsername: config.adminUsername,
    adminPasswordHash: config.adminPasswordHash,
    sessionSecret: config.sessionSecret,
  };
  config.adminUsername = 'synth-user';
  config.adminPasswordHash = adminHash;
  config.sessionSecret = config.sessionSecret || 'din528-session-secret-min-32-chars-long';
  resetLoginRateLimitForTests();
  const secret = 'SuperSecretP@ss';
  try {
    await withServer(async (server) => {
      const res = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: 'synth-user', password: secret },
      });
      const serialized = JSON.stringify(res.body);
      assert.ok(!serialized.includes(secret));
    });
  } finally {
    Object.assign(config, saved);
  }
});