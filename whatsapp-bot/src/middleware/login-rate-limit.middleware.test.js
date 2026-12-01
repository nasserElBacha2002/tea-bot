import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loginRateLimit,
  resetLoginRateLimitForTests,
  configureLoginRateLimitForTests,
  advanceLoginRateLimitClockForTests,
  getLoginRateLimitStateForTests,
  evictLoginRateLimitExpiredForTests,
} from './login-rate-limit.middleware.js';
import { config } from '../config.js';

function runMiddleware(req, res = {}) {
  let status;
  let body;
  let nextCalled = false;
  const resMock = {
    status(code) {
      status = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
  };
  loginRateLimit(req, resMock, () => {
    nextCalled = true;
  });
  return { status, body, nextCalled };
}

function fakeReq(ip = '198.51.100.1', headers = {}) {
  config.trustProxy = false;
  return {
    headers,
    ip,
    socket: { remoteAddress: ip },
  };
}

test.beforeEach(() => {
  resetLoginRateLimitForTests();
});

test('permite intentos bajo el límite por IP', () => {
  configureLoginRateLimitForTests({ maxPerIp: 3, maxGlobal: 100, windowMs: 60_000 });
  assert.equal(runMiddleware(fakeReq()).nextCalled, true);
  assert.equal(runMiddleware(fakeReq()).nextCalled, true);
  assert.equal(runMiddleware(fakeReq()).nextCalled, true);
  const blocked = runMiddleware(fakeReq());
  assert.equal(blocked.nextCalled, false);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body?.error, 'LOGIN_RATE_LIMITED');
});

test('límite global devuelve 429', () => {
  configureLoginRateLimitForTests({ maxPerIp: 100, maxGlobal: 2, windowMs: 60_000 });
  assert.equal(runMiddleware(fakeReq('198.51.100.2')).nextCalled, true);
  assert.equal(runMiddleware(fakeReq('198.51.100.3')).nextCalled, true);
  const blocked = runMiddleware(fakeReq('198.51.100.4'));
  assert.equal(blocked.status, 429);
});

test('recuperación tras expirar la ventana', () => {
  configureLoginRateLimitForTests({ maxPerIp: 1, maxGlobal: 100, windowMs: 100 });
  assert.equal(runMiddleware(fakeReq()).nextCalled, true);
  assert.equal(runMiddleware(fakeReq()).status, 429);
  advanceLoginRateLimitClockForTests(150);
  assert.equal(runMiddleware(fakeReq()).nextCalled, true);
});

test('IP bloqueada no consume presupuesto global', () => {
  configureLoginRateLimitForTests({ maxPerIp: 1, maxGlobal: 5, windowMs: 60_000 });
  assert.equal(runMiddleware(fakeReq('203.0.113.55')).nextCalled, true);
  assert.equal(getLoginRateLimitStateForTests().globalCount, 1);
  assert.equal(runMiddleware(fakeReq('203.0.113.55')).status, 429);
  assert.equal(getLoginRateLimitStateForTests().globalCount, 1);
  for (let i = 0; i < 12; i += 1) {
    runMiddleware(fakeReq('203.0.113.55'));
  }
  assert.equal(getLoginRateLimitStateForTests().globalCount, 1);
});

test('eviction explícita acota mapa tras expiración (sin barrido por request)', () => {
  configureLoginRateLimitForTests({ maxPerIp: 5, maxGlobal: 500, windowMs: 50, maxIpEntries: 500 });
  for (let i = 0; i < 40; i += 1) {
    runMiddleware(fakeReq(`198.51.100.${i % 200}`));
  }
  assert.ok(getLoginRateLimitStateForTests().perIpSize > 10);
  advanceLoginRateLimitClockForTests(60);
  evictLoginRateLimitExpiredForTests();
  assert.ok(getLoginRateLimitStateForTests().perIpSize < 10);
});

test('global agotado no incorpora IPs nuevas al mapa', () => {
  configureLoginRateLimitForTests({ maxPerIp: 100, maxGlobal: 2, maxIpEntries: 500, windowMs: 60_000 });
  assert.equal(runMiddleware(fakeReq('198.51.100.1')).nextCalled, true);
  assert.equal(runMiddleware(fakeReq('198.51.100.2')).nextCalled, true);
  assert.equal(getLoginRateLimitStateForTests().perIpSize, 2);
  runMiddleware(fakeReq('198.51.100.99'));
  assert.equal(getLoginRateLimitStateForTests().perIpSize, 2);
  assert.equal(runMiddleware(fakeReq('198.51.100.99')).status, 429);
});

test('saturación con IPs sintéticas mantiene memoria acotada', () => {
  configureLoginRateLimitForTests({
    maxPerIp: 1,
    maxGlobal: 10_000,
    maxIpEntries: 32,
    windowMs: 60_000,
  });
  for (let i = 0; i < 500; i += 1) {
    runMiddleware(fakeReq(`203.0.113.${i % 256}.${i % 256}`));
  }
  const { perIpSize, maxIpEntries } = getLoginRateLimitStateForTests();
  assert.ok(perIpSize <= maxIpEntries);
  assert.ok(perIpSize <= 32);
});