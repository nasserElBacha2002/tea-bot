import { resolveClientIp } from '../utils/client-ip.js';
import { getAuthLimitConfig } from '../utils/auth-limit-config.js';

/** @type {{ windowMs?: number, maxPerIp?: number, maxGlobal?: number, maxIpEntries?: number } | null} */
let testOverrides = null;
let clockSkewMs = 0;

function resolveRateLimits() {
  const cfg = getAuthLimitConfig();
  const base = {
    windowMs: cfg.loginRateLimitWindowMs,
    maxPerIp: cfg.loginRateLimitPerIp,
    maxGlobal: cfg.loginRateLimitGlobal,
    maxIpEntries: cfg.loginRateLimitMaxIpEntries,
  };
  if (!testOverrides) return base;
  return {
    windowMs: testOverrides.windowMs ?? base.windowMs,
    maxPerIp: testOverrides.maxPerIp ?? base.maxPerIp,
    maxGlobal: testOverrides.maxGlobal ?? base.maxGlobal,
    maxIpEntries: testOverrides.maxIpEntries ?? base.maxIpEntries,
  };
}

function nowMs() {
  return Date.now() + clockSkewMs;
}

/** @type {Map<string, { count: number, windowStart: number }>} */
const perIp = new Map();
let globalWindowStart = Date.now();
let globalCount = 0;

function resetGlobalWindowIfExpired(now, windowMs) {
  if (now - globalWindowStart >= windowMs) {
    globalWindowStart = now;
    globalCount = 0;
  }
}

/**
 * Recorre el mapa solo bajo presión de capacidad (no en cada request).
 * @param {number} now
 * @param {number} windowMs
 */
function evictExpiredIpEntries(now, windowMs) {
  for (const [key, entry] of perIp.entries()) {
    if (now - entry.windowStart >= windowMs) perIp.delete(key);
  }
}

function rateLimitedResponse(res) {
  return res.status(429).json({
    ok: false,
    error: 'LOGIN_RATE_LIMITED',
    message: 'Demasiados intentos de inicio de sesión. Reintentá más tarde.',
  });
}

/**
 * Rate limit en memoria para POST /login.
 * Sin Redis: cada réplica cuenta de forma independiente; reinicio borra estado.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function loginRateLimit(req, res, next) {
  const { windowMs, maxPerIp, maxGlobal, maxIpEntries } = resolveRateLimits();
  const now = nowMs();
  resetGlobalWindowIfExpired(now, windowMs);

  const ip = resolveClientIp(req);
  const hadEntry = perIp.has(ip);
  let entry = perIp.get(ip);

  if (entry && now - entry.windowStart >= windowMs) {
    entry = { count: 0, windowStart: now };
    perIp.set(ip, entry);
  }

  if (!hadEntry && globalCount >= maxGlobal) {
    return rateLimitedResponse(res);
  }

  if (!hadEntry) {
    if (perIp.size >= maxIpEntries) {
      evictExpiredIpEntries(now, windowMs);
    }
    if (perIp.size >= maxIpEntries) {
      return rateLimitedResponse(res);
    }
    entry = { count: 0, windowStart: now };
    perIp.set(ip, entry);
  }

  entry.count += 1;

  if (entry.count > maxPerIp) {
    return rateLimitedResponse(res);
  }

  if (globalCount >= maxGlobal) {
    return rateLimitedResponse(res);
  }

  globalCount += 1;
  return next();
}

export function resetLoginRateLimitForTests() {
  perIp.clear();
  globalWindowStart = nowMs();
  globalCount = 0;
  testOverrides = null;
  clockSkewMs = 0;
}

/** @param {{ windowMs?: number, maxPerIp?: number, maxGlobal?: number, maxIpEntries?: number } | null} overrides */
export function configureLoginRateLimitForTests(overrides) {
  testOverrides = overrides;
}

export function advanceLoginRateLimitClockForTests(ms) {
  clockSkewMs += ms;
}

export function getLoginRateLimitStateForTests() {
  return {
    perIpSize: perIp.size,
    globalCount,
    ...resolveRateLimits(),
  };
}

/** Solo tests: fuerza eviction explícita (simula presión de capacidad). */
export function evictLoginRateLimitExpiredForTests() {
  const { windowMs } = resolveRateLimits();
  evictExpiredIpEntries(nowMs(), windowMs);
}