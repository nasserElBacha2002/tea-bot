/**
 * Límites de auth parseados una vez (post dotenv en config).
 * Valores inválidos → null (validateConfig debe abortar).
 */

const DEFAULTS = Object.freeze({
  passwordVerifyMaxConcurrent: 4,
  passwordVerifyMaxQueue: 8,
  loginRateLimitWindowMs: 15 * 60 * 1000,
  loginRateLimitPerIp: 25,
  loginRateLimitGlobal: 250,
  loginRateLimitMaxIpEntries: 2048,
});

const BOUNDS = Object.freeze({
  passwordVerifyMaxConcurrent: { min: 1, max: 16 },
  passwordVerifyMaxQueue: { min: 0, max: 64 },
  loginRateLimitWindowMs: { min: 1_000, max: 3_600_000 },
  loginRateLimitPerIp: { min: 1, max: 500 },
  loginRateLimitGlobal: { min: 1, max: 10_000 },
  loginRateLimitMaxIpEntries: { min: 64, max: 50_000 },
});

function parseBoundedInt(raw, { min, max, defaultValue }) {
  if (raw == null || String(raw).trim() === '') return defaultValue;
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

function buildResolved() {
  return {
    passwordVerifyMaxConcurrent: parseBoundedInt(
      process.env.PASSWORD_VERIFY_MAX_CONCURRENT,
      { ...BOUNDS.passwordVerifyMaxConcurrent, defaultValue: DEFAULTS.passwordVerifyMaxConcurrent },
    ),
    passwordVerifyMaxQueue: parseBoundedInt(
      process.env.PASSWORD_VERIFY_MAX_QUEUE,
      { ...BOUNDS.passwordVerifyMaxQueue, defaultValue: DEFAULTS.passwordVerifyMaxQueue },
    ),
    loginRateLimitWindowMs: parseBoundedInt(
      process.env.LOGIN_RATE_LIMIT_WINDOW_MS,
      { ...BOUNDS.loginRateLimitWindowMs, defaultValue: DEFAULTS.loginRateLimitWindowMs },
    ),
    loginRateLimitPerIp: parseBoundedInt(
      process.env.LOGIN_RATE_LIMIT_PER_IP,
      { ...BOUNDS.loginRateLimitPerIp, defaultValue: DEFAULTS.loginRateLimitPerIp },
    ),
    loginRateLimitGlobal: parseBoundedInt(
      process.env.LOGIN_RATE_LIMIT_GLOBAL,
      { ...BOUNDS.loginRateLimitGlobal, defaultValue: DEFAULTS.loginRateLimitGlobal },
    ),
    loginRateLimitMaxIpEntries: parseBoundedInt(
      process.env.LOGIN_RATE_LIMIT_MAX_IP_ENTRIES,
      {
        ...BOUNDS.loginRateLimitMaxIpEntries,
        defaultValue: DEFAULTS.loginRateLimitMaxIpEntries,
      },
    ),
  };
}

let resolved = buildResolved();

/** Re-read env (solo tests). */
export function reloadAuthLimitConfigForTests() {
  resolved = buildResolved();
}

export function getAuthLimitConfig() {
  return resolved;
}

/**
 * @returns {string[]}
 */
export function validateAuthLimitConfig() {
  const keys = [
    'passwordVerifyMaxConcurrent',
    'passwordVerifyMaxQueue',
    'loginRateLimitWindowMs',
    'loginRateLimitPerIp',
    'loginRateLimitGlobal',
    'loginRateLimitMaxIpEntries',
  ];
  const labels = {
    passwordVerifyMaxConcurrent: 'PASSWORD_VERIFY_MAX_CONCURRENT',
    passwordVerifyMaxQueue: 'PASSWORD_VERIFY_MAX_QUEUE',
    loginRateLimitWindowMs: 'LOGIN_RATE_LIMIT_WINDOW_MS',
    loginRateLimitPerIp: 'LOGIN_RATE_LIMIT_PER_IP',
    loginRateLimitGlobal: 'LOGIN_RATE_LIMIT_GLOBAL',
    loginRateLimitMaxIpEntries: 'LOGIN_RATE_LIMIT_MAX_IP_ENTRIES',
  };
  const errors = [];
  for (const key of keys) {
    if (resolved[key] == null) errors.push(labels[key]);
  }
  return errors;
}