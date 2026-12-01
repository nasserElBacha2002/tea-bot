import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reloadAuthLimitConfigForTests,
  validateAuthLimitConfig,
  getAuthLimitConfig,
} from './auth-limit-config.js';

function withEnv(overrides, fn) {
  const saved = {};
  for (const k of Object.keys(overrides)) {
    saved[k] = process.env[k];
    const v = overrides[k];
    if (v == null) delete process.env[k];
    else process.env[k] = String(v);
  }
  reloadAuthLimitConfigForTests();
  try {
    fn();
  } finally {
    for (const k of Object.keys(overrides)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    reloadAuthLimitConfigForTests();
  }
}

test('defaults 4/8 y límites de login', () => {
  withEnv({
    PASSWORD_VERIFY_MAX_CONCURRENT: null,
    PASSWORD_VERIFY_MAX_QUEUE: null,
    LOGIN_RATE_LIMIT_WINDOW_MS: null,
    LOGIN_RATE_LIMIT_PER_IP: null,
    LOGIN_RATE_LIMIT_GLOBAL: null,
  }, () => {
    const cfg = getAuthLimitConfig();
    assert.equal(cfg.passwordVerifyMaxConcurrent, 4);
    assert.equal(cfg.passwordVerifyMaxQueue, 8);
    assert.equal(validateAuthLimitConfig().length, 0);
  });
});

test('rechaza NaN, negativos, infinito y decimales', () => {
  withEnv({ PASSWORD_VERIFY_MAX_CONCURRENT: 'NaN' }, () => {
    assert.ok(validateAuthLimitConfig().includes('PASSWORD_VERIFY_MAX_CONCURRENT'));
  });
  withEnv({ PASSWORD_VERIFY_MAX_QUEUE: '-1' }, () => {
    assert.ok(validateAuthLimitConfig().includes('PASSWORD_VERIFY_MAX_QUEUE'));
  });
  withEnv({ LOGIN_RATE_LIMIT_GLOBAL: 'Infinity' }, () => {
    assert.ok(validateAuthLimitConfig().includes('LOGIN_RATE_LIMIT_GLOBAL'));
  });
  withEnv({ LOGIN_RATE_LIMIT_PER_IP: '3.5' }, () => {
    assert.ok(validateAuthLimitConfig().includes('LOGIN_RATE_LIMIT_PER_IP'));
  });
});

test('rechaza valores excesivos', () => {
  withEnv({ PASSWORD_VERIFY_MAX_CONCURRENT: '999' }, () => {
    assert.ok(validateAuthLimitConfig().length > 0);
  });
});